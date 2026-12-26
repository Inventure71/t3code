import type { ElementContent, Root, Text } from "hast";
import { labels } from "./glossLabels";
import { mSource as m } from "gt-react";
import { useEffect, useState } from "react";

import {
  isGlossEnabled,
  readFormatterAppearance,
  readGlossReading,
} from "../customAppearancePreferences";
import { desktopCapabilities } from "../customDesktopFrontend";
import {
  resolveGlossStyle,
  serializedGlossStyle,
  useMessageGloss,
  type GlossRequestStyle,
  type GlossStyle,
} from "../glossPreferences";
import {
  glossModelRevision,
  useGlossModelRevision,
  getGlossStatus,
  glossUnavailable,
  requestGlossSpans,
  type GlossSpan,
  type GlossResult,
} from "./glossClient";
import { createGlossQueue, type GlossPriority } from "./glossQueue";
import type { Change, Line } from "./glossFeedback";
import { lineStart, presentLines } from "./glossLines";
import { readerPositions, glossMarkdownRanges, isGlossProseElement } from "./glossMarkdownRanges";

const MAX_TEXT_BYTES = 64 * 1024;
const schedule = createGlossQueue({
  format: (text, style) => requestGlossSpans(text, JSON.parse(style) as GlossRequestStyle),
  currentStyle: () => (isGlossEnabled() ? serializedGlossStyle() : null),
  status: getGlossStatus,
  revision: glossModelRevision,
});

export function analyzable(text: string) {
  return (
    text.length <= MAX_TEXT_BYTES &&
    Boolean(text.trim()) &&
    (text.length <= MAX_TEXT_BYTES / 3 || new TextEncoder().encode(text).length <= MAX_TEXT_BYTES)
  );
}

export function prefetchCompletedGlossReply(
  text: string,
  priority: Exclude<GlossPriority, "visible"> = "arrival",
) {
  if (readFormatterAppearance() !== "off" && readGlossReading().density > 0 && analyzable(text)) {
    return schedule(text, serializedGlossStyle(), priority);
  }
}

const outcomes = ["bad", "unsure", "good"];
const entities = ["amount", "person", "date", "place", "org_product", "term", "symbol"];
const grammar = ["subject", "verb", "object", "complement"];
const outcomePriority = [...outcomes, ...entities, ...grammar];
const entityPriority = [...entities, ...outcomes, ...grammar];

function limitedSpans(spans: readonly GlossSpan[], density: number) {
  if (density >= 100) return spans;
  if (!density) return [];
  const importance = (span: GlossSpan) =>
    outcomes.includes(span.label) || span.label === "key"
      ? 0
      : entities.includes(span.label)
        ? 1
        : 2;
  return spans
    .toSorted((a, b) => importance(a) - importance(b))
    .slice(0, Math.ceil((spans.length * density) / 100))
    .sort((a, b) => a.start - b.start);
}

const manualLabel = "reader-color";
type DisplaySpan = GlossSpan & { edit?: Change };

