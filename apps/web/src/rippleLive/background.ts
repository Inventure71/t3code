import { readRipplePointerMode, subscribeRipplePointerMode } from "../customAppearancePreferences";
import {
  batteryMode,
  DEFAULT_IDLE_FPS,
  DEFAULT_IDLE_SECONDS,
  getRippleLiveScene,
  readRippleLiveSettings,
  subscribeToRippleLiveScene,
} from "../rippleLivePreferences";
import { createRippleGrid } from "./grid";
import { createRippleScene, PALETTES } from "./scene";
import type { RipplePointer } from "./scenes/types";
import { createGlyphAtlas, createRenderer } from "./renderer";
import { createSurfaceEdges } from "./surfaceEdges";
import { createTypingWake } from "./typingWake";

const FRAME_MS = 1000 / 24;
const RESIZE_SETTLE_MS = 120;
const MAX_POINTER_SPEED = 1600;
/** A sliver left beside a wide right panel is not worth animating. */
const MIN_STAGE_WIDTH = 96;
// The settings preview owns the simulation while the chat is behind its dialog.
let previewCount = 0;
const backgrounds = new Set<() => void>();
const PASSIVE_CAPTURE = { passive: true, capture: true } as const;

type Battery = EventTarget & { readonly charging: boolean };
function watchBattery(onChange: (onBattery: boolean) => void) {
  const controller = new AbortController();
  const power = navigator as Navigator & { getBattery?: () => Promise<Battery> };
  void power
    .getBattery?.()
    .then((battery) => {
      if (controller.signal.aborted) return;
      const update = () => onChange(!battery.charging);
      battery.addEventListener("chargingchange", update, { signal: controller.signal });
      update();
    })
    .catch(() => {
      /* The standard frame rate remains available if the OS withholds battery state. */
    });
  return () => controller.abort();
}

