import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as Schema from "effect/Schema";
import { create } from "zustand";
import { isCustomDesktopFrontend } from "./customDesktopFrontend";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "./hooks/useLocalStorage";

const STORAGE_KEY = "t3code:custom-device-identity";
export const DEVICE_COLORS = [
  "neutral",
  "red",
  "teal",
  "violet",
  "amber",
  "blue",
  "pink",
  "green",
  "orange",
  "cyan",
  "fuchsia",
] as const;
export type DeviceColor = (typeof DEVICE_COLORS)[number];
const Color = Schema.Literals(DEVICE_COLORS);
const Preferences = Schema.Struct({
  useNicknames: Schema.Boolean,
  assignments: Schema.Record(
    Schema.String,
    Schema.Struct({
      nickname: Schema.String.check(Schema.isPattern(/^[A-Z]{1,3}$/)),
    }),
  ),
  colors: Schema.Record(Schema.String, Color),
});

export type DeviceIdentityPreferences = typeof Preferences.Type;
export const DEFAULT_DEVICE_IDENTITY: DeviceIdentityPreferences = {
  useNicknames: true,
  assignments: {},
  colors: {},
};

interface Device {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function* nicknameCandidates(label: string) {
  const words: readonly string[] =
    label
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toUpperCase()
      .replace(/[’']S\b/g, "")
      .match(/[A-Z]+/g) ?? [];
  const firstWord = words[0] ?? "";
  const macBook = words.indexOf("MACBOOK");
  if (macBook !== -1) {
    yield "MAC";
    yield ("MB" + (words[macBook + 1]?.[0] ?? "")).slice(0, 3);
  } else if (words.some((word, index) => word === "MAC" && words[index + 1] === "MINI")) {
    yield "MIN";
  }
  yield firstWord.slice(0, 3);
  yield words
    .map((word) => word[0])
    .join("")
    .slice(0, 3);
  yield words.join("").slice(0, 3);
  const prefix = firstWord.slice(0, 2);
  if (prefix) {
    for (const letter of LETTERS) yield prefix + letter;
  }
  for (const first of LETTERS) {
    for (const second of LETTERS) {
      for (const third of LETTERS) yield first + second + third;
    }
  }
  for (const first of LETTERS) {
    for (const second of LETTERS) yield first + second;
    yield first;
  }
}

function findNickname(label: string, usedNames: ReadonlySet<string>) {
  for (const candidate of nicknameCandidates(label)) {
    if (candidate && !usedNames.has(candidate)) return candidate;
  }
}

export function assignDeviceIdentities(
  preferences: DeviceIdentityPreferences,
  devices: ReadonlyArray<Device>,
): DeviceIdentityPreferences {
  const pending = devices.filter(
    ({ environmentId }) => !Object.hasOwn(preferences.assignments, environmentId),
  );
  if (pending.length === 0) return preferences;

  const assignments = new Map(Object.entries(preferences.assignments));
  const usedNames = new Set(Object.values(preferences.assignments).map(({ nickname }) => nickname));
  for (const { environmentId, label } of pending) {
    if (assignments.has(environmentId)) continue;
    const nickname = findNickname(label, usedNames);
    if (nickname === undefined) continue;

    assignments.set(environmentId, { nickname });
    usedNames.add(nickname);
  }
  return { ...preferences, assignments: Object.fromEntries(assignments) };
}

function readDeviceIdentity() {
  return readLocalStorageValue(STORAGE_KEY, DEFAULT_DEVICE_IDENTITY, Preferences);
}

export const useDeviceIdentity = create<DeviceIdentityPreferences>(() =>
  isCustomDesktopFrontend ? readDeviceIdentity() : DEFAULT_DEVICE_IDENTITY,
);

function updateDeviceIdentity(
  update: (value: DeviceIdentityPreferences) => DeviceIdentityPreferences,
) {
  if (!isCustomDesktopFrontend) return;
  const current = readDeviceIdentity();
  const next = update(current);
  if (next !== current)
    writeLocalStorageValue(STORAGE_KEY, next, DEFAULT_DEVICE_IDENTITY, Preferences);
}

export function rememberDeviceIdentities(devices: ReadonlyArray<Device>) {
  updateDeviceIdentity((current) => assignDeviceIdentities(current, devices));
}

export function setUseDeviceNicknames(useNicknames: boolean) {
  updateDeviceIdentity((current) => ({ ...current, useNicknames }));
}

export function deviceIconColor(
  colors: DeviceIdentityPreferences["colors"],
  id: EnvironmentId,
): DeviceColor {
  return Object.hasOwn(colors, id) ? (colors[id] ?? "neutral") : "neutral";
}

export function setDeviceColor(environmentId: EnvironmentId, color: DeviceColor) {
  updateDeviceIdentity((current) => {
    if (color !== "neutral")
      return { ...current, colors: { ...current.colors, [environmentId]: color } };
    const colors = { ...current.colors };
    delete colors[environmentId];
    return { ...current, colors };
  });
}

export function resetDeviceIdentityPreferences() {
  updateDeviceIdentity((current) => ({
    ...DEFAULT_DEVICE_IDENTITY,
    assignments: current.assignments,
  }));
}

if (isCustomDesktopFrontend) {
  const unsubscribe = subscribeLocalStorageKey(STORAGE_KEY, () => {
    useDeviceIdentity.setState(readDeviceIdentity());
  });
  import.meta.hot?.dispose(unsubscribe);
}
