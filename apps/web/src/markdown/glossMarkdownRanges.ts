import type { Element, Root, Text } from "hast";
import { decodeHTMLStrict } from "entities";
import { parseMarkdownWithMath } from "@t3tools/shared/markdownMath";

import type { GlossSpan } from "./glossClient";

const proseTags = new Set([
  "p",
  "div",
  "ul",
  "ol",
  "li",
  "blockquote",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "strong",
  "em",
  "del",
  "b",
  "i",
]);
const markdownProseContainers = new Set([
  "root",
  "paragraph",
  "list",
  "listItem",
  "blockquote",
  "heading",
  "table",
  "tableRow",
  "tableCell",
  "strong",
  "emphasis",
  "delete",
]);

export function isGlossProseElement(node: Element): boolean {
  return proseTags.has(node.tagName) && node.properties.dataCodexArtifactTemplate === undefined;
}
const authoredToken =
  /\\[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]|&(?:#(?:x[\da-f]+|\d+)|[a-z][a-z\d]*);|\S/giu;

const quotedToken = new RegExp(
  /\r?\n(?:[ \t]*>[ \t]?)+/.source + "|" + authoredToken.source,
  authoredToken.flags,
);

type MarkdownRoot = ReturnType<typeof parseMarkdownWithMath>;
type Range = { start: number; end: number };

function authoredProse(markdown: string, reader = false) {
  let exact = true;
  let text = "";
  const positions: Range[] = [];
  const bom = Number(markdown.startsWith("\uFEFF"));

  function read(node: MarkdownRoot | MarkdownRoot["children"][number]) {
    if (node.type !== "text") {
      if (
        (markdownProseContainers.has(node.type) ||
          (reader && (node.type === "link" || node.type === "linkReference"))) &&
        "children" in node
      )
        node.children.forEach(read);
      return;
    }
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) {
      exact = false;
      return;
    }
    const offset = start + bom;
    const raw = markdown.slice(offset, end + bom);
    // Keep source offsets through character references and backslash escapes.
    function match(tokens: RegExp) {
      let value = "";
      const ranges: Range[] = [];
      for (const token of raw.matchAll(tokens)) {
        const written = token[0];
        if (written.startsWith("\n") || written.startsWith("\r")) continue;
        const decoded = written.startsWith("&")
          ? decodeHTMLStrict(written)
          : written.length > 1 && written.startsWith("\\")
            ? written.slice(1)
            : written;
        const from = offset + token.index;
        for (const character of decoded.replace(/\s/g, "").split("")) {
          value += character;
          ranges.push({ start: from, end: from + written.length });
        }
      }
      return { value, ranges };
    }
    const expected = node.value.replace(/\s/g, "");
    let mapped = match(authoredToken);
    if (mapped.value !== expected) mapped = match(quotedToken);
    if (mapped.value === expected) {
      text += mapped.value;
      for (const range of mapped.ranges) positions.push(range);
    } else exact = false;
    if (reader) return;
    text += "\u0000";
    positions.push({ start: end + bom, end: end + bom });
  }
  read(parseMarkdownWithMath(markdown));
  return { text, positions, exact };
}

function lowerBound(length: number, found: (index: number) => boolean) {
  let first = 0;
  let last = length;
  while (first < last) {
    const middle = (first + last) >>> 1;
    if (found(middle)) last = middle;
    else first = middle + 1;
  }
  return first;
}

type ProseLeaf = { node: Text; value: string; offsets: Range[] };
type MappedLeaf = { node: Text; offsets: Range[]; at: number };
type Mapping = { positions: Range[]; leaves: MappedLeaf[] };
const mappings = new WeakMap<Root, { source: string; mapping: Mapping }>();

