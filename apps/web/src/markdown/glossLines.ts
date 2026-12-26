import type { Element, ElementContent, Root, RootContent, Text } from "hast";
import type { Interval, Line } from "./glossFeedback";

export function lineStart(text: string, index: number) {
  return Math.max(text.lastIndexOf("\n", index - 1), text.lastIndexOf("\r", index - 1)) + 1;
}

// Mirror the visible reading layout, excluding tables, code and interactive task items.
// A visual checkbox never toggles a task in the transcript.
export function readLine(parent: HTMLElement, start: number): Line | undefined {
  const block = parent.closest("p,li,h2,h3");
  if (!block || parent.closest("table,.task-list-item,h1,h4,h5,h6")) return;
  const mark = parent.closest<HTMLElement>("[data-gloss-line]");
  if (mark)
    return {
      start,
      role: mark.dataset.glossLine as Line["role"],
      depth: Number(mark.dataset.glossDepth),
    };
  const item = block.closest("li");
  let depth = 0;
  for (
    let ancestor = item?.parentElement?.closest("li");
    ancestor;
    ancestor = ancestor.parentElement?.closest("li")
  )
    depth++;
  if (depth > 2) return;
  const role = block.matches("h2")
    ? "heading2"
    : block.matches("h3")
      ? "heading3"
      : item
        ? item.parentElement?.matches("ol")
          ? "ordered"
          : "bullet"
        : "plain";
  return { start, role, depth };
}

export function selectedStarts(
  text: string,
  ranges: Interval[],
  lines: Line[],
  owners: Map<number, number>,
) {
  const selected = new Set<number>();
  for (const range of ranges) {
    selected.add(lineStart(text, range.start));
    for (const newline of text.slice(range.start, range.end).matchAll(/\r\n|[\r\n]/g)) {
      const next = range.start + newline.index + newline[0].length;
      if (next < range.end) selected.add(next);
    }
  }
  const starts = new Set([...selected].map((at) => owners.get(at)));
  return lines.filter((l) => starts.has(l.start));
}

// Annotate a copy of the parsed blocks. Keep text nodes by identity so inline
// offsets, links, copy and islands continue to use the original Markdown.
export function presentLines(tree: Root, lines: Line[], starts: Map<Text, number>) {
  const edits = new Map(lines.map((l) => [l.start, l]));
  function first(node: RootContent): number | undefined {
    if (node.type === "text") return starts.get(node);
    if (node.type === "element" && !/^(ul|ol|p|pre|input)$/.test(node.tagName)) {
      for (const child of node.children) {
        const found = first(child);
        if (found !== undefined) return found;
      }
    }
    return;
  }
  function visit<T extends RootContent>(node: T): T | Element {
    if (node.type !== "element" || /^(pre|code|table)$/.test(node.tagName)) return node;
    const children = node.children.map((child) => visit(child));
    if (!/^(p|li|h2|h3)$/.test(node.tagName)) return { ...node, children };
    const output: ElementContent[] = [];
    let group: ElementContent[] = [];
    function flush() {
      let start: number | undefined;
      for (const child of group) {
        start = first(child);
        if (start !== undefined) break;
      }
      const line = start === undefined ? undefined : edits.get(start);
      if (!line) output.push(...group);
      else {
        const heading = line.role === "heading2" || line.role === "heading3";
        output.push({
          type: "element",
          tagName: "span",
          properties: {
            dataGlossLine: line.role,
            dataGlossDepth: String(line.depth),
            ...(heading ? { role: "heading", ariaLevel: line.role === "heading2" ? 2 : 3 } : {}),
          },
          children: group,
        });
      }
      group = [];
    }
    for (const child of children) {
      if (child.type === "element" && /^(br|ul|ol|p)$/.test(child.tagName)) {
        flush();
        output.push(child);
      } else group.push(child);
    }
    flush();
    return { ...node, children: output };
  }
  return { ...tree, children: tree.children.map(visit) };
}
