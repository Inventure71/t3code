import { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useSyncExternalStore } from "react";
import * as Schema from "effect/Schema";
import { isCustomDesktopFrontend } from "./customDesktopFrontend";
import { readCustomFrontendPreferences } from "./customFrontendPreferences";
import {
  readLocalStorageValue,
  useLocalStorage,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "./hooks/useLocalStorage";

export const macFocusKeys =
  typeof window !== "undefined" && window.desktopBridge?.getClientPlatform?.() === "darwin";
export const focusShortcut = macFocusKeys ? "⌘⌥F" : "Ctrl+Alt+F";
export const attentionShortcut = macFocusKeys ? "⌘⌥J" : "Ctrl+Alt+J";

const key = "t3code:focus-session:v1";
// Keep existing numeric Focus deadlines readable. Lockdown also pins a specific thread.
const Anchor = Schema.Struct({ ...ScopedThreadRef.fields, draftId: Schema.NullOr(Schema.String) });
export type LockTarget = typeof Anchor.Type;
const Session = Schema.Union([Schema.Int, Schema.Struct({ until: Schema.Int, target: Anchor })]);
const session = () => (isCustomDesktopFrontend ? readLocalStorageValue(key, 0, Session) : 0);
const deadline = (s: typeof Session.Type) => (typeof s === "number" ? s : s.until);
const read = () => deadline(session());
function save(until: number, target: LockTarget | null = null) {
  writeLocalStorageValue(key, until && target ? { until, target } : until, 0, Session);
}
export function useLockdown() {
  const [s] = useLocalStorage(key, 0, Session);
  return isCustomDesktopFrontend && typeof s !== "number" ? s.target : null;
}
export function blockDuringLockdown() {
  if (typeof session() === "number") return false;
  window.dispatchEvent(new Event("t3:lockdown-blocked"));
  return true;
}
const subscribe = (fn: () => void) => subscribeLocalStorageKey(key, fn);
export function useFocusSession() {
  return useSyncExternalStore(subscribe, read, () => 0);
}
export function useFocusMode() {
  return useFocusSession() !== 0;
}
export function startFocus(target: LockTarget | null, minutes?: number) {
  if (!isCustomDesktopFrontend) return;
  const existing = session();
  const now = Date.now();
  const current = deadline(existing);
  if (current > now) {
    if (minutes === undefined) return;
    target = typeof existing === "number" ? null : existing.target;
  }
  if (minutes === undefined) {
    save(-1, target);
    return;
  }
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return;
  save(Math.max(now, current) + minutes * 60000, target);
}
export function toggleFocus() {
  if (!isCustomDesktopFrontend) return;
  const current = read();
  if (current > Date.now()) {
    window.dispatchEvent(new Event("t3:focus-locked"));
    return;
  }
  const prefs = readCustomFrontendPreferences();
  if (!current && prefs.focusAutoLock) startFocus(null, prefs.focusMinutes);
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
      const stored = session();
      save(prefs.focusKeep ? -1 : 0, typeof stored === "number" ? null : stored.target);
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
