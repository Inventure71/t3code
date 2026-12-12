import type { OrchestrationV2Run, OrchestrationV2TurnItem, RunId } from "@t3tools/contracts";
import { workEntryDisplayIndicatesToolFailure } from "@t3tools/client-runtime/work-log/presentation";
import { stableStringify } from "@t3tools/shared/relaySigning";
import * as DateTime from "effect/DateTime";
import type { TimelineEntry } from "../../session-logic";
import type { TurnDiffSummary } from "../../types";
import type { MessagesTimelineRow, TimelineLatestRun } from "./MessagesTimeline.logic";

export type SignalRun = Pick<OrchestrationV2Run, "id"> &
  Partial<Pick<OrchestrationV2Run, "status" | "userMessageId">>;
type Outcome = "failed" | "recovered" | "unconfirmed";
export type TurnSignal = Outcome | "approval" | "plan" | "change" | "answer" | "bookmark";
export interface TurnSignals {
  dots: Set<TurnSignal>;
  issue?: { outcome: Outcome; item?: OrchestrationV2TurnItem | undefined };
}

// Only compare complete inputs within the same run and agent. Tool names and
// shortened display commands alone can refer to unrelated work.
function operation(item: OrchestrationV2TurnItem | undefined) {
  if (!item?.runId) return;
  if (item.type === "command_execution" && item.input.trim()) {
    return JSON.stringify([item.threadId, item.runId, item.nodeId, item.type, item.input]);
  }
  if (item.type === "dynamic_tool" && item.toolName && item.input != null) {
    return stableStringify([
      item.threadId,
      item.runId,
      item.nodeId,
      item.type,
      item.toolName,
      item.input,
    ]);
  }
}

export function turnSignals(
  entries: readonly TimelineEntry[],
  diffs: readonly TurnDiffSummary[],
  marks: readonly { id: string }[],
  rows: readonly MessagesTimelineRow[],
  runs: readonly SignalRun[],
  latest: Pick<TimelineLatestRun, "runId" | "status"> | null,
) {
  const answers = new Set(
    rows.flatMap((row) =>
      row.kind === "message" &&
      (row.showAssistantMeta || row.assistantMetaBelow) &&
      !row.assistantCopyStreaming &&
      (!row.projectedItem || row.projectedItem.item.status === "completed")
        ? [row.message.id]
        : [],
    ),
  );
  const signals = new Map<string, TurnSignals>();
  const edited = new Set(
    diffs.filter((d) => d.files.length || d.repositories?.length).map((d) => d.runId),
  );
  const saved = new Set(marks.map((mark) => mark.id));
  const failedRuns = new Map(
    runs.filter((run) => run.status === "failed").map((run) => [run.id, run.userMessageId]),
  );
  if (latest?.status === "failed" && !failedRuns.has(latest.runId))
    failedRuns.set(latest.runId, undefined);
  let current: TurnSignals | undefined;
  const byRun = new Map<RunId, TurnSignals>();
  const pending = new Map<TurnSignals, Map<string, OrchestrationV2TurnItem>>();

  for (const entry of entries) {
    if (entry.kind === "message" && entry.message.role === "user") {
      current = { dots: new Set() };
      const { runId, id } = entry.message;
      if (runId && failedRuns.has(runId) && (failedRuns.get(runId) ?? id) === id)
        current.issue = { outcome: "failed" };
      if (runId) byRun.set(runId, current);
      signals.set(entry.id, current);
    }
    if (!current) continue;
    if (entry.kind === "message") {
      const message = entry.message;
      if (saved.has(message.id)) current.dots.add("bookmark");
      if (message.runId && edited.has(message.runId)) current.dots.add("change");
      if (answers.has(message.id) && message.text.trim()) current.dots.add("answer");
    }
    if (entry.kind === "proposed-plan") current.dots.add("plan");
    const work = entry.kind === "work" ? entry.entry : undefined;
    if (work?.changedFiles?.length) current.dots.add("change");
    const item =
      entry.kind === "message" || entry.kind === "event"
        ? entry.projectedItem?.item
        : (work?.projectedItem?.item ?? work?.structuredPayload);
    const type = item?.type ?? work?.itemType;
    if (type === "approval_request") current.dots.add("approval");
    if (type === "file_change") current.dots.add("change");

    // Background steps can finish after the next prompt. Never charge their failure to that prompt.
    const owner = item?.runId ? byRun.get(item.runId) : current;
    if (!owner) continue;
    if (owner.issue?.outcome === "failed") {
      if (item?.type === "error" && item.status === "failed") owner.issue.item = item;
      continue;
    }
    if (item?.type === "error" && item.retry && item.status === "completed") {
      owner.issue ??= { outcome: "recovered", item };
      continue;
    }

    const failed =
      item?.status === "failed" ||
      work?.tone === "error" ||
      work?.toolLifecycleStatus === "failed" ||
      (item?.status === "completed" &&
        ((item.type === "command_execution" &&
          (item.exitCode !== undefined ? item.exitCode !== 0 : item.outputIndicatesFailure)) ||
          (item.type === "dynamic_tool" && work && workEntryDisplayIndicatesToolFailure(work))));
    if (failed) {
      const key = operation(item);
      if (!key || !item) {
        owner.issue = { outcome: "unconfirmed", item };
        continue;
      }
      const failures = pending.get(owner) ?? new Map<string, OrchestrationV2TurnItem>();
      failures.set(key, item);
      pending.set(owner, failures);
    } else if (item?.status === "completed") {
      const failures = pending.get(owner);
      if (!failures?.size) continue;
      const key = operation(item);
      if (!key) continue;
      const previous = failures.get(key);
      if (!previous || previous.id === item.id) continue;
      if (
        item.startedAt &&
        previous.completedAt &&
        DateTime.isLessThan(item.startedAt, previous.completedAt)
      )
        continue;
      failures.delete(key);
      owner.issue ??= { outcome: "recovered", item: previous };
    }
  }
  for (const [owner, failures] of pending) {
    if (failures.size)
      owner.issue = { outcome: "unconfirmed", item: failures.values().next().value };
  }
  for (const turn of signals.values()) {
    if (turn.issue) turn.dots.add(turn.issue.outcome);
  }
  return signals;
}