function styleLeaf(
  node: Text,
  spans: readonly DisplaySpan[],
  highlights: boolean,
  priority: readonly string[],
  keepsOwnWeight: boolean,
  reader: boolean,
  deleted: boolean,
): ElementContent[] {
  if (spans.length === 0 && !deleted) return [node];
  const boundaries = [
    ...new Set([0, node.value.length, ...spans.flatMap((span) => [span.start, span.end])]),
  ].sort((a, b) => a - b);
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  let next = 0;
  let covering: DisplaySpan[] = [];
  return boundaries.slice(0, -1).map((from, index) => {
    const to = boundaries[index + 1]!;
    const child: Text = { type: "text", value: node.value.slice(from, to) };
    covering = covering.filter((span) => span.end > from);
    while (next < ordered.length && ordered[next]!.start <= from) covering.push(ordered[next++]!);
    const formats = covering.map((span) => span.format);
    const emphasis = !keepsOwnWeight && formats.includes("bold");
    const italic = formats.includes("italic") || formats.includes("dimItalic");
    const strike = formats.includes("strike") || formats.includes("dimStrike");
    const dim = formats.some((format) => format?.startsWith("dim"));
    const rank = (label: string) => {
      const index = priority.indexOf(label);
      return index < 0 ? priority.length : index;
    };
    const tint = covering
      .filter((s) => s.color && s.color !== "off")
      .sort((a, b) => rank(a.label) - rank(b.label))[0];
    const isHighlight = highlights || tint?.color?.startsWith("highlight-");
    let ink = isHighlight ? undefined : tint?.color;
    let background = isHighlight ? tint?.color?.replace(/^highlight-/, "") : undefined;
    let boldOn: boolean | undefined = emphasis || undefined;
    let italicOn: boolean | undefined = italic || undefined;
    let strikeOn: boolean | undefined = strike || deleted || undefined;
    let dimOn = dim,
      softOn = Boolean(tint?.soft);
    for (const { edit } of covering) {
      if (!edit) continue;
      const { channel, value } = edit;
      switch (channel) {
        case "ink":
          ink = typeof value === "string" ? value : undefined;
          break;
        case "highlight":
          background = typeof value === "string" ? value.slice("highlight-".length) : undefined;
          break;
        case "bold":
          boldOn = Boolean(value);
          break;
        case "italic":
          italicOn = Boolean(value);
          break;
        case "strike":
          strikeOn = Boolean(value);
          break;
        case "dim":
          dimOn = Boolean(value);
          break;
        case "soft":
          softOn = Boolean(value);
          break;
      }
    }
    const color = ink ?? background;
    const category = tint?.label ?? covering[0]?.label ?? "";
    const title = Object.hasOwn(labels, category)
      ? m(labels[category as keyof typeof labels])
      : "Gloss";
    return boldOn !== undefined ||
      color ||
      italicOn !== undefined ||
      strikeOn !== undefined ||
      dimOn ||
      softOn
      ? {
          type: "element",
          tagName: "span",
          properties: {
            dataGlossLabel: category,
            title: reader ? undefined : title,
            dataGlossColor: color,
            ...(background ? { dataGlossHighlight: "true" } : {}),
            ...(ink && background ? { dataGlossBackground: background } : {}),
            ...(boldOn !== undefined ? { dataGlossEmphasis: String(boldOn) } : {}),
            ...(italicOn !== undefined ? { dataGlossItalic: String(italicOn) } : {}),
            ...(strikeOn !== undefined ? { dataGlossStrike: String(strikeOn) } : {}),
            ...(dimOn ? { dataGlossDim: "true" } : {}),
            ...(softOn ? { dataGlossSoft: "true" } : {}),
          },
          children: [child],
        }
      : child;
  });
}

function decorate(
  tree: Root,
  leaves: ReadonlyMap<Text, readonly DisplaySpan[]>,
  highlights: boolean,
  outcomeFirst: boolean,
  allowText?: (text: string) => boolean,
  manual?: ReadonlyMap<Text, DisplaySpan[]>,
  reader = false,
): Root {
  if (leaves.size === 0 && !manual?.size) return tree;
  const priority = outcomeFirst ? outcomePriority : entityPriority;
  function style<T extends Root["children"][number]>(
    node: T,
    keepsOwnWeight: boolean,
    deleted = false,
  ): (T | ElementContent)[] {
    if (node.type === "text") {
      const edits = manual?.get(node);
      const spans = edits ? [...(leaves.get(node) ?? []), ...edits] : leaves.get(node);
      return (deleted || spans) && (!allowText || allowText(node.value))
        ? styleLeaf(node, spans ?? [], highlights, priority, keepsOwnWeight, reader, deleted)
        : [node];
    }
    if (
      node.type !== "element" ||
      (!isGlossProseElement(node) && !(manual && (node.tagName === "a" || node.tagName === "span")))
    )
      return [node];
    const authoredWeight = keepsOwnWeight || /^(?:strong|b|th|h[1-6])$/.test(node.tagName);
    return [
      {
        ...node,
        children: node.children.flatMap((child) =>
          style(child, authoredWeight, deleted || Boolean(manual && node.tagName === "del")),
        ),
      },
    ];
  }
  return { ...tree, children: tree.children.flatMap((node) => style(node, false)) };
}

export async function previewGlossStyle(sample: string, style: GlossStyle) {
  try {
    const resolved = resolveGlossStyle(style);
    const spans = await requestGlossSpans(sample, resolved);
    if (!spans || spans === glossUnavailable) return null;
    const node: Text = { type: "text", value: sample };
    const tree: Root = { type: "root", children: [node] };
    return (highlights: boolean, density: number) =>
      decorate(
        tree,
        new Map([[node, limitedSpans(spans.spans, density)]]),
        highlights,
        resolved.settings.outcomeFirst !== false,
      );
  } catch {
    return null;
  }
}

export type Presentation = {
  result: GlossResult;
  reader?: boolean;
  highlights: boolean;
  outcomeFirst: boolean;
  corrections: Change[];
  lines?: Line[];
};