/** Words omits positions on text. Keep only matches that agree in both directions. */
function mapProse(markdown: string, tree: Root): Mapping {
  const leaves: ProseLeaf[] = [];
  function visit(parent: Root | Root["children"][number]) {
    if (parent.type === "text") {
      const visible = [...parent.value.matchAll(/\S/gu)];
      if (!visible.length) return;
      leaves.push({
        node: parent,
        value: visible.map((match) => match[0]).join(""),
        offsets: visible.flatMap((match) =>
          Array.from({ length: match[0].length }, () => ({
            start: match.index,
            end: match.index + match[0].length,
          })),
        ),
      });
    } else if (
      parent.type === "root" ||
      (parent.type === "element" && isGlossProseElement(parent))
    ) {
      parent.children.forEach(visit);
    }
  }
  visit(tree);
  if (!leaves.length) return { positions: [], leaves: [] };
  const { text, positions } = authoredProse(markdown);
  let forward = 0;
  const starts = leaves.map(({ value }) => {
    const at = text.indexOf(value, forward);
    if (at >= 0) forward = at + value.length;
    return at;
  });
  const matched: MappedLeaf[] = [];
  let backward = text.length;
  for (let index = leaves.length - 1; index >= 0; index--) {
    const { node, value, offsets } = leaves[index]!;
    if (backward < value.length) continue;
    const at = text.lastIndexOf(value, backward - value.length);
    if (at < 0) continue;
    backward = at;
    if (at !== starts[index]) continue;
    matched.push({ node, at, offsets });
  }
  return { positions, leaves: matched.reverse() };
}

export function glossMarkdownRanges(
  markdown: string,
  tree: Root,
  spans: readonly GlossSpan[],
): ReadonlyMap<Text, readonly GlossSpan[]> {
  const result = new Map<Text, GlossSpan[]>();
  if (!spans.length) return result;
  const paragraph = tree.children.length === 1 ? tree.children[0] : undefined;
  const plain =
    paragraph?.type === "element" &&
    paragraph.tagName === "p" &&
    isGlossProseElement(paragraph) &&
    paragraph.children.length === 1
      ? paragraph.children[0]
      : paragraph;
  if (
    plain?.type === "text" &&
    plain.value === markdown &&
    spans.every(
      ({ start, end }) =>
        !/\s/.test(markdown[start]!) &&
        !/\s/.test(markdown[end - 1]!) &&
        !/[\uDC00-\uDFFF]/.test(markdown[start]!) &&
        !/[\uD800-\uDBFF]/.test(markdown[end - 1]!),
    )
  ) {
    return new Map([[plain, spans]]);
  }
  let cached = mappings.get(tree);
  if (cached?.source !== markdown) {
    cached = { source: markdown, mapping: mapProse(markdown, tree) };
    mappings.set(tree, cached);
  }
  const { positions, leaves } = cached.mapping;
  const ordered = [...spans].sort((a, b) => a.start - b.start);
  let next = 0;
  for (const { node, at, offsets } of leaves) {
    const first = positions[at]!.start;
    const last = positions[at + offsets.length - 1]!.end;
    while (next < ordered.length && ordered[next]!.end <= first) next++;
    const local: GlossSpan[] = [];
    for (let i = next; i < ordered.length; i++) {
      const span = ordered[i]!;
      if (span.start >= last) break;
      if (span.end <= first) continue;
      const from = lowerBound(offsets.length, (j) => positions[at + j]!.end > span.start);
      const to = lowerBound(offsets.length, (j) => positions[at + j]!.start >= span.end);
      if (from < to)
        local.push({ ...span, start: offsets[from]!.start, end: offsets[to - 1]!.end });
    }
    if (local.length) result.set(node, local);
  }
  return result;
}

// Feedback has a stricter standard than automatic tinting. Consume the entire
// supported stream in document order or decline the edit. Never search for a word.
export function readerPositions(markdown: string, values: string[]) {
  const { text, positions, exact } = authoredProse(markdown, true);
  if (!exact || values.join("").replace(/\s/g, "") !== text) return null;
  let index = 0;
  let gap = 0;
  return values.map((value) => {
    const offsets: Array<Range | undefined> = [];
    for (let i = 0; i < value.length; i++) {
      if (!/\s/.test(value[i]!)) {
        offsets.push(positions[index++]);
        gap = 0;
        continue;
      }
      // A color may cross a decoration boundary e.g. a bold last word.
      // Keep genuine spaces and skip layout whitespace inserted by the renderer.
      const start = (positions[index - 1]?.end ?? 0) + gap++;
      offsets.push(
        start < (positions[index]?.start ?? markdown.length) && markdown[start] === value[i]
          ? { start, end: start + 1 }
          : undefined,
      );
    }
    return offsets;
  });
}
