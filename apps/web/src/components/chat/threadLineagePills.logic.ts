import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { normalizeSubagentStatus } from "@t3tools/client-runtime/state/thread-subagents";
import {
  selectLatestSubagentsByChildThread,
  type ThreadRelationshipGraph,
  type ThreadRelationshipWalkRow,
} from "@t3tools/client-runtime/state/thread-relationships";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  isOrchestrationV2WorkActive,
  type OrchestrationV2RemoteTaskChild,
  type OrchestrationV2Subagent,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import { backgroundWorkNeedsUserAction } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as DateTime from "effect/DateTime";

export type LineagePillMode = "active" | "all";

export interface LineagePillRow<T> {
  readonly id: string;
  readonly parentId: string | null;
  readonly row: T;
  readonly status: string | null;
  readonly request: LineageHumanRequest | null;
  readonly historyOnly: boolean;
}

export interface LineagePillNode<T> extends LineagePillRow<T> {
  readonly children: ReadonlyArray<LineagePillNode<T>>;
  readonly contextOnly: boolean;
}

export type LineageHumanRequest = "approval" | "input" | "parent";

export function childAgentStatus(
  status: string | null,
  thread: OrchestrationV2ThreadShell | null | undefined,
) {
  return thread?.blockedOnThreadWait && isOrchestrationV2WorkActive(normalizeSubagentStatus(status))
    ? "blocked"
    : status;
}

export function lineageAgentState(status: string | null, request: LineageHumanRequest | null) {
  if (request === "approval" || request === "input") return "attention";
  if (request === "parent") return "waiting";
  switch (normalizeSubagentStatus(status)) {
    case "pending":
      return "queued";
    case "running":
      return "running";
    case "waiting":
      return "waiting";
    case "completed":
      return "done";
    case "failed":
      return "failed";
    default:
      return "other";
  }
}

type LineageCounts = Record<"running" | "waiting" | "attention" | "failed" | "done", number>;

export function deriveLineagePills<T>(
  rows: ReadonlyArray<LineagePillRow<T>>,
  mode: LineagePillMode,
): {
  readonly roots: ReadonlyArray<LineagePillNode<T>>;
  readonly counts: LineageCounts;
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
  const counts = { running: 0, waiting: 0, attention: 0, failed: 0, done: 0 };
  const visit = (row: LineagePillRow<T>): LineagePillNode<T> | null => {
    if (visited.has(row.id)) return null;
    visited.add(row.id);

    const children: LineagePillNode<T>[] = [];
    for (const child of childrenByParent.get(row.id) ?? []) {
      const node = visit(child);
      if (node) children.push(node);
    }

    const state = lineageAgentState(row.status, row.request);
    const contextOnly =
      mode === "active" && (row.historyOnly || state === "done" || state === "other");
    if (contextOnly && children.length === 0) return null;
    if (!contextOnly && state !== "queued" && state !== "other") counts[state] += 1;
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

export function childAgentRequest(
  thread: OrchestrationV2ThreadShell | null | undefined,
): LineageHumanRequest | null {
  if (!thread) return null;
  const request = subagentRequest(thread);
  const pending = thread.pendingRuntimeRequest;
  if (request === "approval" && pending?.kind !== "dynamic_tool_call") {
    return "approval";
  }
  if (request === "user_input") {
    if (
      (pending?.kind === "user_input" && pending.userOnly === true) ||
      backgroundWorkNeedsUserAction(thread.pendingBackgroundTasks ?? [])
    )
      return "input";
    if (pending?.kind === "user_input" && pending.blocking !== false) return "parent";
  }
  return null;
}

// Settling a child changes its thread. The parent keeps the original task outcome.
export function isAgentHistoryOnly(shell: OrchestrationV2ThreadShell | null | undefined) {
  return (
    shell?.settledOverride === "settled" || shell?.archivedAt != null || shell?.deletedAt != null
  );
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
  childShell: (threadId: ThreadId) => OrchestrationV2ThreadShell | null;
  isHiddenRelation: (threadId: ThreadId) => boolean;
}): LineagePillRow<AgentPillRow>[] {
  const agentRows: LineagePillRow<AgentPillRow>[] = [];
  const childInputs = new Map(
    input.childInputs.map((child) => [
      scopedThreadKey({ environmentId: child.environmentId, threadId: child.id }),
      child.source,
    ]),
  );
  const childInput = (ref: ScopedThreadRef) => childInputs.get(scopedThreadKey(ref));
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
      input.childShell(row.threadId) ??
      childInput({ environmentId: input.environmentId, threadId: row.threadId });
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
      historyOnly: isAgentHistoryOnly(shell),
      status: childAgentStatus(row.edge.status, shell),
      request: childAgentRequest(shell),
    });
  }
  for (const row of latestRemoteRows.values()) {
    const shell = childInput(row.remote.remoteChild);
    agentRows.push({
      id: `agent:${row.remote.id}`,
      parentId: keyByAgentId.get(row.remote.parentNodeId) ?? null,
      row,
      historyOnly: isAgentHistoryOnly(shell),
      status: childAgentStatus(row.remote.status, shell),
      request: childAgentRequest(shell),
    });
  }
  for (const agent of input.eligible) {
    if (agent.childThreadId !== null || agent.remoteChild !== undefined) continue;
    agentRows.push({
      id: `agent:${agent.id}`,
      parentId: keyByAgentId.get(agent.parentNodeId) ?? null,
      row: { native: agent },
      historyOnly: false,
      status: agent.status,
      request: null,
    });
  }
  return agentRows;
}
