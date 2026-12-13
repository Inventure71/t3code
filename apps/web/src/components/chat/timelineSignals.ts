import type { OrchestrationV2Run, OrchestrationV2TurnItem, RunId } from "@t3tools/contracts";
import { workEntryDisplayIndicatesToolFailure } from "@t3tools/client-runtime/work-log/presentation";
import { stableStringify } from "@t3tools/shared/relaySigning";
import * as DateTime from "effect/DateTime";
import type { TimelineEntry } from "../../session-logic";
import type { TurnDiffSummary } from "../../types";
import { isPersonalPrompt } from "./pinnedPrompt";
import type { MessagesTimelineRow, TimelineLatestRun } from "./MessagesTimeline.logic";

export type SignalRun = Pick<OrchestrationV2Run, "id"> &
  Partial<Pick<OrchestrationV2Run, "status" | "userMessageId">>;
type Outcome = "failed" | "recovered" | "unconfirmed";
export type TurnSignal = Outcome | "approval" | "plan" | "change" | "answer" | "bookmark";
export interface TurnSignals {
  dots: Set<TurnSignal>;
  issue?: { outcome: Outcome; item?: OrchestrationV2TurnItem | undefined };
}

// The same immutable work items are revisited on every streamed update.
const operationKeys = new WeakMap<OrchestrationV2TurnItem, string>();

// Only compare complete inputs within the same run and agent. Tool names and
// shortened display commands alone can refer to unrelated work.
function operation(item: OrchestrationV2TurnItem | undefined) {
  if (!item?.runId) return;
  const cached = operationKeys.get(item);
  if (cached !== undefined) return cached;
  let key: string;
  if (item.type === "command_execution" && item.input.trim()) {
    key = JSON.stringify([item.threadId, item.runId, item.nodeId, item.type, item.input]);
  } else if (item.type === "dynamic_tool" && item.toolName && item.input != null) {
    key = stableStringify([
      item.threadId,
      item.runId,
      item.nodeId,
      item.type,
      item.toolName,
      item.input,
    ]);
  } else return;
  operationKeys.set(item, key);
  return key;
}

export function turnSignals(
  entries: readonly TimelineEntry[],
  diffs: readonly TurnDiffSummary[],
  marks: readonly { id: string }[],
  rows: readonly MessagesTimelineRow[],
  runs: readonly SignalRun[],
  latest: Pick<TimelineLatestRun, "runId" | "status"> | null,
) {
  const answers = new Set<string>();
  for (const row of rows) {
    if (
      row.kind === "message" &&
      (row.showAssistantMeta || row.assistantMetaBelow) &&
      !row.assistantCopyStreaming &&
      (!row.projectedItem || row.projectedItem.item.status === "completed")
    )
      answers.add(row.message.id);
  }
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
  type FailedStep = { owner: TurnSignals; item: OrchestrationV2TurnItem };
  const pending = new Map<RunId, Map<string, FailedStep>>();

  for (const entry of entries) {
    if (entry.kind === "message" && entry.message.role === "user") {
      current = { dots: new Set() };
      const { runId, id } = entry.message;
      if (
        runId &&
        failedRuns.has(runId) &&
        (failedRuns.get(runId) ? failedRuns.get(runId) === id : !byRun.has(runId))
      )
        current.issue = { outcome: "failed" };
      if (
        runId &&
        (!byRun.has(runId) ||
          (isPersonalPrompt(entry.message) && byRun.get(runId)?.issue?.outcome !== "failed"))
      )
        byRun.set(runId, current);
      signals.set(entry.id, current);
      if (saved.has(id)) current.dots.add("bookmark");
    }
    if (!current) continue;
    const work = entry.kind === "work" ? entry.entry : undefined;
    const item =
      entry.kind === "message" || entry.kind === "event"
        ? entry.projectedItem?.item
        : (work?.projectedItem?.item ?? work?.structuredPayload);
    const runId =
      entry.kind === "message"
        ? entry.message.runId
        : entry.kind === "proposed-plan"
          ? entry.proposedPlan.runId
          : (item?.runId ?? work?.runId);
    // A background step can finish after the next prompt or an agent handoff.
    const owner = runId ? byRun.get(runId) : current;
    if (!owner) continue;
    if (entry.kind === "message") {
      const message = entry.message;
      if (message.role !== "user" && saved.has(message.id)) owner.dots.add("bookmark");
      if (message.runId && edited.has(message.runId)) owner.dots.add("change");
      if (answers.has(message.id) && message.text.trim()) owner.dots.add("answer");
    }
    if (entry.kind === "proposed-plan") owner.dots.add("plan");
    const type = item?.type ?? work?.itemType;
    if (type === "approval_request") owner.dots.add("approval");
    if (type === "file_change" || work?.changedFiles?.length) owner.dots.add("change");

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
      if (!key || !item?.runId) {
        owner.issue = { outcome: "unconfirmed", item };
        continue;
      }
      const failures = pending.get(item.runId) ?? new Map<string, FailedStep>();
      failures.set(key, { owner, item });
      pending.set(item.runId, failures);
    } else if (item?.status === "completed" && item.runId) {
      const failures = pending.get(item.runId);
      if (!failures?.size) continue;
      const key = operation(item);
      if (!key) continue;
      const step = failures.get(key);
      if (!step || step.item.id === item.id) continue;
      const previous = step.item;
      if (
        item.startedAt &&
        previous.completedAt &&
        DateTime.isLessThan(item.startedAt, previous.completedAt)
      )
        continue;
      failures.delete(key);
      step.owner.issue ??= { outcome: "recovered", item: previous };
    }
  }
  for (const failures of pending.values()) {
    for (const { owner, item } of failures.values()) owner.issue = { outcome: "unconfirmed", item };
  }
  for (const turn of signals.values()) {
    if (turn.issue) turn.dots.add(turn.issue.outcome);
  }
  return signals;
}
