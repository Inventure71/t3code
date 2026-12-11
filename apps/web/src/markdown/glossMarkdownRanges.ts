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

function authoredProse(markdown: string) {
  let text = "";
  const positions: Range[] = [];
  const bom = Number(markdown.startsWith("\uFEFF"));

  function read(node: MarkdownRoot | MarkdownRoot["children"][number]) {
    if (node.type !== "text") {
      if (markdownProseContainers.has(node.type) && "children" in node) node.children.forEach(read);
      return;
    }
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) return;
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
    }
    text += "\u0000";
    positions.push({ start: end + bom, end: end + bom });
  }
  read(parseMarkdownWithMath(markdown));
  return { text, positions };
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

/** Words exposes positions for some elements but omits them on text. Match its visible prose
 * against positioned Markdown text, and keep only ranges that agree in both document directions. */
export function glossMarkdownRanges(
  markdown: string,
  tree: Root,
  spans: readonly GlossSpan[],
): ReadonlyMap<Text, readonly GlossSpan[]> {
  const leaves: { node: Text; value: string; offsets: Range[] }[] = [];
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
  const { text, positions } = authoredProse(markdown);
  let forward = 0;
  const starts = leaves.map(({ value }) => {
    const at = text.indexOf(value, forward);
    if (at >= 0) forward = at + value.length;
    return at;
  });
  const result = new Map<Text, GlossSpan[]>();
  let backward = text.length;
  for (let index = leaves.length - 1; index >= 0; index--) {
    const { node, value, offsets } = leaves[index]!;
    if (backward < value.length) continue;
    const at = text.lastIndexOf(value, backward - value.length);
    if (at < 0) continue;
    backward = at;
    if (at !== starts[index]) continue;
    const first = positions[at]!.start;
    const last = positions[at + value.length - 1]!.end;
    const local = spans.flatMap((span) => {
      if (span.start >= last || span.end <= first) return [];
      const from = lowerBound(value.length, (i) => positions[at + i]!.end > span.start);
      const to = lowerBound(value.length, (i) => positions[at + i]!.start >= span.end);
      if (from >= to) return [];
      return [{ ...span, start: offsets[from]!.start, end: offsets[to - 1]!.end }];
    });
    if (local.length) result.set(node, local);
  }
  return result;
}
