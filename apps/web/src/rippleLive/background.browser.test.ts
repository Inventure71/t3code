import { expect, it, vi } from "vite-plus/test";

import { fakeTimers } from "../../test/render";
import { startRippleLive } from "./background";
import type { RipplePointerMode } from "../customAppearancePreferences";
import type { RipplePointer } from "./scenes/types";

const click = vi.hoisted(() => vi.fn());
const sample = vi.hoisted(() =>
  vi.fn((_time: number, _pointer?: RipplePointer) => new Uint8Array(0)),
);
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Provides deterministic time for the canvas renderer.
vi.mock(import("./scene"), async (original) => ({
  ...(await original()),
  createRippleScene: (id) => ({
    id,
    click,
    sample,
    palette: new Float32Array(9),
    type() {},
    select() {},
    resize() {},
    pause() {},
  }),
}));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Runs the background renderer with the fixture theme.
vi.mock(import("./renderer"), () => ({
  createGlyphAtlas: () => document.createElement("canvas"),
  createRenderer: () => ({ draw() {}, dispose() {} }),
}));

it("passes only the allowed pointer input to the scene and never invents a click", () => {
  using _timers = fakeTimers();
  const workspace = document.createElement("div");
  workspace.innerHTML = '<div style="width: 320px; height: 220px"><canvas></canvas></div>';
  document.body.append(workspace);
  const canvas = workspace.querySelector("canvas")!;
  Object.defineProperty(canvas, "getContext", {
    value: () => ({ getExtension: () => null }),
  });
  const box = canvas.parentElement!.getBoundingClientRect();
  const key = "t3code:ripple-live-reactive";
  const previous = localStorage.getItem(key);

  function choose(mode: RipplePointerMode) {
    localStorage.setItem(key, JSON.stringify(mode));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }

  function pointer(type: string, x: number, buttons: number) {
    workspace.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerType: "mouse",
        clientX: box.left + x,
        clientY: box.top + 60,
        button: type === "pointermove" ? -1 : 0,
        buttons,
      }),
    );
  }

  const pointerSeen = () => {
    const pointer = sample.mock.lastCall?.[1];
    return pointer && { present: pointer.present, pressed: pointer.pressed, x: pointer.x };
  };

  choose("click-drag");
  const stop = startRippleLive(canvas);
  try {
    expect(stop).toBeTypeOf("function");
    pointer("pointermove", 25, 0);
    vi.advanceTimersByTime(140);
    expect(pointerSeen()).toMatchObject({ present: false });
    expect(click).not.toHaveBeenCalled();

    pointer("pointerdown", 25, 1);
    pointer("pointerup", 25, 0);
    vi.advanceTimersByTime(140);
    expect(click).toHaveBeenCalledExactlyOnceWith(25, 60);

    pointer("pointerdown", 25, 1);
    vi.advanceTimersByTime(140);
    pointer("pointermove", 85, 1);
    vi.advanceTimersByTime(140);
    expect(pointerSeen()).toEqual({ present: true, pressed: true, x: 85 });

    pointer("pointerup", 85, 0);
    pointer("pointermove", 40, 0);
    vi.advanceTimersByTime(140);
    expect(pointerSeen()).toMatchObject({ present: false });
    vi.advanceTimersByTime(12_000);
    expect(click).toHaveBeenCalledTimes(2);

    choose("off");
    pointer("pointerdown", 25, 1);
    pointer("pointermove", 85, 1);
    vi.advanceTimersByTime(140);
    expect(click).toHaveBeenCalledTimes(2);
    expect(pointerSeen()).toMatchObject({ present: false });

    choose("hover-click-drag");
    pointer("pointermove", 25, 0);
    vi.advanceTimersByTime(140);
    expect(pointerSeen()).toEqual({ present: true, pressed: false, x: 25 });
  } finally {
    stop?.();
    workspace.remove();
    if (previous !== null) localStorage.setItem(key, previous);
    else localStorage.removeItem(key);
  }
});