export function useGlossPresentation(text: string, enabled: boolean, prompt: boolean) {
  const { appearance, density, styleKey } = useMessageGloss(
    enabled && desktopCapabilities.gloss,
    prompt,
  );
  const revision = useGlossModelRevision(Boolean(styleKey));
  const [presented, setPresented] = useState<{
    revision: number;
    styleKey: string;
    result: GlossResult;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Receives settled results from the local Gloss service.
  useEffect(() => {
    if (!styleKey || !analyzable(text)) return;
    let current = true;
    const job = schedule(text, styleKey, "visible");
    void job.result.then((result) => {
      if (current && result) setPresented({ revision, styleKey, result });
    });
    return () => {
      current = false;
      job.cancel();
    };
  }, [styleKey, text, revision]);
  if (!styleKey || !analyzable(text)) return null;
  const result =
    presented?.revision === revision &&
    presented.styleKey === styleKey &&
    presented.result.text === text
      ? presented.result
      : undefined;
  const { settings } = JSON.parse(styleKey) as GlossRequestStyle;
  return {
    result: {
      text,
      resultId: result?.resultId,
      spans: result ? limitedSpans(result.spans, density) : [],
    },
    highlights: appearance === "highlights",
    outcomeFirst: settings.outcomeFirst !== false,
    corrections: [],
  } satisfies Presentation;
}

function readerPaint(text: string, tree: Root, changes: Change[], offset: number, lines: Line[]) {
  const nodes: Text[] = [];
  function walk(node: Root | Root["children"][number]) {
    if (node.type === "text") nodes.push(node);
    else if (
      node.type === "root" ||
      (node.type === "element" &&
        (isGlossProseElement(node) || node.tagName === "a" || node.tagName === "span"))
    )
      node.children.forEach(walk);
  }
  walk(tree);
  const positions = readerPositions(
    text,
    nodes.map((n) => n.value),
  );
  if (!positions) return;
  const edits = new Map<Text, DisplaySpan[]>();
  const starts = new Map<Text, number>();
  let next = 0;
  nodes.forEach((node, i) => {
    const spans: DisplaySpan[] = [];
    const offsets = positions[i]!;
    const first = offsets.find((r, index) => r && /\S/.test(node.value[index]!));
    if (first && lines.length) starts.set(node, offset + lineStart(text, first.start));
    const last = offsets.findLast((r) => r);
    if (!last) return;
    const start = offsets.find((r) => r)!.start + offset;
    while (changes[next] && changes[next]!.end <= start) next++;
    // Advance independently per effect so long selections with many corrections
    // are scanned once per channel instead of once for each small edit.
    const cursor = new Map<Change["channel"], number>();
    for (let j = next; j < changes.length; j++) {
      const change = changes[j]!;
      if (change.start >= last.end + offset) break;
      if (change.end <= start) continue;
      let from = -1,
        to = 0;
      let index = cursor.get(change.channel) ?? 0;
      for (; index < offsets.length; index++) {
        const pos = offsets[index];
        if (!pos || pos.start + offset < change.start) continue;
        if (pos.end + offset > change.end) break;
        if (from < 0) from = index;
        to = index + 1;
      }
      cursor.set(change.channel, index);
      if (from >= 0) spans.push({ start: from, end: to, label: manualLabel, edit: change });
    }
    if (spans.length) edits.set(node, spans);
  });
  return { edits, tree: lines.length ? presentLines(tree, lines, starts) : tree };
}

// Keep the streaming DOM intact. Only the format request and edit coordinates
// span the full reply, including when a finished message still has many blocks.
export function presentMarkdown(
  text: string,
  offset: number,
  tree: Root,
  view: Presentation | null,
  allowText: (text: string) => boolean,
) {
  if (!view || view.result.text.slice(offset, offset + text.length) !== text) return tree;
  const spans =
    view.result.text === text
      ? view.result.spans
      : view.result.spans
          .filter((s) => s.end > offset && s.start < offset + text.length)
          .map((s) => ({
            ...s,
            start: Math.max(0, s.start - offset),
            end: Math.min(text.length, s.end - offset),
          }));
  const lines =
    view.lines?.filter((line) => line.start >= offset && line.start < offset + text.length) ?? [];
  const manual =
    lines.length || view.corrections.some((c) => c.start < offset + text.length && c.end > offset)
      ? readerPaint(text, tree, view.corrections, offset, lines)
      : undefined;
  return decorate(
    manual?.tree ?? tree,
    glossMarkdownRanges(text, tree, spans),
    view.highlights,
    view.outcomeFirst,
    allowText,
    manual?.edits,
    view.reader,
  );
}
