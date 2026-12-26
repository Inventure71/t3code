import type { AttentionNavigation } from "../../threadAttention";
import type { TimelineEntry, WorkLogEntry } from "../../session-logic";

function workMatches(entry: WorkLogEntry, target: AttentionNavigation): boolean {
  const item = entry.projectedItem?.item ?? entry.structuredPayload;
  if (!item) return false;
  if (target.kind === "failed" || target.kind === "limited") {
    return (
      item.type === "error" &&
      item.status === "failed" &&
      (target.runId === null || item.runId === target.runId)
    );
  }
  return target.requestId !== null && "requestId" in item && item.requestId === target.requestId;
}

export function timelineAttentionEntry(
  entries: readonly TimelineEntry[],
  target: AttentionNavigation,
): TimelineEntry | undefined {
  return entries.findLast((entry) => {
    switch (entry.kind) {
      case "message":
        return (
          target.kind === "completion" &&
          entry.message.role === "assistant" &&
          !entry.message.streaming &&
          (target.messageId !== null
            ? entry.message.id === target.messageId
            : target.runId !== null && entry.message.runId === target.runId)
        );
      case "proposed-plan":
        return (
          target.kind === "plan" &&
          (target.runId === null || entry.proposedPlan.runId === target.runId)
        );
      case "work":
        return workMatches(entry.entry, target);
      case "event": {
        const { item } = entry.projectedItem;
        return (
          target.requestId !== null &&
          (("requestId" in item && item.requestId === target.requestId) ||
            ((item.type === "secret_request" || item.type === "link_request") &&
              String(item.id) === target.requestId))
        );
      }
      default:
        return false;
    }
  });
}
