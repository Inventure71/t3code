import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { useSyncExternalStore } from "react";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "./hooks/useLocalStorage";

const FORMATTER_KEY = "t3code:custom-formatter";
const RIPPLE_LIVE_REACTIVE_KEY = "t3code:ripple-live-reactive";
export const RIPPLE_ROTATION_STORAGE_KEY = "t3code:ripple-rotation";

const FormatterAppearance = Schema.Literals(["off", "colors", "highlights"]);
type FormatterAppearance = typeof FormatterAppearance.Type;

export const DEFAULT_RIPPLE_SWITCH_MINUTES = [0, 420, 600, 780, 960, 1080, 1200, 1320] as const;
const RippleSettings = Schema.Struct({
  switchMinutes: Schema.Array(
    Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1439 })),
  ).check(
    Schema.makeFilter(
      (times) =>
        times.length === DEFAULT_RIPPLE_SWITCH_MINUTES.length &&
        times.every((minute, index) => index === 0 || minute > times[index - 1]!),
    ),
  ),
});
const DEFAULT_RIPPLE_SETTINGS: typeof RippleSettings.Type = {
  switchMinutes: DEFAULT_RIPPLE_SWITCH_MINUTES,
};

export function readFormatterAppearance(): FormatterAppearance {
  return readLocalStorageValue(FORMATTER_KEY, "colors", FormatterAppearance);
}
export const subscribeFormatter = (onChange: () => void) =>
  subscribeLocalStorageKey(FORMATTER_KEY, onChange);
const noSubscription = () => () => {};
const formatterOff = () => "off" as const;

function useMessageFormatterAppearance(active: boolean): FormatterAppearance {
  const snapshot = active ? readFormatterAppearance : formatterOff;
  return useSyncExternalStore(active ? subscribeFormatter : noSubscription, snapshot, formatterOff);
}

export function useFormatterSettings() {
  return useLocalStorage(FORMATTER_KEY, "colors", FormatterAppearance);
}

const RipplePointerMode = Schema.Literals(["off", "click-drag", "hover-click-drag"]);
export type RipplePointerMode = typeof RipplePointerMode.Type;
export const DEFAULT_RIPPLE_POINTER_MODE: RipplePointerMode = "hover-click-drag";

const StoredRipplePointerMode = Schema.Union([RipplePointerMode, Schema.Boolean]).pipe(
  Schema.decodeTo(
    RipplePointerMode,
    SchemaTransformation.transform({
      decode: (stored) =>
        typeof stored === "boolean" ? (stored ? DEFAULT_RIPPLE_POINTER_MODE : "off") : stored,
      encode: (mode) => mode,
    }),
  ),
);

export function readRipplePointerMode() {
  return readLocalStorageValue(
    RIPPLE_LIVE_REACTIVE_KEY,
    DEFAULT_RIPPLE_POINTER_MODE,
    StoredRipplePointerMode,
  );
}

export function subscribeRipplePointerMode(onChange: () => void) {
  return subscribeLocalStorageKey(RIPPLE_LIVE_REACTIVE_KEY, onChange);
}

export function useRipplePointerMode() {
  return useLocalStorage(
    RIPPLE_LIVE_REACTIVE_KEY,
    DEFAULT_RIPPLE_POINTER_MODE,
    StoredRipplePointerMode,
  );
}

export function readRippleSettings() {
  return readLocalStorageValue(
    RIPPLE_ROTATION_STORAGE_KEY,
    DEFAULT_RIPPLE_SETTINGS,
    RippleSettings,
  );
}

export function subscribeRippleSettings(onChange: () => void) {
  return subscribeLocalStorageKey(RIPPLE_ROTATION_STORAGE_KEY, onChange);
}

export function useRippleSettings() {
  return useLocalStorage(RIPPLE_ROTATION_STORAGE_KEY, DEFAULT_RIPPLE_SETTINGS, RippleSettings);
}

const READING_KEY = "t3code:gloss-reading";
const GlossReading = Schema.Struct({
  prompts: Schema.Literals(["inherit", "colors", "highlights", "off"]),
  density: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
});
export type GlossReading = typeof GlossReading.Type;
export const DEFAULT_GLOSS_READING: GlossReading = { prompts: "inherit", density: 100 };
export function useGlossReading() {
  return useLocalStorage(READING_KEY, DEFAULT_GLOSS_READING, GlossReading);
}
export function readGlossReading() {
  return readLocalStorageValue(READING_KEY, DEFAULT_GLOSS_READING, GlossReading);
}
const subscribeReading = (notify: () => void) => subscribeLocalStorageKey(READING_KEY, notify);
const readDensity = () => readGlossReading().density;
const readPrompts = () => readGlossReading().prompts;
const inherit = () => "inherit" as const;
const full = () => 100;

export function useMessageReading(active: boolean, prompt: boolean) {
  const appearance = useMessageFormatterAppearance(active);
  const mode = useSyncExternalStore(
    active && prompt ? subscribeReading : noSubscription,
    active && prompt ? readPrompts : inherit,
    inherit,
  );
  const density = useSyncExternalStore(
    active ? subscribeReading : noSubscription,
    active ? readDensity : full,
    full,
  );
  return { appearance: mode === "inherit" ? appearance : mode, density };
}
