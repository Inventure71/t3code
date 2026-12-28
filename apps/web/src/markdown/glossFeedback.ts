import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { randomUUID } from "../lib/utils";
import { glossInks } from "../glossPreferences";

export type Interval = { start: number; end: number };
export type Color = (typeof glossInks)[number] | `highlight-${(typeof glossInks)[number]}`;
export const effects = ["bold", "italic", "strike", "dim", "soft"] as const;
export type Effect = (typeof effects)[number];
const channels = ["ink", "highlight", ...effects] as const;
export type Channel = (typeof channels)[number];
export type Paint = Interval &
  ({ color: Color } | { format: Exclude<Effect, "soft"> } | { soft: true });
export type Change = Interval & { channel: Channel; value: Color | boolean };
export const roles = [
  "plain",
  "heading2",
  "heading3",
  "bullet",
  "ordered",
  "checkbox",
  "checked",
  "term",
  "continuation",
] as const;
export type Line = { start: number; role: (typeof roles)[number]; depth: number };
export type Submission = { feedbackId: string; changes: Change[]; lines?: Line[] };
export type Feedback = {
  feedbackId: string;
  resultId?: string;
  text: string;
  offsets: "utf16";
  before?: Paint[];
  after?: Paint[];
  editedRanges?: Interval[];
  beforeLines?: Line[];
  afterLines?: Line[];
  editedLineStarts?: number[];
  comment?: string;
  commentRange?: Interval;
};

const colors = new Set<string>(glossInks.flatMap((c) => [c, "highlight-" + c]));
export function validColor(value: unknown): value is Color {
  return typeof value === "string" && colors.has(value);
}
function colorChannel(color: Color) {
  return color.startsWith("highlight-") ? "highlight" : "ink";
}
function unpack(mark: Paint): Change {
  const { start, end } = mark;
  if ("color" in mark) return { start, end, channel: colorChannel(mark.color), value: mark.color };
  return { start, end, channel: "format" in mark ? mark.format : "soft", value: true };
}
export function marks(runs: Change[]): Paint[] {
  const result: Paint[] = [];
  for (const { start, end, channel, value } of runs) {
    if (!value) continue;
    if (typeof value === "string") result.push({ start, end, color: value });
    else if (channel === "soft") result.push({ start, end, soft: true });
    else if (channel !== "ink" && channel !== "highlight")
      result.push({ start, end, format: channel });
  }
  return result;
}
export function appendRun(runs: Change[], next: Change) {
  const prev = runs.at(-1);
  if (prev && prev.end === next.start && prev.channel === next.channel && prev.value === next.value)
    prev.end = next.end;
  else runs.push({ ...next });
}

