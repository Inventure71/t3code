import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  selectLatestSubagentsByChildThread,
  type ThreadRelationshipGraph,
  type ThreadRelationshipWalkRow,
} from "@t3tools/client-runtime/state/thread-relationships";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import type {
  OrchestrationV2RemoteTaskChild,
  OrchestrationV2Subagent,
  OrchestrationV2ThreadShell,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export type LineagePillMode = "active" | "all";

export interface LineagePillRow<T> {
  readonly id: string;
  readonly parentId: string | null;
  readonly row: T;
  readonly status: string | null;
  readonly completedAtMs: number | null;
  readonly attention: boolean;
}

export interface LineagePillNode<T> extends LineagePillRow<T> {
  readonly children: ReadonlyArray<LineagePillNode<T>>;
  readonly contextOnly: boolean;
}

const RECENT_COMPLETION_MS = 5 * 60 * 1_000;
const runningStatuses = new Set([
  "pending",
  "preparing",
  "queued",
  "starting",
  "running",
  "in_progress",
  "waiting",
]);
export function isLineageRunning(status: string | null) {
  return status !== null && runningStatuses.has(status);
}

const terminalStatuses = new Set([
  "cancelled",
  "completed",
  "error",
  "failed",
  "idle",
  "interrupted",
  "rolled_back",
]);

export function deriveLineagePills<T>(
  rows: ReadonlyArray<LineagePillRow<T>>,
  mode: LineagePillMode,
  nowMs: number,
): {
  readonly roots: ReadonlyArray<LineagePillNode<T>>;
  readonly counts: { readonly running: number; readonly attention: number; readonly done: number };
  readonly nextDeadlineMs: number | null;
} {
  const rowsById = new Map<string, LineagePillRow<T>>();
  for (const row of rows) {
    if (!rowsById.has(row.id)) rowsById.set(row.id, row);
  }
  const childrenByParent = new Map<string | null, LineagePillRow<T>[]>();
  for (const row of rowsById.values()) {
    const parentId =
      row.parentId !== null && row.parentId !== row.id && rowsById.has(row.parentId)
        ? row.parentId
        : null;
    const siblings = childrenByParent.get(parentId);
    if (siblings) siblings.push(row);
    else childrenByParent.set(parentId, [row]);
  }

  const visited = new Set<string>();
  const counts = { running: 0, attention: 0, done: 0 };
  let nextDeadlineMs: number | null = null;
  const visit = (row: LineagePillRow<T>): LineagePillNode<T> | null => {
    if (visited.has(row.id)) return null;
    visited.add(row.id);

    const children: LineagePillNode<T>[] = [];
    for (const child of childrenByParent.get(row.id) ?? []) {
      const node = visit(child);
      if (node) children.push(node);
    }

    const status = row.status ?? "";
    const failed = status === "failed" || status === "error";
    const deadline =
      row.completedAtMs !== null && Number.isFinite(row.completedAtMs)
        ? row.completedAtMs + RECENT_COMPLETION_MS
        : null;
    const canExpire =
      mode === "active" &&
      terminalStatuses.has(status) &&
      !row.attention &&
      !(failed && deadline === null);
    const contextOnly = canExpire && (deadline === null || deadline <= nowMs);
    if (contextOnly && children.length === 0) return null;
    if (!contextOnly) {
      if (canExpire && deadline !== null) {
        nextDeadlineMs = Math.min(nextDeadlineMs ?? deadline, deadline);
      }
      if (row.attention || failed) counts.attention += 1;
      else if (isLineageRunning(status)) counts.running += 1;
      else if (status === "completed" || status === "idle") counts.done += 1;
    }
    return { ...row, children, contextOnly };
  };

  const roots: LineagePillNode<T>[] = [];
  for (const row of childrenByParent.get(null) ?? []) {
    const root = visit(row);
    if (root) roots.push(root);
  }
  // A cycle has no natural root. Show its first row at the root and omit the back edge.
  for (const row of rowsById.values()) {
    const root = visit(row);
    if (root) roots.push(root);
  }
  return { roots, counts, nextDeadlineMs };
}

export type RemoteSubagent = OrchestrationV2Subagent & {
  readonly remoteChild: OrchestrationV2RemoteTaskChild;
};
type RemoteAgentRow = { readonly remote: RemoteSubagent };
export type AgentPillRow =
  | ThreadRelationshipWalkRow
  | RemoteAgentRow
  | { readonly native: OrchestrationV2Subagent };

export function childNeedsAttention(thread: OrchestrationV2ThreadShell | null | undefined) {
  if (!thread) return false;
  const request = subagentRequest(thread);
  return (
    request === "approval" ||
    (request === "user_input" &&
      (thread.pendingRuntimeRequest == null || thread.pendingRuntimeRequest.userOnly === true))
  );
}

function epochMillis(date: DateTime.Utc | null | undefined) {
  return date == null ? null : DateTime.toEpochMillis(date);
}

function lineageThreadKey(threadId: ThreadId) {
  return `thread:${threadId}`;
}

export function buildLineageAgentRows(input: {
  threadId: ThreadId;
  graph: ThreadRelationshipGraph;
  childRows: ReadonlyArray<ThreadRelationshipWalkRow>;
  remoteRows: ReadonlyArray<RemoteAgentRow>;
  descendants: ReadonlyArray<OrchestrationV2ThreadShell>;
  eligible: ReadonlyArray<OrchestrationV2Subagent>;
  familyShellById: ReadonlyMap<ThreadId, OrchestrationV2ThreadShell>;
  isHiddenRelation: (threadId: ThreadId) => boolean;
}): LineagePillRow<AgentPillRow>[] {
  const agentRows: LineagePillRow<AgentPillRow>[] = [];
  const childRows = [...input.childRows];
  const directIds = new Set(childRows.map((row) => row.threadId));
  const descendantIds = new Set(input.descendants.map((thread) => thread.id));
  for (const edge of input.graph.edges) {
    if (
      edge.kind !== "subagent" ||
      edge.sourceThreadId === input.threadId ||
      !descendantIds.has(edge.targetThreadId) ||
      !descendantIds.has(edge.sourceThreadId) ||
      input.isHiddenRelation(edge.sourceThreadId) ||
      input.isHiddenRelation(edge.targetThreadId)
    )
      continue;
    if (!directIds.has(edge.targetThreadId)) {
      childRows.push({
        threadId: edge.targetThreadId,
        fromThreadId: edge.sourceThreadId,
        depth: 1,
        edge,
      });
    }
  }
  const keyByAgentId = new Map(
    input.eligible.map((agent) => [
      agent.id,
      agent.childThreadId === null ? `agent:${agent.id}` : lineageThreadKey(agent.childThreadId),
    ]),
  );
  const latestRemoteRows = new Map<string, RemoteAgentRow>();
  for (const row of input.remoteRows) {
    const target = row.remote.remoteChild;
    const key = scopedThreadKey(target);
    const previous = latestRemoteRows.get(key);
    if (
      previous === undefined ||
      DateTime.toEpochMillis(row.remote.updatedAt) >=
        DateTime.toEpochMillis(previous.remote.updatedAt)
    )
      latestRemoteRows.set(key, row);
  }
  for (const row of latestRemoteRows.values())
    keyByAgentId.set(row.remote.id, `agent:${row.remote.id}`);
  const rawByChild = selectLatestSubagentsByChildThread(input.eligible);
  for (const row of childRows) {
    const shell =
      input.familyShellById.get(row.threadId) ?? input.graph.nodes.get(row.threadId)?.thread;
    const agent = rawByChild.get(row.threadId);
    const parent = agent === undefined ? undefined : keyByAgentId.get(agent.parentNodeId);
    agentRows.push({
      id: lineageThreadKey(row.threadId),
      parentId:
        parent ??
        (row.edge.sourceThreadId === input.threadId
          ? null
          : lineageThreadKey(row.edge.sourceThreadId)),
      row,
      status: row.edge.status,
      attention: childNeedsAttention(shell),
      completedAtMs: epochMillis(shell?.latestRunCompletedAt ?? agent?.completedAt),
    });
  }
  for (const row of latestRemoteRows.values()) {
    agentRows.push({
      id: `agent:${row.remote.id}`,
      parentId: keyByAgentId.get(row.remote.parentNodeId) ?? null,
      row,
      status: row.remote.status,
      attention: false,
      completedAtMs: epochMillis(row.remote.completedAt),
    });
  }
  for (const agent of input.eligible) {
    if (agent.childThreadId !== null || agent.remoteChild !== undefined) continue;
    agentRows.push({
      id: `agent:${agent.id}`,
      parentId: keyByAgentId.get(agent.parentNodeId) ?? null,
      row: { native: agent },
      status: agent.status,
      attention: false,
      completedAtMs: epochMillis(agent.completedAt),
    });
  }
  return agentRows;
}
