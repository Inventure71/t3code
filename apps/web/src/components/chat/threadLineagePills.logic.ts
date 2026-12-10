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
  EnvironmentId,
  ScopedThreadRef,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export type LineagePillMode = "active" | "all";

export interface LineagePillRow<T> {
  readonly id: string;
  readonly parentId: string | null;
  readonly row: T;
  readonly status: string | null;
  readonly request: LineageHumanRequest | null;
}

export interface LineagePillNode<T> extends LineagePillRow<T> {
  readonly children: ReadonlyArray<LineagePillNode<T>>;
  readonly contextOnly: boolean;
}

export type LineageHumanRequest = "approval" | "input";
const runningStatuses = new Set([
  "pending",
  "preparing",
  "queued",
  "starting",
  "running",
  "in_progress",
  "waiting",
  "blocked",
]);
export function isLineageRunning(status: string | null) {
  return status !== null && runningStatuses.has(status);
}

export function deriveLineagePills<T>(
  rows: ReadonlyArray<LineagePillRow<T>>,
  mode: LineagePillMode,
): {
  readonly roots: ReadonlyArray<LineagePillNode<T>>;
  readonly counts: { readonly running: number; readonly attention: number; readonly done: number };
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
  const visit = (row: LineagePillRow<T>): LineagePillNode<T> | null => {
    if (visited.has(row.id)) return null;
    visited.add(row.id);

    const children: LineagePillNode<T>[] = [];
    for (const child of childrenByParent.get(row.id) ?? []) {
      const node = visit(child);
      if (node) children.push(node);
    }

    const active = isLineageRunning(row.status);
    const contextOnly = mode === "active" && !active && row.request === null;
    if (contextOnly && children.length === 0) return null;
    if (row.request !== null) counts.attention += 1;
    else if (active) counts.running += 1;
    else if (!contextOnly && row.status === "completed") counts.done += 1;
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
  return { roots, counts };
}

export type RemoteSubagent = OrchestrationV2Subagent & {
  readonly remoteChild: OrchestrationV2RemoteTaskChild;
};
type RemoteAgentRow = { readonly remote: RemoteSubagent };
export type AgentPillRow =
  | ThreadRelationshipWalkRow
  | RemoteAgentRow
  | { readonly native: OrchestrationV2Subagent };

export function childHumanRequest(
  thread: OrchestrationV2ThreadShell | null | undefined,
): LineageHumanRequest | null {
  if (!thread) return null;
  const request = subagentRequest(thread);
  if (request === "approval" && thread.pendingRuntimeRequest?.kind !== "dynamic_tool_call") {
    return "approval";
  }
  return request === "user_input" &&
    (thread.pendingRuntimeRequest == null || thread.pendingRuntimeRequest.userOnly === true)
    ? "input"
    : null;
}

function lineageThreadKey(threadId: ThreadId) {
  return `thread:${threadId}`;
}

export function buildLineageAgentRows(input: {
  threadId: ThreadId;
  environmentId: EnvironmentId;
  childInputs: ReadonlyArray<{
    environmentId: EnvironmentId;
    id: ThreadId;
    source: OrchestrationV2ThreadShell;
  }>;
  graph: ThreadRelationshipGraph;
  childRows: ReadonlyArray<ThreadRelationshipWalkRow>;
  remoteRows: ReadonlyArray<RemoteAgentRow>;
  descendants: ReadonlyArray<OrchestrationV2ThreadShell>;
  eligible: ReadonlyArray<OrchestrationV2Subagent>;
  familyShellById: ReadonlyMap<ThreadId, OrchestrationV2ThreadShell>;
  isHiddenRelation: (threadId: ThreadId) => boolean;
}): LineagePillRow<AgentPillRow>[] {
  const agentRows: LineagePillRow<AgentPillRow>[] = [];
  const childInputs = new Map(
    input.childInputs.map((child) => [
      scopedThreadKey({ environmentId: child.environmentId, threadId: child.id }),
      child.source,
    ]),
  );
  const humanRequest = (ref: ScopedThreadRef, shell?: OrchestrationV2ThreadShell | null) =>
    childHumanRequest(childInputs.get(scopedThreadKey(ref)) ?? shell);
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
      request: humanRequest({ environmentId: input.environmentId, threadId: row.threadId }, shell),
    });
  }
  for (const row of latestRemoteRows.values()) {
    agentRows.push({
      id: `agent:${row.remote.id}`,
      parentId: keyByAgentId.get(row.remote.parentNodeId) ?? null,
      row,
      status: row.remote.status,
      request: humanRequest(row.remote.remoteChild),
    });
  }
  for (const agent of input.eligible) {
    if (agent.childThreadId !== null || agent.remoteChild !== undefined) continue;
    agentRows.push({
      id: `agent:${agent.id}`,
      parentId: keyByAgentId.get(agent.parentNodeId) ?? null,
      row: { native: agent },
      status: agent.status,
      request: null,
    });
  }
  return agentRows;
}
