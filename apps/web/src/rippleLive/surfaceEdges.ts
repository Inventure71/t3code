import { MAX_GRID_CELLS, type RippleGrid } from "./grid";

const VIEWPORT = "[data-assistant-citation-viewport]";
const SCROLLER = ".messages-timeline-scroll";
const OBSTACLES =
  '[data-user-message-bubble], [data-message-role="assistant"] [data-thread-find-text], [data-ripple-preview]';
/** Cards that stay put while the timeline scrolls. */
const FIXED = "[data-chat-composer-main-surface], [data-thread-details-card]";
/** The docked right panel is opaque, so the scene ends at its left edge. */
const PANEL = '[data-preview-panel-mode="inline"]';
const WATCHED = `${VIEWPORT}, ${FIXED}, ${PANEL}`;
const MAX_VISIBLE_OBSTACLES = 24;
const MAX_MOUNTED_OBSTACLES = 64;
const MAX_FIXED = 8;
const CARD_RADIUS = 16;
/** Re-reads geometry for a moment after a change so CSS transitions land where they end. */
const SETTLE_MS = 400;

interface TimelineGeometry {
  clip: Element;
  scroller: HTMLElement | null;
  viewport: DOMRect;
  topAtRead: number;
  leftAtRead: number;
  obstacles: DOMRect[];
}

/**
 * Collects the cards the scene treats as solid surfaces: timeline messages,
 * which move with the scroll position, and fixed cards such as the composer.
 * It also tracks the docked right panel, whose edge bounds the scene.
 */
