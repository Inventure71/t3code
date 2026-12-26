import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import type { MessageId, RunId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
export type AttentionKind =
  | "approval"
  | "input"
  | "request"
  | "failed"
  | "limited"
  | "plan"
  | "completion";

export interface AttentionTarget {
  readonly kind: AttentionKind;
  readonly requestId: RuntimeRequestId | null;
  readonly runId: RunId | null;
  readonly messageId: MessageId | null;
}

type AttentionThread = Pick<
  EnvironmentThreadShell,
  | "archivedAt"
  | "latestRun"
  | "lastVisitedAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "runtime"
  | "remoteWorking"
  | "interactionMode"
  | "hasActionableProposedPlan"
  | "pendingBackgroundTasks"
  | "lineage"
  | "visibleItemCount"
> & {
  readonly source: Pick<
    EnvironmentThreadShell["source"],
    | "latestVisibleMessage"
    | "activeRunId"
    | "latestRunBackgroundWake"
    | "latestRunCompletedAt"
    | "latestRunStopRequested"
    | "latestRunQuiet"
    | "pendingRuntimeRequest"
  >;
};

export function resolveAttentionTarget(thread: AttentionThread): AttentionTarget | null {
  if (thread.archivedAt !== null) return null;
  const { latestRun, runtime, source } = thread;
  const request = source.pendingRuntimeRequest;
  const runId = latestRun?.runId ?? null;
  const target = (kind: AttentionKind, requestId: RuntimeRequestId | null = null) =>
    ({ kind, requestId, runId, messageId: null }) satisfies AttentionTarget;
  if (thread.hasPendingApprovals) return target("approval", request?.id ?? null);
  if (thread.pendingSubagentRequest === "approval") return target("approval");
  if (thread.hasPendingUserInput)
    return target("input", request?.kind === "user_input" ? request.id : null);
  if (thread.pendingSubagentRequest === "user_input") return target("input");
  if ((thread.pendingGuestMessageCount ?? 0) > 0) return target("request");

  if (thread.remoteWorking || source.activeRunId !== null) return null;
  if (runtime?.status === "failed" && runtime.lastErrorClass === "usage_limit")
    return target("limited");
  if (
    !source.latestRunStopRequested &&
    (latestRun?.status === "failed" || (runtime?.status === "failed" && runtime.lastError))
  )
    return target("failed");
  if (thread.interactionMode === "plan" && thread.hasActionableProposedPlan) return target("plan");

  if (!hasCompletedResult(thread) || !hasUnseenCompletion(thread)) return null;
  const message = source.latestVisibleMessage;
  // Current shells omit message bodies. The chat resolves the reply by run when it loads.
  return { ...target("completion"), messageId: message?.role === "assistant" ? message.id : null };
}

function hasCompletedResult(thread: AttentionThread): boolean {
  const { latestRun, source } = thread;
  return (
    thread.archivedAt === null &&
    !thread.remoteWorking &&
    source.activeRunId === null &&
    latestRun?.status === "completed" &&
    source.latestRunCompletedAt != null &&
    !source.latestRunStopRequested &&
    !source.latestRunBackgroundWake &&
    thread.lineage.relationshipToParent !== "subagent" &&
    thread.visibleItemCount > 0 &&
    !backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)
  );
}

export function resolveUrgentThreadRequest(thread: AttentionThread): AttentionTarget | null {
  if (thread.archivedAt !== null) return null;
  // The server exposes both secure request cards and runtime questions as user_input.
  const request = thread.source.pendingRuntimeRequest;
  if (request?.kind !== "user_input" && thread.pendingSubagentRequest !== "user_input") {
    const candidate = resolveAttentionTarget(thread);
    return candidate &&
      (candidate.kind === "approval" ||
        candidate.kind === "failed" ||
        candidate.kind === "limited" ||
        candidate.kind === "input")
      ? candidate
      : null;
  }
  return {
    kind: "input",
    requestId: request?.kind === "user_input" ? request.id : null,
    runId: thread.latestRun?.runId ?? null,
    messageId: null,
  };
}

export function hasUnreadAttentionResult(thread: AttentionThread): boolean {
  return hasCompletedResult(thread) && hasUnseenCompletion(thread);
}

export function hasUnreadSideChatResult(thread: AttentionThread): boolean {
  return (
    thread.lineage.sideChat === true &&
    hasCompletedResult(thread) &&
    (thread.lastVisitedAt == null || hasUnseenCompletion(thread))
  );
}

export interface AttentionEntry extends AttentionTarget, ScopedThreadRef {
  readonly key: string;
  readonly title: string;
  readonly unreadResult: boolean;
}

export interface AttentionNavigation extends AttentionTarget {
  readonly key: string;
  readonly token: string;
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    nowForYou?: AttentionNavigation;
  }
}

export function attentionNavigation(entry: AttentionEntry, token: string): AttentionNavigation {
  const { kind, requestId, runId, messageId, key } = entry;
  return { kind, requestId, runId, messageId, key, token };
}

export function attentionNavigationForThread(
  navigation: AttentionNavigation | undefined,
  thread: ScopedThreadRef | null,
) {
  return thread && navigation?.key === scopedThreadKey(thread) ? navigation : undefined;
}

export function attentionEntry(
  thread: EnvironmentThreadShell,
  target: AttentionTarget,
  unreadResult: boolean,
): AttentionEntry {
  return {
    ...target,
    environmentId: thread.environmentId,
    threadId: thread.id,
    key: scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
    title: thread.title,
    unreadResult,
  };
}
