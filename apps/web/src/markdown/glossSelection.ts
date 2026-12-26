import {
  appendRun,
  validColor,
  marks,
  effects,
  type Change,
  type Channel,
  type Interval,
  type Line,
} from "./glossFeedback";
import { readerPositions } from "./glossMarkdownRanges";

import type { FeedbackCapabilities } from "./glossClient";
import { lineStart, readLine } from "./glossLines";

const protectedContent =
  "code,pre,button,svg,math,textarea,script,style,[aria-hidden=true],[data-codex-artifact-template],.sr-only,.katex,[data-thread-find-ignore]";
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export type Passage = { ranges: Interval[]; label: string };
export const wholeReply: Passage = { ranges: [], label: "" };

export function clickedMark(target: EventTarget | null) {
  if (!(target instanceof Element) || target.closest("a,button,code,pre,[contenteditable]")) return;
  const mark = target.closest("[data-gloss-label],strong,em,del");
  if (!mark) return;
  const range = mark.ownerDocument.createRange();
  range.selectNodeContents(mark);
  return range;
}

export function readDisplay(
  root: HTMLElement,
  source: string,
  selection?: Range,
  locate?: Interval,
  capabilities?: FeedbackCapabilities,
) {
  let anchor: Range | undefined;
  const nodes: Text[] = [];
  // A soft newline may be folded into a paragraph. Only a rendered break
  // or a new block starts a new editable line, regardless of inline marks.
  const breaks = new Set<Text>();
  let breakBefore = false;
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | (capabilities?.lineRoles.length ? NodeFilter.SHOW_ELEMENT : 0),
  );
  let current: Node | null;
  let unsupported = false;
  while ((current = walker.nextNode())) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      if (current.nodeName === "BR") breakBefore = true;
      continue;
    }
    if (current.parentElement?.closest(protectedContent)) {
      if (current.textContent?.trim() && selection?.intersectsNode(current)) unsupported = true;
      continue;
    }
    if (breakBefore && current.textContent?.trim()) {
      breaks.add(current as Text);
      breakBefore = false;
    }
    nodes.push(current as Text);
  }
  const positions = readerPositions(
    source,
    nodes.map((node) => node.data),
  );
  if (!positions)
    return {
      before: undefined,
      lines: [],
      lineOwners: new Map<number, number>(),
      passage: wholeReply,
      unmapped: true,
    };
  const lanes = new Map<Channel, Change[]>();
  const lines = new Map<number, Line>();
  const lineOwners = new Map<number, number>();
  let previousBlock: Element | null = null;
  let blockStart = 0;
  const original = root.ownerDocument.documentElement.hasAttribute("data-gloss-original");
  const rich = Boolean(capabilities?.formats.length);

  const ranges: Interval[] = [];
  const boundaries = new Set([source.length]);
  for (const { index } of graphemes.segment(source)) boundaries.add(index);
  let valid = true;
  const inside =
    selection && root.contains(selection.commonAncestorContainer) && !selection.collapsed;
  for (const [i, node] of nodes.entries()) {
    const parent = node.parentElement!;
    const data = original ? undefined : parent.closest<HTMLElement>("[data-gloss-label]")?.dataset;
    const offsets = positions[i]!;
    const start = offsets.find((r) => r)?.start;
    const end = offsets.findLast((r) => r)?.end;
    if (start === undefined || end === undefined) continue;
    if (locate && locate.start >= start && locate.start < end) {
      const offset = offsets.findIndex((r) => r?.start === locate.start);
      if (offset !== -1) {
        anchor = root.ownerDocument.createRange();
        anchor.setStart(node, offset);
        anchor.collapse(true);
      }
    }
    if (capabilities?.lineRoles.length) {
      const block = parent.closest("p,li,h2,h3");
      if (block && node.data.trim()) {
        const first = offsets.find((r, i) => r && /\S/.test(node.data[i]!));
        if (first) {
          if (block !== previousBlock || breaks.has(node)) {
            blockStart = lineStart(source, first.start);
            previousBlock = block;
          }
          if (!lines.has(blockStart)) {
            const line = readLine(parent, blockStart);
            if (line) lines.set(blockStart, line);
          }
          if (lines.has(blockStart)) {
            lineOwners.set(lineStart(source, first.start), blockStart);
            for (const newline of source.slice(first.start, end).matchAll(/\r\n|[\r\n]/g)) {
              const at = first.start + newline.index + newline[0].length;
              if (at < end) lineOwners.set(at, blockStart);
            }
          }
        }
      }
    }
    const add = (channel: Channel, value: Change["value"]) => {
      const lane = lanes.get(channel) ?? [];
      if (!boundaries.has(start) || !boundaries.has(end) || start < (lane.at(-1)?.end ?? 0))
        valid = false;
      else appendRun(lane, { start, end, channel, value });
      lanes.set(channel, lane);
    };
    const ink = data?.glossColor;
    const background = data?.glossBackground ?? (data?.glossHighlight ? ink : undefined);
    if (ink && (!data?.glossHighlight || data?.glossBackground)) {
      if (validColor(ink)) add("ink", ink);
      else valid = false;
    }
    if (background && (rich || !data?.glossBackground)) {
      const color = "highlight-" + background;
      if (validColor(color)) add("highlight", color);
      else valid = false;
    }
    if (rich || capabilities?.soft) {
      const on = {
        bold: data?.glossEmphasis ?? parent.closest("strong,b"),
        italic: data?.glossItalic ?? parent.closest("em,i"),
        strike: data?.glossStrike ?? parent.closest("del,s"),
        dim: data?.glossDim,
        soft: data?.glossSoft,
      };
      for (const effect of effects) {
        if (
          (effect === "soft" ? capabilities?.soft : capabilities?.formats.includes(effect)) &&
          on[effect] &&
          on[effect] !== "false"
        )
          add(effect, true);
      }
    }
    if (!inside || !selection.intersectsNode(node)) continue;
    const from = node === selection.startContainer ? selection.startOffset : 0;
    const to = node === selection.endContainer ? selection.endOffset : node.length;
    const selected = offsets.slice(from, to);
    const first = selected.find((r, i) => r && /\S/.test(node.data[from + i]!)),
      last = selected.findLast((r, i) => r && /\S/.test(node.data[from + i]!));
    if (!first || !last) continue;
    if (
      !boundaries.has(first.start) ||
      !boundaries.has(last.end) ||
      offsets[from - 1]?.end === first.end ||
      offsets[to]?.start === last.start
    )
      unsupported = true;
    for (const pos of selected) {
      if (!pos || pos.start < first.start || pos.end > last.end) continue;
      const previous = ranges.at(-1);
      if (previous && previous.end >= pos.end) continue;
      if (previous && /^\s*$/.test(source.slice(previous.end, pos.start))) previous.end = pos.end;
      else ranges.push({ ...pos });
    }
  }
  return {
    anchor,
    before: valid ? marks([...lanes.values()].flat().sort((a, b) => a.start - b.start)) : undefined,
    lines: [...lines.values()],
    lineOwners,
    passage:
      valid && !unsupported && ranges.length && selection
        ? { ranges, label: selection.toString().trim() }
        : wholeReply,
  };
}
