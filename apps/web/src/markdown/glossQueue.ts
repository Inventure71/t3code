import { glossUnavailable } from "./glossClient";

export type GlossPriority = "arrival" | "visible" | "backfill";
type Job<T> = {
  revision: number;
  key: string;
  style: string;
  text: string;
  live: boolean;
  viewers: number;
  warmers: number;
  phase: "queued" | "running" | "waiting";
  retries: number;
  result: Promise<T | null>;
  resolve: (result: T | null) => void;
};

export function createGlossQueue<T>(input: {
  format: (text: string, style: string) => Promise<T | null | typeof glossUnavailable>;
  currentStyle: () => string | null;
  revision?: () => number;
  status: () => Promise<"ready" | "loading" | "unavailable">;
}) {
  const revision = input.revision ?? (() => 0);
  const cached = new Map<string, T>();
  const jobs = new Map<string, Job<T>>();
  let running = 0;
  let runningHistory = 0;
  let recovery: ReturnType<typeof setTimeout> | null = null;
  let checking = false;
  let scheduled = false;
  let retryDelay = 1_000;

  function clearRecovery() {
    if (recovery !== null) clearTimeout(recovery);
    recovery = null;
    if (typeof window !== "undefined") window.removeEventListener("focus", checkStatus);
  }

  function finish(job: Job<T>, result: T | null) {
    jobs.delete(job.key);
    if (job.revision !== revision()) result = null;
    if (result !== null) {
      cached.set(job.key, result);
      if (cached.size > 96) cached.delete(cached.keys().next().value!);
    }
    job.resolve(result);
    if (recovery !== null && ![...jobs.values()].some((item) => item.phase === "waiting")) {
      clearRecovery();
      retryDelay = 1_000;
    }
  }

  function retryWhenReady() {
    if (recovery !== null || checking) return;
    recovery = setTimeout(checkStatus, retryDelay);
    if (typeof window !== "undefined") window.addEventListener("focus", checkStatus);
  }

  async function checkStatus() {
    if (recovery === null) return;
    clearRecovery();
    checking = true;
    const status = await input.status().catch(() => "unavailable");
    checking = false;
    const style = input.currentStyle();
    const ready = status === "ready";
    // Keep short retries during a model load, but back off when the service is offline.
    retryDelay = ready ? 1_000 : Math.min(retryDelay * 2, status === "loading" ? 4_000 : 60_000);
    for (const job of jobs.values()) {
      if (job.phase !== "waiting") continue;
      if (job.style !== style || job.revision !== revision()) finish(job, null);
      else if (ready) {
        job.phase = "queued";
        job.retries++;
      }
    }
    if ([...jobs.values()].some((job) => job.phase === "waiting")) retryWhenReady();
    else retryDelay = 1_000;
    pump();
  }

  function pump() {
    const style = input.currentStyle();
    for (const job of jobs.values()) {
      if (job.phase !== "running" && (job.style !== style || job.revision !== revision()))
        finish(job, null);
    }
    while (running < 2) {
      let arrival: Job<T> | undefined;
      let visible: Job<T> | undefined;
      let backfill: Job<T> | undefined;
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
            if (result !== glossUnavailable) {
              finish(job, result);
              if (result !== null && recovery !== null && retryDelay > 4_000) void checkStatus();
            } else if (job.retries < 2 && job.viewers > 0) {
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
      const deferred = Promise.withResolvers<T | null>();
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
