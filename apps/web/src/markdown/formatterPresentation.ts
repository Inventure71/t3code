import type { ElementContent, Root, Text } from "hast";
import { labels } from "./glossLabels";
import { m } from "../i18n/messages";
import { useEffect, useState } from "react";

import {
  readFormatterAppearance,
  useMessageReading,
  readGlossReading,
} from "../customAppearancePreferences";
import { isCustomMacFrontend } from "../customMacFrontend";
import {
  resolveGlossStyle,
  serializedGlossStyle,
  useMessageGlossStyle,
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
} from "./glossClient";
import { createGlossQueue, type GlossPriority } from "./glossQueue";
import { glossMarkdownRanges, isGlossProseElement } from "./glossMarkdownRanges";

const MAX_TEXT_BYTES = 64 * 1024;
const schedule = createGlossQueue({
  format: (text, style) => requestGlossSpans(text, JSON.parse(style) as GlossRequestStyle),
  currentStyle: () =>
    readFormatterAppearance() === "off" && ["off", "inherit"].includes(readGlossReading().prompts)
      ? null
      : serializedGlossStyle(),
  status: getGlossStatus,
  revision: glossModelRevision,
});

function analyzable(text: string) {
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

function styleLeaf(
  node: Text,
  spans: readonly GlossSpan[],
  highlights: boolean,
  priority: readonly string[],
  keepsOwnWeight: boolean,
): ElementContent[] {
  if (spans.length === 0) return [node];
  const boundaries = [
    ...new Set([0, node.value.length, ...spans.flatMap((span) => [span.start, span.end])]),
  ].sort((a, b) => a - b);
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  let next = 0;
  let covering: GlossSpan[] = [];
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
      .filter((span) => span.color !== undefined && span.color !== "off")
      .sort((a, b) => rank(a.label) - rank(b.label))[0];
    const isHighlight = tint?.color?.startsWith("highlight-") ?? false;
    const color = isHighlight ? tint?.color?.slice("highlight-".length) : tint?.color;
    const category = tint?.label ?? covering[0]?.label ?? "";
    const title = Object.hasOwn(labels, category)
      ? m(labels[category as keyof typeof labels])
      : "Gloss";
    return emphasis || color || italic || strike || dim
      ? {
          type: "element",
          tagName: "span",
          properties: {
            dataGlossLabel: category,
            title,
            dataGlossColor: color,
            ...(color && (highlights || isHighlight) ? { dataGlossHighlight: "true" } : {}),
            ...(emphasis ? { dataGlossEmphasis: "true" } : {}),
            ...(italic ? { dataGlossItalic: "true" } : {}),
            ...(strike ? { dataGlossStrike: "true" } : {}),
            ...(dim || tint?.soft ? { dataGlossSoft: "true" } : {}),
          },
          children: [child],
        }
      : child;
  });
}

function decorate(
  tree: Root,
  leaves: ReadonlyMap<Text, readonly GlossSpan[]>,
  highlights: boolean,
  outcomeFirst: boolean,
  allowText?: (text: string) => boolean,
): Root {
  if (leaves.size === 0) return tree;
  const priority = outcomeFirst ? outcomePriority : entityPriority;
  function style<T extends Root["children"][number]>(
    node: T,
    keepsOwnWeight: boolean,
  ): (T | ElementContent)[] {
    if (node.type === "text") {
      const spans = leaves.get(node);
      return spans && (!allowText || allowText(node.value))
        ? styleLeaf(node, spans, highlights, priority, keepsOwnWeight)
        : [node];
    }
    if (node.type !== "element" || !isGlossProseElement(node)) return [node];
    const authoredWeight = keepsOwnWeight || /^(?:strong|b|th|h[1-6])$/.test(node.tagName);
    return [{ ...node, children: node.children.flatMap((child) => style(child, authoredWeight)) }];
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
        new Map([[node, limitedSpans(spans, density)]]),
        highlights,
        resolved.settings.outcomeFirst !== false,
      );
  } catch {
    return null;
  }
}

export function useFormatterPresentation(
  text: string,
  tree: Root,
  enabled: boolean,
  allowText?: (text: string) => boolean,
  prompt = false,
): Root {
  const { appearance, density } = useMessageReading(enabled && isCustomMacFrontend, prompt);
  const styleKey = useMessageGlossStyle(appearance !== "off" && density > 0);
  const revision = useGlossModelRevision(Boolean(styleKey));
  const [presented, setPresented] = useState<{
    revision: number;
    source: Root;
    text: string;
    leaves: ReadonlyMap<Text, readonly GlossSpan[]>;
    styleKey: string;
    density: number;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Receives settled results from the local Gloss service.
  useEffect(() => {
    if (!styleKey || !analyzable(text)) return;
    let current = true;
    const job = schedule(text, styleKey, "visible");
    void job.result.then((spans) => {
      if (current && spans?.length) {
        const leaves = glossMarkdownRanges(text, tree, limitedSpans(spans, density));
        setPresented({ source: tree, text, leaves, styleKey, revision, density });
      }
    });
    return () => {
      current = false;
      job.cancel();
    };
  }, [styleKey, text, tree, revision, density]);
  if (
    appearance === "off" ||
    presented?.source !== tree ||
    presented.revision !== revision ||
    presented.density !== density ||
    presented.text !== text ||
    presented.styleKey !== styleKey
  )
    return tree;
  const { settings } = JSON.parse(styleKey) as GlossRequestStyle;
  return decorate(
    tree,
    presented.leaves,
    appearance === "highlights",
    settings.outcomeFirst !== false,
    allowText,
  );
}
