import { useEffect, useSyncExternalStore } from "react";
import * as Schema from "effect/Schema";
import { isCustomMacFrontend } from "./customMacFrontend";
import { readCustomFrontendPreferences } from "./customFrontendPreferences";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "./hooks/useLocalStorage";

const key = "t3code:focus-session:v1";
// Zero is off, -1 is ordinary Focus, positive values are absolute lock deadlines.
const read = () => (isCustomMacFrontend ? readLocalStorageValue(key, 0, Schema.Int) : 0);
const save = (value: number) => writeLocalStorageValue(key, value, 0, Schema.Int);
const subscribe = (fn: () => void) => subscribeLocalStorageKey(key, fn);
export function useFocusSession() {
  return useSyncExternalStore(subscribe, read, () => 0);
}
export function useFocusMode() {
  return useFocusSession() !== 0;
}
export function lockFocus(minutes: number) {
  if (!isCustomMacFrontend || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
  const now = Date.now();
  save(Math.max(now, read()) + minutes * 60000);
}
export function toggleFocus() {
  if (!isCustomMacFrontend) return;
  const current = read();
  if (current > Date.now()) {
    window.dispatchEvent(new Event("t3:focus-locked"));
    return;
  }
  const prefs = readCustomFrontendPreferences();
  if (!current && prefs.focusAutoLock) lockFocus(prefs.focusMinutes);
  else save(current ? 0 : -1);
}
export function emergencyUnlock(until: number) {
  if (until > 0 && read() === until && readCustomFrontendPreferences().focusEmergency) save(0);
}
export function useFocusExpiry(onEnd: () => void, onBlocked: () => void) {
  const until = useFocusSession();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconcile the persisted deadline after sleep, relaunch and changes from other windows
  useEffect(() => {
    if (until <= 0) return;
    let timer: ReturnType<typeof setTimeout>;
    function check() {
      clearTimeout(timer);
      if (read() !== until) return;
      const remaining = until - Date.now();
      if (remaining > 0) {
        timer = setTimeout(check, Math.min(remaining, 2147483647));
        return;
      }
      const prefs = readCustomFrontendPreferences();
      save(prefs.focusKeep ? -1 : 0);
      if (prefs.focusNotify) onEnd();
    }
    check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("t3:focus-locked", onBlocked);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("t3:focus-locked", onBlocked);
    };
  }, [until, onEnd, onBlocked]);
}
export const NEXT_ATTENTION = "t3code:next-attention";
export function nextAttention() {
  window.dispatchEvent(new Event(NEXT_ATTENTION));
}
