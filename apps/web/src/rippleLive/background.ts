import { readRipplePointerMode, subscribeRipplePointerMode } from "../customAppearancePreferences";
import {
  type RipplePreferences,
  batteryMode,
  DEFAULT_BATTERY_THRESHOLD,
  motionRates,
  NORMAL_FPS,
  DEFAULT_IDLE_SECONDS,
  getRippleLiveScene,
  readRippleLiveSettings,
  subscribeToRippleLiveScene,
} from "../rippleLivePreferences";
import { LIBRARY_SCENES } from "../rippleRotation";
import { readPower, subscribePower } from "./battery";
import { createRippleGrid } from "./grid";
import { createRippleScene, PALETTES } from "./scene";
import type { RipplePointer } from "./scenes/types";
import { createGlyphAtlas, createRenderer } from "./renderer";
import { createSurfaceEdges } from "./surfaceEdges";
import { createTypingWake } from "./typingWake";

const EVENT_DELAYS = {
  demo: [12, 22],
  normal: [120, 480],
  rare: [600, 1200],
} as const;
const SCROLL_FACTOR = { off: 0, subtle: 0.5, normal: 1, strong: 1.75 } as const;

function nextEvent(settings: RipplePreferences) {
  if (settings.events === false) return Infinity;
  const [min, max] = EVENT_DELAYS[settings.eventFrequency ?? "normal"];
  return min + Math.random() * (max - min);
}

const FRAME_MS = 1000 / NORMAL_FPS;
const RESIZE_SETTLE_MS = 120;
const MAX_POINTER_SPEED = 1600;
/** A sliver left beside a wide right panel is not worth animating. */
const MIN_STAGE_WIDTH = 96;
// The settings preview owns the simulation while the chat is behind its dialog.
let previewCount = 0;
const backgrounds = new Set<() => void>();
const PASSIVE_CAPTURE = { passive: true, capture: true } as const;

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
  const initial = getRippleLiveScene();
  let fine = LIBRARY_SCENES.art.includes(initial);
  let grid = createRippleGrid(bounds.width, bounds.height, fine);
  fitCanvas();
  const scene = createRippleScene(initial, grid);
  let typingWake: ReturnType<typeof createTypingWake> | undefined;
  let preferences = readRippleLiveSettings();
  let lastInput = performance.now();
  let idle = false;
  let rates = motionRates(preferences);
  let rate = rates.normal;
  let saving = false;
  let stopBattery: (() => void) | undefined;

  function updateRate() {
    const next = idle || saving ? rates.reduced : rates.normal;
    if (rate === next) return;
    rate = next;
    if (!running || timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    deadline = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function updatePower() {
    const mode = batteryMode(preferences);
    const power = readPower();
    const low =
      power?.percent != null &&
      power.percent <= (preferences.batteryThreshold ?? DEFAULT_BATTERY_THRESHOLD);
    saving =
      mode === "always" ||
      (power?.pluggedIn === false && (mode === "automatic" || (mode === "low" && low)));
    updateRate();
  }

  function updateIdle(now: number) {
    const next =
      !!preferences.adaptive &&
      now - lastInput >= (preferences.idleSeconds ?? DEFAULT_IDLE_SECONDS) * 1000;
    if (idle === next) return;
    idle = next;
    updateRate();
  }

  function wake() {
    lastInput = performance.now();
    if (idle) updateIdle(lastInput);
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
  let delay = nextEvent(preferences);
  let eventAge = 99;
  function wheel(event: WheelEvent) {
    wake();
    if (!running || event.ctrlKey || event.metaKey || preferences.scrollResponse === "off") return;
    if (!locate(event.clientX, event.clientY, wheelPoint)) return;
    const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const pixels = delta * (event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? bounds.height : 1);
    scene.scroll((pixels / 126) * SCROLL_FACTOR[preferences.scrollResponse ?? "normal"]);
  }
  const wheelPoint = { x: 0, y: 0 };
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
      eventAge,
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
    // Use visible playback seconds even when battery saving slows the physics.
    const elapsed =
      lastFrame === undefined ? 0 : Math.min(1.1, Math.max(0, now - lastFrame) / 1000);
    const dt = Math.min(elapsed, (FRAME_MS * 2) / 1000);
    delay -= elapsed;
    eventAge = Math.min(99, eventAge + elapsed);
    if (delay <= 0) {
      eventAge = 0;
      delay = nextEvent(preferences);
    }
    // Cap each simulation step so the scene slows down with the frame rate.
    time += rate < NORMAL_FPS ? Math.min(dt, FRAME_MS / 1000) : dt;
    lastFrame = now;
    if (pointerListeners) trackPointer(dt);
    const typing = typingWake?.sample();
    if (typing && locate(typing.x, typing.y, typing))
      scene.type(typing.x, typing.y, typing.strength);
    paint();
    if (!running) return;
    updateIdle(now);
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
    const mode = batteryMode(preferences);
    if (running && (mode === "automatic" || mode === "low")) {
      stopBattery ??= subscribePower(updatePower);
    } else {
      stopBattery?.();
      stopBattery = undefined;
    }
    if (running) updatePower();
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
    const nextFine = LIBRARY_SCENES.art.includes(selected);
    if (fine !== nextFine) {
      fine = nextFine;
      leave();
      press.pending = false;
      grid = createRippleGrid(bounds.width, bounds.height, fine);
      scene.resize(grid, running, true);
    }
    scene.select(selected, time, running);
    const next = readRippleLiveSettings();
    const nextRates = motionRates(next);
    if (
      sceneChanged ||
      next.events !== preferences.events ||
      next.eventFrequency !== preferences.eventFrequency
    ) {
      delay = nextEvent(next);
      eventAge = 99;
    }
    if (next.scrollResponse === "off" && preferences.scrollResponse !== "off") scene.stopScroll();
    if (
      preview &&
      (sceneChanged ||
        nextRates.normal !== rates.normal ||
        nextRates.reduced !== rates.reduced ||
        next.intensity !== preferences.intensity ||
        next.adaptive !== preferences.adaptive ||
        next.idleSeconds !== preferences.idleSeconds)
    )
      wake();
    preferences = next;
    rates = nextRates;
    updateIdle(performance.now());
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
      preferences.intensity === 0
    ) {
      stop();
      edges.suspend();
      return;
    }
    if (edges.resume()) {
      restage();
      return;
    }
    if (resizeTimer !== undefined || !bounds.width || !bounds.height) {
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
        grid = createRippleGrid(next.width, next.height, fine);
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
    sync();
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
  workspace.addEventListener("wheel", wheel, PASSIVE_CAPTURE);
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
    workspace.removeEventListener("wheel", wheel, true);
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
