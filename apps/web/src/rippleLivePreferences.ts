import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { readRippleSettings, subscribeRippleSettings } from "./customAppearancePreferences";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "./hooks/useLocalStorage";
import {
  LIBRARIES,
  LIBRARY_SCENES,
  RIPPLE_SCENES,
  rippleDailyOrder,
  rippleSlot,
  type RippleSceneId,
} from "./rippleRotation";

const STORAGE_KEY = "t3code:ripple-live-scenes";
const CLOCK_CHECK_MS = 30_000;
export const BATTERY_MODES = ["automatic", "low", "always", "never"] as const;
export const DEFAULT_IDLE_SECONDS = 5;
export const NORMAL_FPS = 24;
export const DEFAULT_BATTERY_THRESHOLD = 20;
export const EVENT_FREQUENCIES = ["demo", "normal", "rare"] as const;
export const SCROLL_RESPONSES = ["off", "subtle", "normal", "strong"] as const;
const RippleLiveSettings = Schema.Struct({
  events: Schema.optionalKey(Schema.Boolean),
  eventFrequency: Schema.optionalKey(Schema.Literals(EVENT_FREQUENCIES)),
  scrollResponse: Schema.optionalKey(Schema.Literals(SCROLL_RESPONSES)),
  automatic: Schema.Boolean,
  library: Schema.optionalKey(Schema.Literals(LIBRARIES)),
  favorites: Schema.optionalKey(Schema.Array(Schema.Literals(RIPPLE_SCENES))),
  excluded: Schema.optionalKey(Schema.Array(Schema.Literals(RIPPLE_SCENES))),
  favoritesOnly: Schema.optionalKey(Schema.Boolean),
  intensity: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 150 }))),
  adaptive: Schema.optionalKey(Schema.Boolean),
  battery: Schema.optionalKey(Schema.Union([Schema.Literals(BATTERY_MODES), Schema.Boolean])),
  idleSeconds: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 120 }))),
  batteryThreshold: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
  ),
  normalFps: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: NORMAL_FPS })),
  ),
  reducedFps: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: NORMAL_FPS - 1 })),
  ),
  idleFps: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  bubbles: Schema.Boolean,
  typing: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  selection: Schema.NullOr(
    Schema.Struct({
      scene: Schema.Literals(RIPPLE_SCENES),
      slot: Schema.Int,
    }),
  ),
});
export const DEFAULT_RIPPLE_LIVE_SETTINGS: typeof RippleLiveSettings.Type = {
  automatic: true,
  bubbles: false,
  typing: false,
  selection: null,
};

export type RipplePreferences = typeof RippleLiveSettings.Type;
export function batteryMode(settings: RipplePreferences) {
  const { battery } = settings;
  return typeof battery === "boolean" ? (battery ? "always" : "never") : (battery ?? "automatic");
}

export function motionRates(settings: RipplePreferences) {
  const normal = settings.normalFps ?? NORMAL_FPS;
  const reduced = Math.min(normal - 1, settings.reducedFps ?? settings.idleFps ?? 10);
  return { normal, reduced };
}

export function rotationScenes(settings: RipplePreferences) {
  const pool = LIBRARY_SCENES[settings.library ?? "all"];
  const included = pool.filter((id) => !settings.excluded?.includes(id));
  const favorites = included.filter((id) => settings.favorites?.includes(id));
  if (settings.favoritesOnly && favorites.length) return favorites;
  return included.length ? included : pool;
}
let dailyOrder:
  | { key: string; day: number; scenes: ReturnType<typeof rippleDailyOrder> }
  | undefined;

export function readRippleLiveSettings() {
  return readLocalStorageValue(STORAGE_KEY, DEFAULT_RIPPLE_LIVE_SETTINGS, RippleLiveSettings);
}

export function useRippleLiveSettings() {
  return useLocalStorage(STORAGE_KEY, DEFAULT_RIPPLE_LIVE_SETTINGS, RippleLiveSettings);
}

export function selectRippleLiveScene(scene: RippleSceneId, now = new Date()) {
  return { scene, slot: rippleSlot(now, readRippleSettings().switchMinutes).key };
}

export function getRippleLiveScene(now = new Date()): RippleSceneId {
  const settings = readRippleLiveSettings();
  const { automatic, selection } = settings;
  if (!automatic) return selection?.scene ?? "line";

  const { day, key, slot } = rippleSlot(now, readRippleSettings().switchMinutes);
  if (selection?.slot === key) return selection.scene;
  const pool = rotationScenes(settings);
  const poolKey = pool.join(",");
  if (dailyOrder?.day !== day || dailyOrder.key !== poolKey)
    dailyOrder = { key: poolKey, day, scenes: rippleDailyOrder(day, pool) };
  return dailyOrder.scenes[slot]!;
}

export function subscribeToRippleLiveScene(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    clearTimeout(timer);
    onChange();
    if (readRippleLiveSettings().automatic) {
      const { refreshInMs } = rippleSlot(new Date(), readRippleSettings().switchMinutes);
      timer = setTimeout(refresh, Math.max(100, Math.min(refreshInMs, CLOCK_CHECK_MS)));
    }
  };
  const unsubscribe = subscribeLocalStorageKey(STORAGE_KEY, refresh);
  const unsubscribeSchedule = subscribeRippleSettings(refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", refresh);
  refresh();
  return () => {
    clearTimeout(timer);
    unsubscribe();
    unsubscribeSchedule();
    window.removeEventListener("focus", refresh);
    window.removeEventListener("pageshow", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

export function getNextRippleLiveSwitch(now = new Date()): number | null {
  const settings = readRippleLiveSettings();
  if (!settings.automatic) return null;
  const pool = rotationScenes(settings);
  if (pool.length === 1 && pool[0] === getRippleLiveScene(now)) return null;
  return now.getTime() + rippleSlot(now, readRippleSettings().switchMinutes).refreshInMs;
}
