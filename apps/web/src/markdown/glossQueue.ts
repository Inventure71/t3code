import { glossUnavailable, type GlossSpan } from "./glossClient";

type Spans = readonly GlossSpan[] | null;
export type GlossPriority = "arrival" | "visible" | "backfill";
type Job = {
  revision: number;
  key: string;
  style: string;
  text: string;
  live: boolean;
  viewers: number;
  warmers: number;
  phase: "queued" | "running" | "waiting";
  retries: number;
  result: Promise<Spans>;
  resolve: (result: Spans) => void;
};

export function createGlossQueue(input: {
  format: (text: string, style: string) => Promise<Spans | typeof glossUnavailable>;
  currentStyle: () => string | null;
  revision?: () => number;
  status: () => Promise<"ready" | "loading" | "unavailable">;
}) {
  const revision = input.revision ?? (() => 0);
  const cached = new Map<string, readonly GlossSpan[]>();
  const jobs = new Map<string, Job>();
  let running = 0;
  let runningHistory = 0;
  let recovery: ReturnType<typeof setTimeout> | null = null;
  let checking = false;
  let scheduled = false;
  let retryDelay = 1_000;

  function finish(job: Job, result: Spans) {
    jobs.delete(job.key);
    if (job.revision !== revision()) result = null;
    if (result !== null) {
      cached.set(job.key, result);
      if (cached.size > 96) cached.delete(cached.keys().next().value!);
    }
    job.resolve(result);
    if (recovery !== null && ![...jobs.values()].some((item) => item.phase === "waiting")) {
      clearTimeout(recovery);
      recovery = null;
    }
  }

  function retryWhenReady() {
    if (recovery !== null || checking) return;
    recovery = setTimeout(async () => {
      recovery = null;
      checking = true;
      const ready = (await input.status().catch(() => "unavailable")) === "ready";
      checking = false;
      const style = input.currentStyle();
      retryDelay = ready ? 1_000 : Math.min(retryDelay * 2, 4_000);
      for (const job of jobs.values()) {
        if (job.phase !== "waiting") continue;
        if (job.style !== style || job.revision !== revision()) finish(job, null);
        else if (ready) {
          job.phase = "queued";
          job.retries++;
        }
      }
      if ([...jobs.values()].some((job) => job.phase === "waiting")) retryWhenReady();
      pump();
    }, retryDelay);
  }

  function pump() {
    const style = input.currentStyle();
    for (const job of jobs.values()) {
      if (job.phase !== "running" && (job.style !== style || job.revision !== revision()))
        finish(job, null);
    }
    while (running < 2) {
      let arrival: Job | undefined;
      let visible: Job | undefined;
      let backfill: Job | undefined;
      let waiting = false;
      for (const item of jobs.values()) {
        if (item.phase === "waiting" && item.viewers > 0) waiting = true;
        if (item.phase !== "queued") continue;
        if (item.live) {
          arrival = item;
          break;
        }
        if (item.viewers > 0) visible = item;
        if (item.warmers > 0) backfill ??= item;
      }
      // Reserve a slot for arrivals, then prefer the newest viewer over idle backfill.
      const job =
        arrival ??
        (runningHistory === 0 ? visible : undefined) ??
        (running === 0 && !waiting ? backfill : undefined);
      if (!job) break;
      const history = !job.live;
      job.phase = "running";
      running++;
      if (history) runningHistory++;
      void input
        .format(job.text, job.style)
        .then(
          (result) => {
            if (result !== glossUnavailable) finish(job, result);
            else if (job.retries < 2 && job.viewers > 0) {
              job.phase = "waiting";
              retryWhenReady();
            } else {
              finish(job, null);
            }
          },
          () => finish(job, null),
        )
        .finally(() => {
          running--;
          if (history) runningHistory--;
          pump();
        });
    }
  }

  return function schedule(text: string, style: string, priority: GlossPriority) {
    const generation = revision();
    const key = `${generation}\u0000${style}\u0000${text}`;
    const result = cached.get(key);
    if (result !== undefined) {
      cached.delete(key);
      cached.set(key, result);
      return { result: Promise.resolve(result), cancel: () => {} };
    }
    let job = jobs.get(key);
    if (!job) {
      const deferred = Promise.withResolvers<Spans>();
      job = {
        revision: generation,
        key,
        text,
        style,
        live: false,
        viewers: 0,
        warmers: 0,
        phase: "queued",
        retries: 0,
        resolve: deferred.resolve,
        result: deferred.promise,
      };
      jobs.set(key, job);
    }
    if (priority === "arrival") job.live = true;
    else if (priority === "visible") job.viewers++;
    else job.warmers++;
    const queued = job;
    // A row effect and a completion notification can both arrive in this render.
    if (!scheduled) {
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        pump();
      });
    }
    let cancelled = false;
    return {
      result: queued.result,
      cancel: () => {
        if (cancelled || priority === "arrival" || jobs.get(key) !== queued) return;
        cancelled = true;
        if (priority === "visible") queued.viewers--;
        else queued.warmers--;
        if (
          queued.viewers === 0 &&
          (queued.phase === "waiting" ||
            (queued.phase === "queued" && !queued.live && queued.warmers === 0))
        )
          finish(queued, null);
      },
    };
  };
}
