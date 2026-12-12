import { useSyncExternalStore } from "react";
import { isCustomMacFrontend } from "./customMacFrontend";

let enabled = false;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function toggleFocus() {
  if (!isCustomMacFrontend) return;
  enabled = !enabled;
  for (const listener of listeners) listener();
}
export function useFocusMode() {
  return useSyncExternalStore(
    subscribe,
    () => enabled,
    () => false,
  );
}
export const NEXT_ATTENTION = "t3code:next-attention";
export function nextAttention() {
  window.dispatchEvent(new Event(NEXT_ATTENTION));
}
