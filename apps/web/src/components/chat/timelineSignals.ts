import type { OrchestrationV2Run } from "@t3tools/contracts/orchestrationV2";
import type { RunId } from "@t3tools/contracts/baseSchemas";
import type { TimelineEntry } from "../../session-logic";
import { isPersonalPrompt } from "./pinnedPrompt";
import type { TimelineLatestRun } from "./MessagesTimeline.logic";

export type SignalRun = Pick<OrchestrationV2Run, "id"> &
  Partial<Pick<OrchestrationV2Run, "status" | "userMessageId">>;
export type TurnSignal = "failed" | "bookmark";
export interface TurnSignals {
  dots: Set<TurnSignal>;
  failure?: string;
}

export function turnSignals(
  entries: readonly TimelineEntry[],
  marks: readonly { id: string }[],
  runs: readonly SignalRun[],
  latest: Pick<TimelineLatestRun, "runId" | "status"> | null,
) {
  const signals = new Map<string, TurnSignals>();
  const failedRuns = new Map(
    runs.filter((run) => run.status === "failed").map((run) => [run.id, run.userMessageId]),
  );
  if (latest?.status === "failed" && !failedRuns.has(latest.runId))
    failedRuns.set(latest.runId, undefined);
  if (!marks.length && !failedRuns.size) return signals;

  const saved = new Set(marks.map((mark) => mark.id));
  const byRun = new Map<RunId, string>();
  let current: string | undefined;
  function mark(id: string, dot: TurnSignal) {
    const turn = signals.get(id) ?? { dots: new Set<TurnSignal>() };
    turn.dots.add(dot);
    signals.set(id, turn);
  }

  for (const entry of entries) {
    if (entry.kind === "message") {
      const message = entry.message;
      const { id, runId } = message;
      if (message.role === "user") {
        current = entry.id;
        if (saved.has(id)) mark(current, "bookmark");
        if (!runId) continue;
        const previous = byRun.get(runId);
        const failed =
          failedRuns.has(runId) &&
          (failedRuns.get(runId) ? failedRuns.get(runId) === id : !previous);
        if (failed) mark(current, "failed");
        if (
          !previous ||
          failed ||
          (isPersonalPrompt(message) && !signals.get(previous)?.dots.has("failed"))
        )
          byRun.set(runId, current);
      } else if (saved.has(id)) {
        const owner = runId ? byRun.get(runId) : current;
        if (owner) mark(owner, "bookmark");
      }
      continue;
    }
    if (!failedRuns.size) continue;
    const item =
      entry.kind === "work"
        ? (entry.entry.projectedItem?.item ?? entry.entry.structuredPayload)
        : entry.kind === "event"
          ? entry.projectedItem.item
          : undefined;
    if (item?.type !== "error" || item.status !== "failed" || !item.runId) continue;
    const owner = byRun.get(item.runId);
    const turn = owner && signals.get(owner);
    if (turn && turn.dots.has("failed")) turn.failure = item.failure.message.slice(0, 200);
  }
  return signals;
}
