import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { readRippleSettings, subscribeRippleSettings } from "./customAppearancePreferences";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "./hooks/useLocalStorage";
import { RIPPLE_SCENES, rippleDailyOrder, rippleSlot, type RippleSceneId } from "./rippleRotation";

const STORAGE_KEY = "t3code:ripple-live-scenes";
const CLOCK_CHECK_MS = 30_000;
const RippleLiveSettings = Schema.Struct({
  automatic: Schema.Boolean,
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

let dailyOrder: { day: number; scenes: ReturnType<typeof rippleDailyOrder> } | undefined;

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
  const { automatic, selection } = readRippleLiveSettings();
  if (!automatic) return selection?.scene ?? "line";

  const { day, key, slot } = rippleSlot(now, readRippleSettings().switchMinutes);
  if (selection?.slot === key) return selection.scene;
  if (dailyOrder?.day !== day) dailyOrder = { day, scenes: rippleDailyOrder(day) };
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
  if (!readRippleLiveSettings().automatic) return null;
  return now.getTime() + rippleSlot(now, readRippleSettings().switchMinutes).refreshInMs;
}
