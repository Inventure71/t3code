import { afterEach, expect, it, vi } from "vite-plus/test";
import { createGlossQueue } from "./glossQueue";
import { glossUnavailable, type GlossSpan } from "./glossClient";

afterEach(() => vi.useRealTimers());

it("reserves capacity for a new reply, shares its work, and drops history after navigation", async () => {
  const oldest = Promise.withResolvers<readonly GlossSpan[]>();
  const newest = Promise.withResolvers<readonly GlossSpan[]>();
  const format = vi.fn((text: string) => (text === "new reply" ? newest.promise : oldest.promise));
  const schedule = createGlossQueue({
    format,
    currentStyle: () => "balanced",
    status: async () => "ready",
  });
  const first = schedule("visible history", "balanced", "visible");
  await Promise.resolve();
  const discarded = schedule("no longer visible", "balanced", "visible");
  const arrival = schedule("new reply", "balanced", "arrival");
  const painted = schedule("new reply", "balanced", "visible");
  discarded.cancel();
  await Promise.resolve();
  expect(format.mock.calls.map(([text]) => text)).toEqual(["visible history", "new reply"]);
  expect(arrival.result).toBe(painted.result);
  await expect(discarded.result).resolves.toBeNull();
  newest.resolve([]);
  oldest.resolve([]);
  await Promise.all([first.result, painted.result]);
  expect(format).toHaveBeenCalledTimes(2);
});

it("retries a visible message when Gloss is ready again", async () => {
  vi.useFakeTimers();
  let ready = false;
  let accepting = false;
  const format = vi.fn(
    async (_text: string): Promise<readonly GlossSpan[] | typeof glossUnavailable> => {
      if (!accepting) return glossUnavailable;
      return [];
    },
  );
  const status = vi.fn(async () => (ready ? ("ready" as const) : ("loading" as const)));
  const schedule = createGlossQueue({
    format,
    currentStyle: () => "balanced",
    status,
  });
  const visible = schedule("reply stays open", "balanced", "visible");
  const backfill = schedule("older reply", "balanced", "backfill");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(format).toHaveBeenCalledTimes(1);
  expect(status).toHaveBeenCalledTimes(1);
  ready = true;
  await vi.advanceTimersByTimeAsync(2_000);
  expect(format).toHaveBeenCalledTimes(2);
  accepting = true;
  await vi.advanceTimersByTimeAsync(1_000);
  await expect(visible.result).resolves.toEqual([]);
  await expect(backfill.result).resolves.toEqual([]);
  expect(format.mock.calls.map(([text]) => text)).toEqual([
    "reply stays open",
    "reply stays open",
    "reply stays open",
    "older reply",
  ]);
});

it("fills idle capacity with recent history and abandons queued work after a thread leaves", async () => {
  const running = new Map<string, ReturnType<typeof Promise.withResolvers<readonly GlossSpan[]>>>();
  const warmStarted = Promise.withResolvers<void>();
  const format = vi.fn((text: string) => {
    if (text === "recent reply") warmStarted.resolve();
    const response = Promise.withResolvers<readonly GlossSpan[]>();
    running.set(text, response);
    return response.promise;
  });
  const schedule = createGlossQueue({
    format,
    currentStyle: () => "balanced",
    status: async () => "ready",
  });
  const warmer = schedule("recent reply", "balanced", "backfill");
  const discarded = schedule("left conversation", "balanced", "backfill");
  const visible = schedule("viewed reply", "balanced", "visible");
  const arrival = schedule("new reply", "balanced", "arrival");
  await Promise.resolve();
  expect(format.mock.calls.map(([text]) => text)).toEqual(["new reply", "viewed reply"]);

  discarded.cancel();
  await expect(discarded.result).resolves.toBeNull();
  running.get("new reply")!.resolve([]);
  await arrival.result;
  expect(format).toHaveBeenCalledTimes(2);
  running.get("viewed reply")!.resolve([]);
  await visible.result;
  await warmStarted.promise;
  expect(format).toHaveBeenLastCalledWith("recent reply", "balanced");
  const promoted = schedule("recent reply", "balanced", "visible");
  expect(promoted.result).toBe(warmer.result);
  running.get("recent reply")!.resolve([]);
  await promoted.result;

  const reopened = schedule("recent reply", "balanced", "visible");
  await expect(reopened.result).resolves.toEqual([]);
  expect(format).toHaveBeenCalledTimes(3);
});

it("isolates model changes from cached replies and late responses", async () => {
  const late = Promise.withResolvers<readonly GlossSpan[]>();
  let revision = 0;
  const format = vi.fn(async (text: string) =>
    text === "in flight" && revision === 0
      ? late.promise
      : [{ start: 0, end: 1, label: String(revision) }],
  );
  const schedule = createGlossQueue({
    format,
    revision: () => revision,
    currentStyle: () => "balanced",
    status: async () => "ready",
  });
  const visible = (text: string) => schedule(text, "balanced", "visible").result;
  await expect(visible("cached")).resolves.toMatchObject([{ label: "0" }]);
  const pending = visible("in flight");
  await Promise.resolve();
  revision++;
  const current = visible("in flight");
  late.resolve([]);
  await expect(pending).resolves.toBeNull();
  await expect(current).resolves.toMatchObject([{ label: "1" }]);
  await expect(visible("cached")).resolves.toMatchObject([{ label: "1" }]);
  expect(format).toHaveBeenCalledTimes(4);
});

it("backs off during an outage and recovers without remounting visible replies", async () => {
  vi.useFakeTimers();
  let ready = false;
  const status = vi.fn(async () => (ready ? ("ready" as const) : ("unavailable" as const)));
  const schedule = createGlossQueue({
    format: async (): Promise<string | typeof glossUnavailable> =>
      ready ? "formatted" : glossUnavailable,
    currentStyle: () => "balanced",
    status,
  });
  const reply = schedule("visible reply", "balanced", "visible");
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(status.mock.calls.length).toBeLessThan(70);
  ready = true;
  await vi.advanceTimersByTimeAsync(60_000);
  await expect(reply.result).resolves.toBe("formatted");
  expect(vi.getTimerCount()).toBe(0);
});
