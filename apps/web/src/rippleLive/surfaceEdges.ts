import { MAX_GRID_CELLS, type RippleGrid } from "./grid";

const VIEWPORT = "[data-assistant-citation-viewport]";
const SCROLLER = ".messages-timeline-scroll";
const OBSTACLES =
  '[data-user-message-bubble], [data-message-role="assistant"] [data-thread-find-text], [data-ripple-preview]';
/** Cards that stay put while the timeline scrolls. */
const FIXED = "[data-chat-composer-main-surface], [data-thread-details-card]";
/** The docked right panel is opaque, so the scene ends at its left edge. */
const PANEL = '[data-preview-panel-mode="inline"]';
const WATCHED = `${VIEWPORT}, ${FIXED}`;
const CARD_RADIUS = 16;

function hasReplyCard(element: Element) {
  const color = getComputedStyle(element).backgroundColor;
  return color !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(color) && !/\/\s*0%?\)$/.test(color);
}

interface Prose {
  width: number;
  height: number;
  from: number;
  to: number;
  lines: DOMRect[];
}

// The assistant wrapper fills the lane. Only the rendered lines and embedded cards
// should displace the scene. Cache offsets so scrolling and row moves need no text layout.
function measureProse(element: Element, box: DOMRect, viewport: DOMRect): Prose {
  // A streaming reply can be hundreds of paragraphs tall. Leave a half-screen margin
  // so a scroll within the measured band doesn't have to read layout again.
  const tall = viewport.height > 0 && box.height > viewport.height * 2;
  const from = tall ? Math.max(0, viewport.top - box.top - viewport.height / 2) : 0;
  const to = tall
    ? Math.min(box.height, viewport.bottom - box.top + viewport.height / 2)
    : box.height;
  const lines: DOMRect[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (!(node instanceof Element)) return NodeFilter.FILTER_ACCEPT;
        if (node.matches("pre, table, [data-ripple-preview]")) return NodeFilter.FILTER_REJECT;
        if (tall && node.matches("p, li, ul, ol, blockquote, h1, h2, h3, h4, h5, h6")) {
          const rect = node.getBoundingClientRect();
          if (rect.height && (rect.bottom < box.top + from || rect.top > box.top + to))
            return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_SKIP;
      },
    },
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      if (!rect.width || !rect.height || rect.bottom < box.top + from || rect.top > box.top + to)
        continue;
      const x = rect.x - box.x;
      const y = rect.y - box.y;
      const last = lines.at(-1);
      if (last && Math.abs(last.y - y) < 3 && x >= last.x && x <= last.right + 12) {
        last.width = Math.max(last.width, x - last.x + rect.width);
        last.height = Math.max(last.height, y - last.y + rect.height);
      } else lines.push(new DOMRect(x, y, rect.width, rect.height));
    }
  }
  for (const block of element.querySelectorAll("pre, table, img, video, canvas")) {
    const rect = block.getBoundingClientRect();
    lines.push(new DOMRect(rect.x - box.x, rect.y - box.y, rect.width, rect.height));
  }
  for (const line of lines) {
    line.x -= 5;
    line.y -= 2;
    line.width += 10;
    line.height += 4;
  }
  return { width: box.width, height: box.height, from, to, lines };
}

interface TimelineGeometry {
  clip: Element;
  scroller: HTMLElement | null;
  viewport: DOMRect;
  topAtRead: number;
  leftAtRead: number;
  obstacles: { box: DOMRect; message: Element | null }[];
}

/**
 * Collects the cards the scene treats as solid surfaces: timeline messages,
 * which move with the scroll position, and fixed cards such as the composer.
 * It also tracks the docked right panel, whose edge bounds the scene.
 */