export function createSurfaceEdges(workspace: HTMLElement, onPanelChange: () => void) {
  const mask = new Uint8Array(MAX_GRID_CELLS);
  const root = workspace.ownerDocument.body;
  let timelines: TimelineGeometry[] = [];
  let fixed: DOMRect[] = [];
  let panel: Element | null = null;
  let panelLeft: number | undefined;
  let observed = new Set<Element>();
  let positioned = new Set<Element>();
  let geometryDirty = true;
  let maskDirty = true;
  let settleUntil = 0;
  let hasEdges = false;
  let lastGrid: RippleGrid | undefined;
  let lastBounds: DOMRect | undefined;

  function invalidateGeometry() {
    geometryDirty = true;
    maskDirty = true;
    settleUntil = performance.now() + SETTLE_MS;
  }

  // oxlint-disable-next-line t3code/no-raw-resize-observer -- Invalidates an imperative canvas mask.
  const resize = new ResizeObserver((entries) => {
    if (panel && entries.some(({ target }) => target === panel)) onPanelChange();
    invalidateGeometry();
  });
  const changes = new MutationObserver((records) => {
    if (geometryDirty) return;
    if (
      records.some(({ target, type, addedNodes, removedNodes }) => {
        if (type === "attributes") return target instanceof Element && positioned.has(target);
        return (
          timelines.some(
            ({ clip, scroller }) => clip === target || (scroller ?? clip).contains(target),
          ) ||
          [...addedNodes, ...removedNodes].some(
            (node) =>
              node instanceof Element && (node.matches(WATCHED) || node.querySelector(WATCHED)),
          )
        );
      })
    ) {
      invalidateGeometry();
    }
  });
  changes.observe(root, { childList: true, subtree: true, attributeFilter: ["style"] });
  const onScroll = ({ target }: Event) => {
    if (!(target instanceof Element) || !target.closest(VIEWPORT)) return;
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

  function readGeometry(notify: boolean) {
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
      const obstacles: DOMRect[] = [];
      for (const obstacle of (scroller ?? clip).querySelectorAll(OBSTACLES)) {
        if (obstacles.length >= MAX_MOUNTED_OBSTACLES) break;
        obstacles.push(obstacle.getBoundingClientRect());
        track(obstacle, nextObserved, nextPositioned);
      }
      nextTimelines.push({ clip, scroller, viewport, topAtRead, leftAtRead, obstacles });
    }
    const nextFixed: DOMRect[] = [];
    for (const card of root.querySelectorAll(FIXED)) {
      if (nextFixed.length >= MAX_FIXED) break;
      const box = card.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      nextFixed.push(box);
      track(card, nextObserved, nextPositioned);
    }
    panel = workspace.querySelector(PANEL);
    const panelBox = panel?.getBoundingClientRect();
    const edge = panelBox && panelBox.width > 1 ? panelBox.left : undefined;
    if (notify && edge !== panelLeft) onPanelChange();
    panelLeft = edge;
    if (panel) nextObserved.add(panel);
    for (const element of observed) if (!nextObserved.has(element)) resize.unobserve(element);
    for (const element of nextObserved) if (!observed.has(element)) resize.observe(element);
    observed = nextObserved;
    positioned = nextPositioned;
    timelines = nextTimelines;
    fixed = nextFixed;
  }

  /** Client x of the docked right panel's left edge, if one is open. */
  function panelEdge() {
    if (geometryDirty) readGeometry(false);
    return panelLeft;
  }

  function sample(bounds: DOMRect, grid: RippleGrid, obstacles: boolean) {
    if (performance.now() < settleUntil) {
      geometryDirty = true;
      maskDirty = true;
    }
    if (geometryDirty) readGeometry(true);
    if (!obstacles) {
      lastGrid = undefined;
      return undefined;
    }
    if (grid !== lastGrid || bounds !== lastBounds) {
      lastGrid = grid;
      lastBounds = bounds;
      maskDirty = true;
    }
    if (!maskDirty) return hasEdges ? mask : undefined;
    maskDirty = false;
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
      const x = (box.left - bounds.left - dx) * scaleX;
      const y = (box.top - bounds.top - dy) * scaleY;
      const boxWidth = box.width * scaleX;
      const boxHeight = box.height * scaleY;
      if (!boxWidth || !boxHeight || x > r || y > b || x + boxWidth < l || y + boxHeight < t)
        return false;
      hasEdges = true;
      const radius = Math.min(CARD_RADIUS * scaleX, boxWidth / 2, boxHeight / 2);
      const firstColumn = Math.max(0, Math.ceil(Math.max(l, x) / cellWidth - 0.5));
      const firstRow = Math.max(0, Math.ceil(Math.max(t, y) / cellHeight - 0.5));
      const lastColumn = Math.min(columns, Math.ceil(Math.min(r, x + boxWidth) / cellWidth - 0.5));
      const lastRow = Math.min(rows, Math.ceil(Math.min(b, y + boxHeight) / cellHeight - 0.5));
      const radiusSquared = radius * radius;
      for (let row = firstRow; row < lastRow; row++) {
        const cy = Math.max(
          0,
          Math.abs((row + 0.5) * cellHeight - y - boxHeight / 2) - boxHeight / 2 + radius,
        );
        for (let column = firstColumn; column < lastColumn; column++) {
          const cx = Math.max(
            0,
            Math.abs((column + 0.5) * cellWidth - x - boxWidth / 2) - boxWidth / 2 + radius,
          );
          if (cx * cx + cy * cy <= radiusSquared) mask[row * columns + column] = 1;
        }
      }
      return true;
    }

    let visibleObstacles = 0;
    for (const { scroller, viewport, topAtRead, leftAtRead, obstacles } of timelines) {
      const scrollX = scroller ? scroller.scrollLeft - leftAtRead : 0;
      const scrollY = scroller ? scroller.scrollTop - topAtRead : 0;
      const left = Math.max(0, (viewport.left - bounds.left) * scaleX);
      const top = Math.max(0, (viewport.top - bounds.top) * scaleY);
      const right = Math.min(width, (viewport.right - bounds.left) * scaleX);
      const bottom = Math.min(height, (viewport.bottom - bounds.top) * scaleY);
      for (const box of obstacles) {
        if (visibleObstacles >= MAX_VISIBLE_OBSTACLES) break;
        if (fill(box, scrollX, scrollY, left, top, right, bottom)) visibleObstacles++;
      }
    }
    for (const box of fixed) fill(box, 0, 0, 0, 0, width, height);

    return hasEdges ? mask : undefined;
  }

  return {
    sample,
    panelEdge,
    dispose() {
      resize.disconnect();
      changes.disconnect();
      workspace.removeEventListener("scroll", onScroll, true);
    },
  };
}
