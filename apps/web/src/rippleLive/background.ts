import { readRipplePointerMode, subscribeRipplePointerMode } from "../customAppearancePreferences";
import {
  getRippleLiveScene,
  readRippleLiveSettings,
  subscribeToRippleLiveScene,
} from "../rippleLivePreferences";
import { createRippleGrid } from "./grid";
import { createRippleScene } from "./scene";
import type { RipplePointer } from "./scenes/types";
import { createGlyphAtlas, createRenderer } from "./renderer";
import { createSurfaceEdges } from "./surfaceEdges";
import { createTypingWake } from "./typingWake";

const FRAME_MS = 1000 / 24;
const RESIZE_SETTLE_MS = 120;
const MAX_POINTER_SPEED = 1600;
/** A sliver left beside a wide right panel is not worth animating. */
const MIN_STAGE_WIDTH = 96;
const PASSIVE_CAPTURE = { passive: true, capture: true } as const;

export function startRippleLive(canvas: HTMLCanvasElement): (() => void) | undefined {
  const layer = canvas.parentElement;
  const workspace = layer?.parentElement;
  if (!layer || !workspace) return;
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) return;

  const atlas = createGlyphAtlas();
  if (!atlas) return;
  let renderer = createRenderer(gl, atlas);
  const edges = createSurfaceEdges(workspace, restage);
  let layerSize = layer.getBoundingClientRect();
  let bounds = measureStage();
  let grid = createRippleGrid(bounds.width, bounds.height);
  fitCanvas();
  const scene = createRippleScene(getRippleLiveScene(), grid);
  let typingWake: ReturnType<typeof createTypingWake> | undefined;
  let preferences = readRippleLiveSettings();
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = { x: 0, y: 0, present: false, dirty: false, dragging: false };
  const press = { x: 0, y: 0, pending: false };
  const tracked: RipplePointer = { x: 0, y: 0, vx: 0, vy: 0, present: false, pressed: false };

  let time = 0;
  let deadline = 0;
  let lastFrame: number | undefined;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let pointerListeners: AbortController | undefined;
  let pointerMode = readRipplePointerMode();

  function leave() {
    pointer.present = false;
    pointer.dirty = false;
    pointer.dragging = false;
    tracked.present = false;
    tracked.pressed = false;
    tracked.vx = 0;
    tracked.vy = 0;
  }

  function locate(clientX: number, clientY: number, point: { x: number; y: number }) {
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return false;
    point.x = (x * grid.width) / bounds.width;
    point.y = (y * grid.height) / bounds.height;
    return true;
  }

  function move(event: PointerEvent) {
    if (!event.isPrimary || event.pointerType === "touch") return;
    if (pointerMode === "click-drag" && (event.buttons & 1) === 0) {
      if (pointer.present) leave();
      return;
    }
    if (!locate(event.clientX, event.clientY, pointer)) {
      leave();
      return;
    }
    pointer.dragging = (event.buttons & 1) !== 0;
    pointer.present = true;
    pointer.dirty = true;
  }

  function click(event: PointerEvent) {
    if (event.isPrimary && event.button === 0 && locate(event.clientX, event.clientY, press))
      press.pending = true;
  }

  function finishDrag(event: PointerEvent) {
    if (!event.isPrimary || (event.buttons & 1) !== 0) return;
    if (pointerMode === "click-drag" || event.type === "pointercancel") leave();
    else pointer.dragging = false;
  }

  /** Coalesces pointer events into one position and a smoothed velocity per frame. */
  function trackPointer(dt: number) {
    if (pointer.present && pointer.dirty && tracked.present && dt > 0) {
      const blend = 1 - Math.exp(-dt / 0.06);
      const speed = Math.hypot(pointer.x - tracked.x, pointer.y - tracked.y) / dt;
      const limit = speed > MAX_POINTER_SPEED ? MAX_POINTER_SPEED / speed : 1;
      tracked.vx += (((pointer.x - tracked.x) / dt) * limit - tracked.vx) * blend;
      tracked.vy += (((pointer.y - tracked.y) / dt) * limit - tracked.vy) * blend;
    } else if (dt > 0) {
      const settle = Math.exp(-dt / 0.05);
      tracked.vx *= settle;
      tracked.vy *= settle;
    }
    pointer.dirty = false;
    tracked.present = pointer.present;
    tracked.pressed = pointer.present && pointer.dragging;
    if (pointer.present) {
      tracked.x = pointer.x;
      tracked.y = pointer.y;
    }
    if (press.pending) {
      press.pending = false;
      scene.click(press.x, press.y);
    }
  }

  function paint() {
    if (!renderer) return;
    if (canvas.width !== grid.width) canvas.width = grid.width;
    if (canvas.height !== grid.height) canvas.height = grid.height;
    const density = scene.sample(
      time,
      tracked,
      edges.sample(bounds, grid, preferences.bubbles),
      edges.revision,
    );
    renderer.draw(density, scene.palette, grid);
    if (!canvas.hasAttribute("data-painted")) canvas.setAttribute("data-painted", "");
  }

  function schedule(now: number) {
    timer = setTimeout(
      () => {
        timer = undefined;
        frame = requestAnimationFrame(tick);
      },
      Math.max(0, deadline - now),
    );
  }

  function tick(now: number) {
    const dt = lastFrame === undefined ? 0 : Math.min(now - lastFrame, FRAME_MS * 2) / 1000;
    time += dt;
    lastFrame = now;
    if (pointerListeners) trackPointer(dt);
    const typing = typingWake?.sample();
    if (typing && locate(typing.x, typing.y, typing))
      scene.type(typing.x, typing.y, typing.strength);
    paint();
    if (!running) return;
    deadline = Math.max(deadline + FRAME_MS, now);
    schedule(performance.now());
  }

  function stop() {
    if (!running) return;
    running = false;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    stopPointerInputs();
    syncWorkspaceEffects();
    lastFrame = undefined;
    scene.pause();
  }

  function stopPointerInputs() {
    pointerListeners?.abort();
    pointerListeners = undefined;
    leave();
    press.pending = false;
  }

  function syncPointerInputs() {
    const nextMode = readRipplePointerMode();
    if (pointerMode !== nextMode) {
      stopPointerInputs();
      pointerMode = nextMode;
    }
    if (!running || pointerMode === "off") {
      stopPointerInputs();
      return;
    }
    if (pointerListeners) return;
    pointerListeners = new AbortController();
    const options = { ...PASSIVE_CAPTURE, signal: pointerListeners.signal };
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerdown", click, options);
    window.addEventListener("pointerup", finishDrag, options);
    window.addEventListener("pointercancel", finishDrag, options);
    window.addEventListener("blur", leave, options);
    document.documentElement.addEventListener("pointerleave", leave, {
      passive: true,
      signal: pointerListeners.signal,
    });
  }

  function syncWorkspaceEffects() {
    if (running && preferences.typing) {
      typingWake ??= createTypingWake(workspace!);
    } else {
      typingWake?.dispose();
      typingWake = undefined;
    }
  }

  function syncScene() {
    scene.select(getRippleLiveScene(), time, running);
    preferences = readRippleLiveSettings();
    syncWorkspaceEffects();
    if (motion.matches) sync();
  }

  function sync() {
    if (
      !renderer ||
      document.hidden ||
      resizeTimer !== undefined ||
      !bounds.width ||
      !bounds.height
    ) {
      stop();
      return;
    }
    if (motion.matches) {
      stop();
      paint();
      return;
    }
    if (running) return;
    running = true;
    syncPointerInputs();
    syncWorkspaceEffects();
    frame = requestAnimationFrame((now) => {
      deadline = now;
      tick(now);
    });
  }

  /** The part of the layer left of a docked right panel, which is all the user can see. */
  function measureStage() {
    layerSize = layer!.getBoundingClientRect();
    const edge = edges.panelEdge();
    let width = layerSize.width;
    if (edge !== undefined) width = Math.max(0, Math.min(width, edge - layerSize.left));
    if (width < MIN_STAGE_WIDTH) width = 0;
    return new DOMRect(layerSize.left, layerSize.top, width, layerSize.height);
  }

  /** Pins the canvas to the stage so a resize in progress clips it instead of stretching it. */
  function fitCanvas() {
    canvas.style.width = `${bounds.width}px`;
    canvas.style.height = `${bounds.height}px`;
  }

  function restage() {
    stop();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = undefined;
      const next = measureStage();
      const resized = next.width !== bounds.width || next.height !== bounds.height;
      bounds = next;
      if (resized && next.width && next.height) {
        grid = createRippleGrid(next.width, next.height);
        scene.resize(grid, !motion.matches);
      }
      fitCanvas();
      sync();
    }, RESIZE_SETTLE_MS);
  }

  function resize(entries: readonly ResizeObserverEntry[]) {
    const size = entries[0]?.contentRect;
    if (
      resizeTimer === undefined &&
      size?.width === layerSize.width &&
      size.height === layerSize.height
    )
      return;
    restage();
  }

  function contextLost(event: Event) {
    event.preventDefault();
    renderer = null;
    canvas.removeAttribute("data-painted");
    stop();
  }

  function contextRestored() {
    renderer = createRenderer(gl!, atlas!);
    sync();
  }

  // This callback paints the canvas directly and does not schedule React state.
  // oxlint-disable-next-line t3code/no-raw-resize-observer -- imperative canvas sizing.
  const observer = new ResizeObserver(resize);
  observer.observe(layer);
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", contextRestored);
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", sync);
  const unsubscribeReactive = subscribeRipplePointerMode(syncPointerInputs);
  const unsubscribeScene = subscribeToRippleLiveScene(syncScene);
  sync();

  return () => {
    clearTimeout(resizeTimer);
    unsubscribeReactive();
    unsubscribeScene();
    stop();
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost", contextLost);
    canvas.removeEventListener("webglcontextrestored", contextRestored);
    document.removeEventListener("visibilitychange", sync);
    motion.removeEventListener("change", sync);
    edges.dispose();
    canvas.style.removeProperty("width");
    canvas.style.removeProperty("height");
    renderer?.dispose();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    canvas.removeAttribute("data-painted");
  };
}
