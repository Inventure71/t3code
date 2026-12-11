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
  "waiting",
]);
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
      else if (runningStatuses.has(status)) counts.running += 1;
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