// Each effect has its own non-overlapping timeline. False removes only this
// effect, even when the source Markdown or a future Gloss style supplies it.
function combine(left: Change[], right: Change[], diff: boolean) {
  const result: Change[] = [];
  for (const channel of channels) {
    const a = left.filter((x) => x.channel === channel),
      b = right.filter((x) => x.channel === channel);
    const edges = [...new Set([...a, ...b].flatMap((x) => [x.start, x.end]))].sort((x, y) => x - y);
    let i = 0,
      j = 0;
    for (let k = 1; k < edges.length; k++) {
      const start = edges[k - 1]!,
        end = edges[k]!;
      while (a[i] && a[i]!.end <= start) i++;
      while (b[j] && b[j]!.end <= start) j++;
      const old = a[i] && a[i]!.start <= start ? a[i]!.value : undefined;
      const next = b[j] && b[j]!.start <= start ? b[j]!.value : undefined;
      const value = diff ? (old === next ? undefined : (next ?? false)) : (next ?? old);
      if (value !== undefined) appendRun(result, { start, end, channel, value });
    }
  }
  return result.sort((a, b) => a.start - b.start);
}
export function overlay(previous: Change[], changes: Change[]) {
  return combine(previous, changes, false);
}
export function repaint(
  before: Paint[],
  ranges: Interval[],
  channel: Channel,
  value: Change["value"],
  legacy = false,
) {
  const edits = ranges.map(({ start, end }) => ({ start, end, channel, value }));
  if (legacy)
    for (const { start, end } of ranges)
      edits.push({ start, end, channel: channel === "ink" ? "highlight" : "ink", value: false });
  return marks(overlay(before.map(unpack), edits));
}
export function difference(before: Paint[], after: Paint[]) {
  return combine(before.map(unpack), after.map(unpack), true);
}
export function isApplied(
  after: Paint[],
  ranges: Interval[],
  channel: Channel,
  value: Change["value"],
) {
  const runs = after.map(unpack).filter((x) => x.channel === channel && x.value === value);
  return (
    ranges.length > 0 && ranges.every((r) => runs.some((a) => a.start <= r.start && a.end >= r.end))
  );
}
export function mergeLines(base: Line[], edits: Line[]) {
  const byStart = new Map([...base, ...edits].map((l) => [l.start, l]));
  return [...byStart.values()].sort((a, b) => a.start - b.start);
}
export function changedLines(before: Line[], after: Line[]) {
  const old = new Map(before.map((l) => [l.start, l]));
  return after.filter(
    (l) => old.get(l.start)?.role !== l.role || old.get(l.start)?.depth !== l.depth,
  );
}
export function feedbackBody(
  text: string,
  resultId: string | undefined,
  before: Paint[] | undefined,
  after: Paint[],
  comment: string,
  selection: Interval[],
  beforeLines: Line[] = [],
  afterLines: Line[] = [],
) {
  const changes = before ? difference(before, after) : [];
  const lines = changedLines(beforeLines, afterLines);
  const editedRanges: Interval[] = [];
  for (const { start, end } of changes) {
    const last = editedRanges.at(-1);
    if (last && last.end >= start) last.end = Math.max(last.end, end);
    else editedRanges.push({ start, end });
  }
  const first = selection[0],
    last = selection.at(-1);
  const body: Feedback = {
    feedbackId: randomUUID(),
    text,
    offsets: "utf16",
    ...(resultId ? { resultId } : {}),
    ...(before ? { before } : {}),
    ...(changes.length ? { after, editedRanges } : {}),
    ...(lines.length
      ? { beforeLines, afterLines, editedLineStarts: lines.map((l) => l.start) }
      : {}),
    ...(comment.trim()
      ? {
          comment,
          ...(first && last ? { commentRange: { start: first.start, end: last.end } } : {}),
        }
      : {}),
  };
  return { body, changes, lines };
}
// The editor commits synchronously so it can surface local storage failures.
export function revisionOf(text: string) {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export async function savedRevision(key: string, text: string) {
  try {
    if (!localStorage.getItem(key)) return undefined;
  } catch {
    return undefined;
  }
  if (!crypto.subtle) return revisionOf(text);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return bytesToHex(new Uint8Array(digest));
}

export const storageKey = (id: string) => "t3code:gloss-feedback:1:" + id;
// One revision per message. Store only receipts and sparse deltas, never prose or notes.
export function readCorrections(key: string, revision: string, length: number): Submission[] {
  try {
    const record = JSON.parse(localStorage.getItem(key) ?? "null") as {
      revision: string;
      history: Submission[];
    } | null;
    if (record?.revision !== revision || !Array.isArray(record.history)) return [];
    for (const entry of record.history) {
      if (typeof entry.feedbackId !== "string" || !Array.isArray(entry.changes)) return [];
      const converted: Change[] = [];
      const ends = new Map<Channel, number>();
      for (const edit of entry.changes) {
        const { start, end } = edit;
        if (
          !Number.isInteger(start) ||
          !Number.isInteger(end) ||
          start < 0 ||
          end <= start ||
          end > length
        )
          return [];
        // Pre-formatting receipts used a single mutually exclusive colour slot.
        if ("color" in edit) {
          const c = edit.color;
          if (c !== null && !validColor(c)) return [];
          for (const channel of ["ink", "highlight"] as const)
            converted.push({
              start,
              end,
              channel,
              value: c && colorChannel(c) === channel ? c : false,
            });
          continue;
        }
        const { channel, value } = edit;
        if (!channels.includes(channel) || start < (ends.get(channel) ?? 0)) return [];
        if (channel === "ink" || channel === "highlight") {
          if (value !== false && (!validColor(value) || colorChannel(value) !== channel)) return [];
        } else if (typeof value !== "boolean") return [];
        ends.set(channel, end);
        converted.push({ start, end, channel, value });
      }
      entry.changes = converted;
      if (
        entry.lines &&
        (!Array.isArray(entry.lines) ||
          entry.lines.some(
            (l) =>
              !Number.isInteger(l.start) ||
              l.start < 0 ||
              l.start >= length ||
              !roles.includes(l.role) ||
              ![0, 1, 2].includes(l.depth),
          ))
      )
        return [];
    }
    return record.history;
  } catch {
    return [];
  }
}