it("slows idle rendering, wakes on interaction, and stops at zero intensity", async () => {
  using _timers = fakeTimers();
  const el = document.createElement("div");
  el.innerHTML = '<div style="width: 320px; height: 220px"><canvas></canvas></div>';
  document.body.append(el);
  const canvas = el.querySelector("canvas")!;
  Object.defineProperty(canvas, "getContext", { value: () => ({ getExtension: () => null }) });
  const key = "t3code:ripple-live-scenes";
  const original = localStorage.getItem(key);
  const source = Object.assign(new EventTarget(), { charging: true, level: 0.4 });
  using _battery = vi
    .spyOn(navigator as Navigator & { getBattery: () => Promise<typeof source> }, "getBattery")
    .mockResolvedValue(source);
  function configure(
    intensity: number,
    battery: boolean | "always" | "never" | "automatic" | "low" | undefined,
    idleSeconds?: number,
    idleFps?: number,
    options: {
      normalFps?: number;
      reducedFps?: number;
      batteryThreshold?: number;
      adaptive?: boolean;
    } = {},
  ) {
    localStorage.setItem(
      key,
      JSON.stringify({
        automatic: false,
        selection: null,
        bubbles: false,
        adaptive: true,
        intensity,
        battery,
        idleSeconds,
        idleFps,
        ...options,
      }),
    );
    window.dispatchEvent(new StorageEvent("storage", { key }));
  }
  function frames() {
    const start = sample.mock.calls.length;
    vi.advanceTimersByTime(1000);
    return sample.mock.calls.length - start;
  }
  configure(100, false);
  const stop = startRippleLive(canvas);
  try {
    const active = frames();
    expect(active).toBeGreaterThan(20);
    vi.advanceTimersByTime(5000);
    const idle = frames();
    expect(idle).toBeGreaterThan(0);
    expect(idle).toBeLessThanOrEqual(11);
    el.dispatchEvent(new Event("input"));
    expect(frames()).toBeGreaterThan(20);
    configure(100, true);
    const battery = frames();
    expect(battery).toBeGreaterThanOrEqual(9);
    expect(battery).toBeLessThanOrEqual(11);
    configure(0, true);
    expect(frames()).toBe(0);
    configure(100, true);
    expect(frames()).toBeGreaterThan(0);
    configure(100, undefined, 2, 1);
    await Promise.resolve();
    el.dispatchEvent(new Event("input"));
    expect(frames()).toBeGreaterThan(20);
    source.charging = false;
    source.dispatchEvent(new Event("chargingchange"));
    expect(frames()).toBe(1);
    vi.advanceTimersByTime(180);
    expect(frames()).toBe(1);
    source.charging = true;
    source.dispatchEvent(new Event("chargingchange"));
    expect(frames()).toBe(1);
    const beforeWake = sample.mock.calls.length;
    el.dispatchEvent(new Event("wheel"));
    vi.advanceTimersByTime(40);
    expect(sample.mock.calls.length).toBeGreaterThan(beforeWake);
    expect(frames()).toBeGreaterThan(20);
    configure(100, "always", 3, 16);
    el.dispatchEvent(new Event("input"));
    expect(frames()).toBeGreaterThanOrEqual(15);
    vi.advanceTimersByTime(3000);
    expect(frames()).toBeGreaterThanOrEqual(15);
    configure(100, "never", 3, 16);
    const sceneTime = sample.mock.calls.at(-1)![0];
    const idleFrames = frames();
    expect(idleFrames).toBeGreaterThanOrEqual(15);
    expect(sample.mock.calls.at(-1)![0] - sceneTime).toBeCloseTo(idleFrames / 24, 1);
    el.dispatchEvent(new Event("keydown"));
    expect(frames()).toBeGreaterThan(20);

    const rates = { normalFps: 18, reducedFps: 4, adaptive: false };
    configure(100, "low", undefined, undefined, rates);
    await Promise.resolve();
    source.charging = false;
    source.dispatchEvent(new Event("chargingchange"));
    expect(frames()).toBeGreaterThanOrEqual(17);
    source.level = 0.2;
    source.dispatchEvent(new Event("levelchange"));
    expect(frames()).toBe(4);
    el.dispatchEvent(new Event("input"));
    expect(frames()).toBe(4);
    configure(100, "low", undefined, undefined, { ...rates, batteryThreshold: 15 });
    expect(frames()).toBeGreaterThanOrEqual(17);
    source.level = 0.14;
    source.dispatchEvent(new Event("levelchange"));
    expect(frames()).toBe(4);
    source.charging = true;
    source.dispatchEvent(new Event("chargingchange"));
    expect(frames()).toBeGreaterThanOrEqual(17);
  } finally {
    stop?.();
    el.remove();
    if (original === null) localStorage.removeItem(key);
    else localStorage.setItem(key, original);
  }
});