export function createSurfaceEdges(
  workspace: HTMLElement,
  onPanelChange: () => void,
  preview = false,
) {
  const mask = new Uint8Array(MAX_GRID_CELLS);
  const root = preview ? workspace : workspace.ownerDocument.body;
  let timelines: TimelineGeometry[] = [];
  let fixed: DOMRect[] = [];
  let panel: Element | null = null;
  let panelLeft: number | undefined;
  let observed = new Set<Element>();
  let positioned = new Set<Element>();
  let geometryDirty = true;
  let maskDirty = true;
  let enabled = false;
  let suspended = false;
  let revision = 0;
  let prose = new WeakMap<Element, Prose>();
  let hasEdges = false;
  let lastGrid: RippleGrid | undefined;
  let lastBounds: DOMRect | undefined;

  function invalidateGeometry() {
    geometryDirty = true;
    maskDirty = true;
  }

  // oxlint-disable-next-line t3code/no-raw-resize-observer -- Invalidates an imperative canvas mask.
  const resize = new ResizeObserver((entries) => {
    if (panel && entries.some(({ target }) => target === panel)) onPanelChange();
    if (enabled) invalidateGeometry();
  });

  function panelEdge() {
    if (suspended) return panelLeft;
    const next = workspace.querySelector(PANEL);
    if (next !== panel) {
      if (panel) resize.unobserve(panel);
      panel = next;
      if (panel) resize.observe(panel);
    }
    const box = panel?.getBoundingClientRect();
    panelLeft = box && box.width > 1 ? box.left : undefined;
    return panelLeft;
  }

  const changes = new MutationObserver((records) => {
    let checkPanel = false;
    for (const { target, type, addedNodes, removedNodes } of records) {
      if (type === "attributes") {
        if (target === panel || (target instanceof Element && target.matches(PANEL)))
          checkPanel = true;
        if (enabled && target === workspace.ownerDocument.documentElement) {
          prose = new WeakMap();
          invalidateGeometry();
        } else if (enabled && target instanceof Element && positioned.has(target)) {
          invalidateGeometry();
        }
        continue;
      }
      if (type === "childList") {
        for (const node of [...addedNodes, ...removedNodes]) {
          if (!(node instanceof Element)) continue;
          if (node.matches(PANEL) || node.querySelector(PANEL)) checkPanel = true;
          if (enabled && !geometryDirty && (node.matches(WATCHED) || node.querySelector(WATCHED)))
            invalidateGeometry();
        }
      }
      if (!enabled) continue;
      const element = target instanceof Element ? target : target.parentElement;
      const message = element?.closest("[data-thread-find-text]");
      if (message) prose.delete(message);
      if (message || element?.closest(VIEWPORT)) invalidateGeometry();
    }
    const previous = panelLeft;
    if (checkPanel && panelEdge() !== previous) onPanelChange();
  });
  function watch() {
    if (!preview)
      changes.observe(workspace.ownerDocument.documentElement, {
        attributeFilter: ["class", "data-theme-id"],
      });
    changes.observe(root, {
      childList: true,
      subtree: true,
      characterData: enabled,
      attributeFilter: ["style", "data-preview-panel-mode"],
    });
  }
  watch();
  const onScroll = ({ target }: Event) => {
    if (suspended || !enabled || !(target instanceof Element) || !target.closest(VIEWPORT)) return;
    if (timelines.some(({ scroller }) => scroller === target)) maskDirty = true;
    else invalidateGeometry();
  };
  workspace.addEventListener("scroll", onScroll, { capture: true, passive: true });

  function track(element: Element, nextObserved: Set<Element>, nextPositioned: Set<Element>) {
    nextObserved.add(element);
    for (
      let ancestor: Element | null = element;
      ancestor && ancestor !== root;
      ancestor = ancestor.parentElement
    ) {
      if (nextPositioned.has(ancestor)) break;
      nextPositioned.add(ancestor);
    }
  }

  function readGeometry() {
    geometryDirty = false;
    const nextObserved = new Set<Element>();
    const nextPositioned = new Set<Element>();
    const nextTimelines: TimelineGeometry[] = [];
    for (const clip of workspace.querySelectorAll(VIEWPORT)) {
      const scroller = clip.querySelector<HTMLElement>(SCROLLER);
      const viewport = (scroller ?? clip).getBoundingClientRect();
      nextObserved.add(clip);
      if (scroller) nextObserved.add(scroller);
      const topAtRead = scroller?.scrollTop ?? 0;
      const leftAtRead = scroller?.scrollLeft ?? 0;
      const obstacles: TimelineGeometry["obstacles"] = [];
      for (const obstacle of (scroller ?? clip).querySelectorAll(OBSTACLES)) {
        track(obstacle, nextObserved, nextPositioned);
        const box = obstacle.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        obstacles.push({
          box,
          // Solid replies displace the scene across the entire card, including the space after a short line.
          message:
            obstacle.hasAttribute("data-thread-find-text") && !hasReplyCard(obstacle)
              ? obstacle
              : null,
        });
      }
      nextTimelines.push({ clip, scroller, viewport, topAtRead, leftAtRead, obstacles });
    }
    const nextFixed: DOMRect[] = [];
    for (const card of root.querySelectorAll(FIXED)) {
      if (!preview && card.closest("[data-scene-sample]")) continue;
      track(card, nextObserved, nextPositioned);
      const box = card.getBoundingClientRect();
      if (preview) {
        const origin = workspace.getBoundingClientRect();
        nextFixed.push(
          new DOMRect(box.left - origin.left, box.top - origin.top, box.width, box.height),
        );
      } else if (box.width && box.height) nextFixed.push(box);
    }
    for (const element of observed) if (!nextObserved.has(element)) resize.unobserve(element);
    for (const element of nextObserved) if (!observed.has(element)) resize.observe(element);
    observed = nextObserved;
    positioned = nextPositioned;
    timelines = nextTimelines;
    fixed = nextFixed;
  }

  function sample(bounds: DOMRect, grid: RippleGrid, obstacles: boolean) {
    if (obstacles !== enabled) {
      enabled = obstacles;
      watch();
      invalidateGeometry();
      if (!enabled) {
        for (const element of observed) resize.unobserve(element);
        observed.clear();
        positioned.clear();
        timelines = [];
        fixed = [];
        prose = new WeakMap();
        revision++;
      }
    }
    if (!enabled) return undefined;
    if (geometryDirty) readGeometry();
    if (grid !== lastGrid || bounds !== lastBounds) {
      lastGrid = grid;
      lastBounds = bounds;
      maskDirty = true;
    }
    if (!maskDirty) return hasEdges ? mask : undefined;
    maskDirty = false;
    revision++;
    hasEdges = false;
    mask.fill(0);

    const { width, height, columns, rows, cellWidth, cellHeight } = grid;
    const scaleX = width / bounds.width;
    const scaleY = height / bounds.height;

    function fill(
      box: DOMRect,
      dx: number,
      dy: number,
      l: number,
      t: number,
      r: number,
      b: number,
    ) {
      const x = (box.left - (preview ? 0 : bounds.left) - dx) * scaleX;
      const y = (box.top - (preview ? 0 : bounds.top) - dy) * scaleY;
      const boxWidth = box.width * scaleX;
      const boxHeight = box.height * scaleY;
      if (!boxWidth || !boxHeight || x > r || y > b || x + boxWidth < l || y + boxHeight < t)
        return;
      const radius = Math.min(CARD_RADIUS * scaleX, boxWidth / 2, boxHeight / 2);
      const firstColumn = Math.max(0, Math.ceil(Math.max(l, x) / cellWidth - 0.5));
      const firstRow = Math.max(0, Math.ceil(Math.max(t, y) / cellHeight - 0.5));
      const lastColumn = Math.min(columns, Math.ceil(Math.min(r, x + boxWidth) / cellWidth - 0.5));
      const lastRow = Math.min(rows, Math.ceil(Math.min(b, y + boxHeight) / cellHeight - 0.5));
      if (firstColumn >= lastColumn || firstRow >= lastRow) return;
      hasEdges = true;
      const radiusSquared = radius * radius;
      for (let row = firstRow; row < lastRow; row++) {
        const cy = Math.max(
          0,
          Math.abs((row + 0.5) * cellHeight - y - boxHeight / 2) - boxHeight / 2 + radius,
        );
        const inset = cy > 0 ? radius - Math.sqrt(Math.max(0, radiusSquared - cy * cy)) : 0;
        const start = Math.max(firstColumn, Math.ceil((x + inset) / cellWidth - 0.5));
        const end = Math.min(lastColumn, Math.ceil((x + boxWidth - inset) / cellWidth - 0.5));
        if (end > start) mask.fill(1, row * columns + start, row * columns + end);
      }
    }

    for (const { scroller, viewport, topAtRead, leftAtRead, obstacles } of timelines) {
      const scrollX = scroller ? scroller.scrollLeft - leftAtRead : 0;
      const scrollY = scroller ? scroller.scrollTop - topAtRead : 0;
      const left = Math.max(0, (viewport.left - bounds.left) * scaleX);
      const top = Math.max(0, (viewport.top - bounds.top) * scaleY);
      const right = Math.min(width, (viewport.right - bounds.left) * scaleX);
      const bottom = Math.min(height, (viewport.bottom - bounds.top) * scaleY);
      for (const { box, message } of obstacles) {
        const y = box.top - scrollY;
        if (y >= viewport.bottom || y + box.height <= viewport.top) continue;
        if (!message) {
          fill(box, scrollX, scrollY, left, top, right, bottom);
          continue;
        }
        const x = box.left - scrollX;
        let layout = prose.get(message);
        if (
          !layout ||
          layout.width !== box.width ||
          layout.height !== box.height ||
          layout.from > Math.max(0, viewport.top - y) ||
          layout.to < Math.min(box.height, viewport.bottom - y)
        ) {
          layout = measureProse(message, new DOMRect(x, y, box.width, box.height), viewport);
          prose.set(message, layout);
        }
        for (const line of layout.lines) {
          if (y + line.bottom <= viewport.top || y + line.top >= viewport.bottom) continue;
          fill(line, -x, -y, left, top, right, bottom);
        }
      }
    }
    for (const box of fixed) fill(box, 0, 0, 0, 0, width, height);

    return hasEdges ? mask : undefined;
  }

  return {
    sample,
    panelEdge,
    suspend() {
      if (suspended) return;
      suspended = true;
      changes.disconnect();
      resize.disconnect();
      panel = null;
      observed.clear();
      positioned.clear();
      timelines = [];
      fixed = [];
      prose = new WeakMap();
      invalidateGeometry();
    },
    resume() {
      if (!suspended) return false;
      suspended = false;
      watch();
      const previous = panelLeft;
      return panelEdge() !== previous;
    },
    get revision() {
      return revision;
    },
    dispose() {
      resize.disconnect();
      changes.disconnect();
      workspace.removeEventListener("scroll", onScroll, true);
    },
  };
}