export function startRippleLive(
  canvas: HTMLCanvasElement,
  preview = false,
): (() => void) | undefined {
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
  const edges = createSurfaceEdges(workspace, restage, preview);
  let layerSize = layer.getBoundingClientRect();
  let bounds = measureStage();
  let grid = createRippleGrid(bounds.width, bounds.height);
  fitCanvas();
  const scene = createRippleScene(getRippleLiveScene(), grid);
  let typingWake: ReturnType<typeof createTypingWake> | undefined;
  let preferences = readRippleLiveSettings();
  let lastInput = performance.now();
  let idle = false;
  let onBattery = false;
  let stopBattery: (() => void) | undefined;
  function reschedule() {
    if (!running || timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    deadline = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function wake() {
    lastInput = performance.now();
    if (idle) {
      idle = false;
      reschedule();
    }
  }
  function appearance() {
    const intensity = (preferences.intensity ?? 100) / 100;
    layer!.style.setProperty("--ripple-strength", String(intensity));
    if (!preview) {
      const color = PALETTES[scene.id];
      workspace!.style.setProperty("--workspace-tint", `rgb(${color.slice(3, 6).join(" ")})`);
    }
  }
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
  let visible = true;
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
    const origin = preview ? layer!.getBoundingClientRect() : bounds;
    const x = clientX - origin.left;
    const y = clientY - origin.top;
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
    wake();
    pointer.dragging = (event.buttons & 1) !== 0;
    pointer.present = true;
    pointer.dirty = true;
  }

  function click(event: PointerEvent) {
    if (event.isPrimary && event.button === 0 && locate(event.clientX, event.clientY, press)) {
      press.pending = true;
      wake();
    }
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
      edges.sample(bounds, grid, preview || preferences.bubbles),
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
    // Advance one normal step per idle frame so the scene slows down with the frame rate.
    time += idle ? Math.min(dt, FRAME_MS / 1000) : dt;
    lastFrame = now;
    if (pointerListeners) trackPointer(dt);
    const typing = typingWake?.sample();
    if (typing && locate(typing.x, typing.y, typing))
      scene.type(typing.x, typing.y, typing.strength);
    paint();
    if (!running) return;
    idle =
      !!preferences.adaptive &&
      now - lastInput >= (preferences.idleSeconds ?? DEFAULT_IDLE_SECONDS) * 1000;
    const mode = batteryMode(preferences);
    const saving = mode === "always" || (mode === "automatic" && onBattery);
    const rate = idle
      ? Math.min(preferences.idleFps ?? DEFAULT_IDLE_FPS, saving ? 6 : 20)
      : saving
        ? 12
        : 24;
    const interval = 1000 / rate;
    deadline = Math.max(deadline + interval, now);
    schedule(performance.now());
  }

  function stop() {
    if (!running) return;
    running = false;
    clearTimeout(timer);
    timer = undefined;
    idle = false;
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
    if (running && batteryMode(preferences) === "automatic") {
      stopBattery ??= watchBattery((value) => {
        if (onBattery === value) return;
        onBattery = value;
        reschedule();
      });
    } else {
      stopBattery?.();
      stopBattery = undefined;
      onBattery = false;
    }
    if (running && (preview || preferences.typing)) {
      typingWake ??= createTypingWake(workspace!);
    } else {
      typingWake?.dispose();
      typingWake = undefined;
    }
  }

  function syncScene() {
    const selected = getRippleLiveScene();
    const sceneChanged = scene.id !== selected;
    scene.select(selected, time, running);
    const next = readRippleLiveSettings();
    const timingChanged =
      next.battery !== preferences.battery ||
      next.adaptive !== preferences.adaptive ||
      next.idleFps !== preferences.idleFps ||
      next.idleSeconds !== preferences.idleSeconds;
    if (preview && (sceneChanged || timingChanged || next.intensity !== preferences.intensity))
      wake();
    preferences = next;
    if (timingChanged) reschedule();
    appearance();
    syncWorkspaceEffects();
    sync();
  }

  function sync() {
    if (
      !renderer ||
      document.hidden ||
      !visible ||
      (!preview && previewCount > 0) ||
      preferences.intensity === 0 ||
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

  const visibility = preview
    ? new IntersectionObserver((entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        sync();
      })
    : null;
  visibility?.observe(layer);
  // oxlint-disable-next-line t3code/no-raw-resize-observer -- imperative canvas sizing.
  const observer = new ResizeObserver(resize);
  observer.observe(layer);
  canvas.addEventListener("webglcontextlost", contextLost);
  canvas.addEventListener("webglcontextrestored", contextRestored);
  document.addEventListener("visibilitychange", sync);
  motion.addEventListener("change", sync);
  workspace.addEventListener("wheel", wake, PASSIVE_CAPTURE);
  workspace.addEventListener("input", wake, PASSIVE_CAPTURE);
  workspace.addEventListener("keydown", wake, PASSIVE_CAPTURE);
  workspace.addEventListener("pointerdown", wake, PASSIVE_CAPTURE);
  if (preview) {
    previewCount++;
    for (const refresh of backgrounds) refresh();
  } else backgrounds.add(sync);
  const unsubscribeReactive = subscribeRipplePointerMode(syncPointerInputs);
  const unsubscribeScene = subscribeToRippleLiveScene(syncScene);
  sync();

  return () => {
    clearTimeout(resizeTimer);
    workspace.removeEventListener("wheel", wake, true);
    workspace.removeEventListener("input", wake, true);
    workspace.removeEventListener("keydown", wake, true);
    workspace.removeEventListener("pointerdown", wake, true);
    if (!preview) workspace.style.removeProperty("--workspace-tint");
    layer.style.removeProperty("--ripple-strength");
    unsubscribeReactive();
    unsubscribeScene();
    stop();
    if (preview) {
      previewCount--;
      for (const refresh of backgrounds) refresh();
    } else backgrounds.delete(sync);
    visibility?.disconnect();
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
