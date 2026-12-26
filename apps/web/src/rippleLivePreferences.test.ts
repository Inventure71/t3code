import { afterEach, expect, it, vi } from "vite-plus/test";

import {
  DEFAULT_RIPPLE_SWITCH_MINUTES,
  readRipplePointerMode,
  readRippleSettings,
  RIPPLE_ROTATION_STORAGE_KEY,
} from "./customAppearancePreferences";
import {
  getNextRippleLiveSwitch,
  getRippleLiveScene,
  readRippleLiveSettings,
  rotationScenes,
  selectRippleLiveScene,
  subscribeToRippleLiveScene,
} from "./rippleLivePreferences";
import {
  LIBRARY_SCENES,
  ART_SCENES,
  RIPPLE_SCENES,
  rippleDailyOrder,
  rippleSlot,
} from "./rippleRotation";

function setup() {
  vi.useFakeTimers();
  const values = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), {
    localStorage: { getItem: (key: string) => values.get(key) ?? null },
  });
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", new EventTarget());
  return {
    browser,
    values,
    save(automatic: boolean, selection: ReturnType<typeof selectRippleLiveScene>) {
      const key = "t3code:ripple-live-scenes";
      values.set(key, JSON.stringify({ automatic, selection, bubbles: false }));
      browser.dispatchEvent(Object.assign(new Event("storage"), { key }));
    },
  };
}

function scheduled(now: Date) {
  const { day, slot } = rippleSlot(now, DEFAULT_RIPPLE_SWITCH_MINUTES);
  return rippleDailyOrder(day)[slot];
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps a manual scene through focus checks and drops it at the next scheduled switch", () => {
  const t = setup();
  const first = new Date(2026, 11, 8, 17, 59, 57);
  const next = new Date(2026, 11, 8, 18, 0);
  vi.setSystemTime(first);
  const manual = RIPPLE_SCENES.find(
    (scene) => scene !== scheduled(first) && scene !== scheduled(next),
  )!;
  const selection = selectRippleLiveScene(manual);
  const observed: string[] = [];
  const unsubscribe = subscribeToRippleLiveScene(() => observed.push(getRippleLiveScene()));
  try {
    t.save(true, selection);
    expect(observed.at(-1)).toBe(manual);
    t.browser.dispatchEvent(new Event("focus"));
    vi.advanceTimersByTime(2999);
    expect(getRippleLiveScene()).toBe(manual);
    vi.advanceTimersByTime(1);
    expect(observed.at(-1)).toBe(scheduled(next));

    t.save(false, selection);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(getRippleLiveScene()).toBe(manual);
  } finally {
    unsubscribe();
  }
});

it("expires an override when the first slot of a new day starts", () => {
  const t = setup();
  const first = new Date(2026, 11, 8, 23, 59, 59);
  const next = new Date(2026, 11, 9);
  vi.setSystemTime(first);
  const manual = RIPPLE_SCENES.find((scene) => scene !== scheduled(next))!;
  t.save(true, selectRippleLiveScene(manual));
  expect(getRippleLiveScene()).toBe(manual);
  vi.setSystemTime(next);
  expect(getRippleLiveScene()).toBe(scheduled(next));
});

it("keeps legacy switch times and shows the next switch only in automatic mode", () => {
  const t = setup();
  const switchMinutes = [90, 420, 600, 780, 960, 1080, 1200, 1320];
  t.values.set(RIPPLE_ROTATION_STORAGE_KEY, JSON.stringify({ enabled: false, switchMinutes }));
  const now = new Date(2026, 11, 8, 0, 45);
  expect(readRippleSettings().switchMinutes).toEqual(switchMinutes);
  expect(getNextRippleLiveSwitch(now)).toBe(new Date(2026, 11, 8, 1, 30).getTime());
  t.save(false, selectRippleLiveScene("line", now));
  expect(getNextRippleLiveSwitch(now)).toBeNull();
});

it("keeps an existing scene and bubble preference when typing reactions are unset", () => {
  const t = setup();
  const selection = selectRippleLiveScene("shore");
  t.values.set(
    "t3code:ripple-live-scenes",
    JSON.stringify({ automatic: false, bubbles: true, selection }),
  );
  expect(readRippleLiveSettings()).toEqual({
    automatic: false,
    bubbles: true,
    selection,
    typing: false,
  });
});

it("preserves the former pointer switch in the new pointer mode", () => {
  const { values } = setup();
  expect(readRipplePointerMode()).toBe("hover-click-drag");
  values.set("t3code:ripple-live-reactive", "false");
  expect(readRipplePointerMode()).toBe("off");
  values.set("t3code:ripple-live-reactive", "true");
  expect(readRipplePointerMode()).toBe("hover-click-drag");
  values.set("t3code:ripple-live-reactive", '"click-drag"');
  expect(readRipplePointerMode()).toBe("click-drag");
});

it("keeps skipped scenes out of both rotation modes and honors manual choices", () => {
  const t = setup();
  const selection = selectRippleLiveScene("dunes");
  const live = {
    selection,
    automatic: true,
    bubbles: true,
    typing: false,
    favorites: ["lava-lamp", "rain", "dunes"],
    excluded: ["dunes"],
  } as const;
  expect(rotationScenes(live)).not.toContain("dunes");
  expect(Object.values(LIBRARY_SCENES).slice(1).flat().sort()).toEqual([...RIPPLE_SCENES].sort());
  expect(rotationScenes({ ...live, library: "art" })).toEqual(ART_SCENES);
  expect(
    rotationScenes({
      ...live,
      library: "art",
      favoritesOnly: true,
      favorites: ["rain", "paper-gates"],
    }),
  ).toEqual(["paper-gates"]);
  const pool = rotationScenes({ ...live, favoritesOnly: true });
  expect(pool).toEqual(["rain", "lava-lamp"]);
  expect(rippleDailyOrder(20261212, pool)).toEqual([...pool, ...pool, ...pool, ...pool]);
  t.values.set("t3code:ripple-live-scenes", JSON.stringify({ ...live, favoritesOnly: true }));
  expect(getRippleLiveScene()).toBe("dunes");
});

it("keeps eight daily switches while cycling through all scenes", () => {
  const start = Date.UTC(2026, 11, 1) / 86_400_000;
  const count = RIPPLE_SCENES.length;
  const block = start + ((count - (start % count)) % count);
  const days = Array.from({ length: count * 2 }, (_, offset) => {
    const date = new Date((block + offset) * 86_400_000);
    return rippleDailyOrder(
      date.getUTCFullYear() * 10_000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate(),
    );
  });
  for (const day of days) {
    expect(day).toHaveLength(DEFAULT_RIPPLE_SWITCH_MINUTES.length);
  }
  const slots = days.flat();
  expect(slots.some((scene, index) => scene === slots[index - 1])).toBe(false);
  for (let i = 0; i < slots.length; i += RIPPLE_SCENES.length) {
    expect(new Set(slots.slice(i, i + RIPPLE_SCENES.length))).toEqual(new Set(RIPPLE_SCENES));
  }
});
