import { projectKey, threadKey } from "@t3tools/client-runtime/state/entities";
import {
  resolveThreadConnectionStatus,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  isLiveSubagentShell,
  isOrchestrationV2WorkActive,
  type OrchestrationV2Subagent,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import { type EnvironmentId, type NodeId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { childAgentRequest, isAgentHistoryOnly } from "./chat/threadLineagePills.logic";

type Edge = "delegation" | "launch";
type State =
  | "running"
  | "queued"
  | "waiting"
  | "blocked"
  | "parent"
  | "approval"
  | "input"
  | "idle"
  | "failed"
  | "offline";
export type AgentRow = {
  key: string;
  ref: ScopedThreadRef;
  shell: EnvironmentThreadShell;
  native: OrchestrationV2Subagent | null;
  parent: string | null;
  edge: Edge;
  state: State;
  live: boolean;
};

function agentState(thread: EnvironmentThreadShell): State {
  if (resolveThreadConnectionStatus(thread)) return "offline";
  const request = thread.source.pendingRuntimeRequest;
  if (thread.delegatedFrom || thread.lineage.relationshipToParent === "subagent") {
    const child = childAgentRequest(thread.source);
    if (child) return child;
  } else {
    if (thread.hasPendingApprovals) return "approval";
    if (thread.hasPendingUserInput && request?.blocking !== false) return "input";
  }
  if (thread.blockedOnThreadWait) return "blocked";
  const status = thread.source.activityRunStatus ?? thread.source.status;
  if (status === "waiting") return "waiting";
  if (status === "queued" || status === "starting" || status === "preparing") return "queued";
  if (status === "running") return "running";
  if (thread.remoteWorking || thread.pendingBackgroundTasks.length || thread.runningSubagentCount)
    return "waiting";
  return status === "failed" ? "failed" : "idle";
}

export function launchSender(
  ref: ScopedThreadRef,
  item: OrchestrationV2TurnItem | null,
): ScopedThreadRef | null {
  // A launch shares one command id between the new thread and its initial message.
  if (
    item?.type !== "user_message" ||
    item.threadId !== ref.threadId ||
    String(item.messageId) !== ref.threadId
  )
    return null;
  return (
    item.linkedSender ??
    (item.senderThreadId
      ? { environmentId: ref.environmentId, threadId: item.senderThreadId }
      : null)
  );
}

export function collectAgents(
  threads: readonly EnvironmentThreadShell[],
  readSender: (ref: ScopedThreadRef) => ScopedThreadRef | null,
  readAgents: (ref: ScopedThreadRef) => readonly OrchestrationV2Subagent[],
) {
  const index = new Map<string, EnvironmentThreadShell>();
  for (const t of threads) {
    if (t.archivedAt === null)
      index.set(threadKey({ environmentId: t.environmentId, threadId: t.id }), t);
  }
  const rows = new Map<string, AgentRow>();
  const visiting = new Set<string>();
  function visit(key: string): string | null {
    if (visiting.has(key)) return null;
    if (rows.has(key)) return key;
    const shell = index.get(key);
    if (!shell) return null;
    visiting.add(key);
    const ref = { environmentId: shell.environmentId, threadId: shell.id };
    const { parentThreadId, relationshipToParent } = shell.lineage;
    const delegated =
      shell.delegatedFrom ??
      (relationshipToParent === "subagent" && parentThreadId
        ? { environmentId: ref.environmentId, threadId: parentThreadId }
        : null);
    const launched =
      !delegated &&
      !parentThreadId &&
      shell.source.createdBy === "agent" &&
      shell.source.creationSource === "mcp" &&
      !resolveThreadConnectionStatus(shell)
        ? readSender(ref)
        : null;
    const origin = delegated ?? launched;
    const parent = origin ? visit(threadKey(origin)) : null;
    visiting.delete(key);
    const state = agentState(shell);
    const live =
      !isAgentHistoryOnly(shell.source) &&
      state !== "idle" &&
      state !== "failed" &&
      state !== "offline";
    rows.set(key, {
      key,
      ref,
      shell,
      native: null,
      parent,
      edge: launched ? "launch" : "delegation",
      state,
      live,
    });
    if (live) {
      const agents = readAgents(ref);
      const nativeKey = (id: string) => key + "\u0000" + id;
      const native = agents.filter(
        (a) =>
          a.origin === "provider_native" &&
          !a.remoteChild &&
          !a.childThreadId &&
          isOrchestrationV2WorkActive(a.status),
      );
      const parents = new Map<NodeId, NodeId | null>(native.map((a) => [a.id, a.parentNodeId]));
      // A circular provider link would disconnect the whole chain from the host.
      const checked = new Map<NodeId, NodeId>();
      for (const agent of native) {
        let at = agent.id;
        while (!checked.has(at)) {
          checked.set(at, agent.id);
          const parent = parents.get(at);
          if (!parent || !parents.has(parent)) break;
          if (checked.get(parent) === agent.id) {
            parents.set(at, null);
            break;
          }
          at = parent;
        }
      }
      for (const a of native) {
        const nodeKey = nativeKey(a.id);
        const parentId = parents.get(a.id);
        rows.set(nodeKey, {
          key: nodeKey,
          ref,
          shell,
          native: a,
          parent: parentId && parents.has(parentId) ? nativeKey(parentId) : key,
          edge: "delegation",
          state: a.status === "running" ? "running" : a.status === "pending" ? "queued" : "waiting",
          live: true,
        });
      }
    }
    return key;
  }
  for (const [key, t] of index) {
    if (isLiveSubagentShell(t.source) || t.remoteWorking || t.runningSubagentCount) visit(key);
  }
  return rows;
}

export type AgentFilters = {
  device: EnvironmentId | null;
  project: string | null;
  status: "all" | "running" | "waiting";
};
export type AgentPoint = {
  row: AgentRow;
  depth: number;
  line: number;
  parent: AgentPoint | null;
  matched: boolean;
};
export type AgentGroup = {
  project: string;
  points: AgentPoint[];
  running: number;
  waiting: number;
  lines: number;
  columns: number;
};

export function layoutAgents(
  rows: ReadonlyMap<string, AgentRow>,
  filters: AgentFilters,
  narrow: boolean,
) {
  const matches = new Set<string>();
  const included = new Set<string>();
  for (const row of rows.values()) {
    if (
      !row.live ||
      (filters.device && filters.device !== row.ref.environmentId) ||
      (filters.project && filters.project !== projectKey(row.shell)) ||
      (filters.status !== "all" &&
        (filters.status === "running") !== (row.state === "running" || row.state === "queued"))
    )
      continue;
    matches.add(row.key);
    let at: AgentRow | undefined = row;
    while (at && !included.has(at.key)) {
      included.add(at.key);
      at = at.parent ? rows.get(at.parent) : undefined;
    }
  }
  const children = new Map<string, AgentRow[]>();
  const roots: AgentRow[] = [];
  for (const row of rows.values()) {
    if (!included.has(row.key)) continue;
    if (!row.parent || !included.has(row.parent)) roots.push(row);
    else {
      const list = children.get(row.parent) ?? [];
      list.push(row);
      children.set(row.parent, list);
    }
  }
  const groups = new Map<string, AgentGroup>();
  function position(group: AgentGroup, row: AgentRow, parent: AgentPoint | null): AgentPoint {
    const depth = parent ? parent.depth + 1 : 0;
    const point = { row, depth, line: group.lines, parent, matched: matches.has(row.key) };
    group.points.push(point);
    group.columns = Math.max(group.columns, depth + 1);
    if (point.matched) {
      if (row.state === "running" || row.state === "queued") group.running++;
      else group.waiting++;
    }
    const next = children.get(row.key);
    if (narrow || !next) group.lines++;
    if (next) {
      const points = next.map((child) => position(group, child, point));
      if (!narrow) point.line = (points[0]!.line + points[points.length - 1]!.line) / 2;
    }
    return point;
  }
  for (const root of roots) {
    const project = projectKey(root.shell);
    const group = groups.get(project) ?? {
      project,
      points: [],
      running: 0,
      waiting: 0,
      lines: 0,
      columns: 0,
    };
    position(group, root, null);
    groups.set(project, group);
  }
  return [...groups.values()];
}

export function highlightedAgents(points: readonly AgentPoint[], key: string | null) {
  const origin = points.find((p) => p.row.key === key);
  const related = new Set<string>();
  if (origin) {
    related.add(origin.row.key);
    for (const point of points)
      if (point.parent && related.has(point.parent.row.key)) related.add(point.row.key);
    for (let p = origin.parent; p; p = p.parent) related.add(p.row.key);
  }
  return related;
}

export function filterConnections(
  original: Map<string, AgentRow>,
  prefs: {
    mode: "all" | "relevant" | "delegations";
    days: number;
    hidden: readonly string[];
    kept?: readonly string[];
  },
  now: number,
  day: number,
  lastMessage: (a: string, b: string) => number | undefined,
) {
  const rows = new Map(original);
  const hiddenIds = new Set(prefs.hidden);
  const visible = new Set<string>();
  for (const row of original.values()) {
    if (!row.live) continue;
    let node: AgentRow | undefined = row;
    while (node && !visible.has(node.key)) {
      visible.add(node.key);
      node = node.parent ? original.get(node.parent) : undefined;
    }
  }
  const links = [];
  for (const key of visible) {
    const child = original.get(key)!;
    if (!child.parent || child.native) continue;
    const parent = original.get(child.parent);
    if (!parent) continue;
    const id = JSON.stringify([child.parent, child.key]);
    const contact = lastMessage(child.parent, child.key);
    const age = Math.floor((now - (contact ?? Date.parse(child.shell.createdAt))) / day);
    const stale =
      !prefs.kept?.includes(id) && child.edge === "launch" && !parent.live && age >= prefs.days;
    const hidden = hiddenIds.has(id);
    links.push({ id, parent, child, age, contact, hidden, stale });
    if (
      prefs.mode !== "all" &&
      (hidden || (prefs.mode === "delegations" ? child.edge === "launch" : stale))
    )
      rows.set(key, { ...child, parent: null });
  }
  return { rows, links };
}
