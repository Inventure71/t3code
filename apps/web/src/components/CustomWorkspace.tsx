import { LimitObserver } from "./usage/QuotaForecast";
import { FocusTimer } from "./FocusTimer";
import { toastManager } from "./ui/toast";
import { useFocusExpiry } from "../customFocus";
import { lazy, Suspense, useEffect } from "react";
import { useAgentMap } from "./agentMapStore";
import { useGT } from "gt-react";
import { FocusIcon } from "lucide-react";
import { useCustomFrontendPreferences } from "../customFrontendPreferences";
import { nextAttention, toggleFocus, useFocusMode, useFocusSession } from "../customFocus";
import { Toggle } from "./ui/toggle";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { DeviceIdentitySync } from "./DeviceBadge";
import "./customWorkspace.css";

const AgentMap = lazy(() => import("./AgentMap"));

function AgentMapHost() {
  const open = useAgentMap((state) => state.open);
  return open ? (
    <Suspense fallback={null}>
      <AgentMap />
    </Suspense>
  ) : null;
}

export function FocusButton() {
  const gt = useGT();
  const active = useFocusMode();
  const locked = useFocusSession() > 0;
  const label = locked ? gt`Focus locked` : active ? gt`Exit Focus mode` : gt`Focus mode`;
  return (
    <>
      <SharedTooltipTrigger
        label={label + "  ⌘⌥F"}
        render={
          <Toggle
            size="sm"
            variant="ghost"
            aria-label={label}
            pressed={active}
            aria-keyshortcuts="Meta+Alt+F"
            onContextMenu={(event) => {
              event.preventDefault();
              event.currentTarget.parentElement
                ?.querySelector<HTMLButtonElement>("[data-focus-timer]")
                ?.click();
            }}
            onPressedChange={toggleFocus}
          />
        }
      >
        <FocusIcon aria-hidden="true" className={active ? "[&_circle]:fill-current" : undefined} />
      </SharedTooltipTrigger>
      <FocusTimer />
    </>
  );
}

export function CustomWorkspace() {
  const gt = useGT();
  useFocusExpiry(
    () => toastManager.add({ type: "success", title: gt`Focus timer finished` }),
    () => toastManager.add({ title: gt`Focus is locked until the timer ends` }),
  );
  const [prefs] = useCustomFrontendPreferences();
  const active = useFocusMode();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scope temporary visual overrides and keyboard handling to the mounted desktop workspace
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.customWorkspace = "";
    root.toggleAttribute("data-focus-dim", active && prefs.focusRipple);
    root.toggleAttribute("data-focus-reading", active && prefs.focusReading);
    let hold: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      if (hold === undefined) return;
      clearTimeout(hold);
      hold = undefined;
      root.removeAttribute("data-gloss-original");
    };
    const reveal = (e: KeyboardEvent) => {
      if (
        e.repeat ||
        e.isComposing ||
        e.defaultPrevented ||
        !["Control", "Meta", "Alt", "Shift"].includes(e.key)
      ) {
        clear();
        return;
      }
      const chord =
        (e.ctrlKey ? "⌃" : "") +
        (e.metaKey ? "⌘" : "") +
        (e.altKey ? "⌥" : "") +
        (e.shiftKey ? "⇧" : "");
      if (chord !== prefs.glossShortcut) {
        clear();
        return;
      }
      if (hold === undefined) {
        hold = setTimeout(() => root.toggleAttribute("data-gloss-original", true), 300);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      if (!e.altKey || !e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.code === "KeyF" || e.code === "KeyJ") {
        e.preventDefault();
        clear();
        if (e.code === "KeyF") toggleFocus();
        else nextAttention();
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keydown", reveal, true);
    window.addEventListener("keyup", clear, true);
    window.addEventListener("pointerdown", clear, true);
    window.addEventListener("compositionstart", clear, true);
    document.addEventListener("visibilitychange", clear);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keydown", reveal, true);
      window.removeEventListener("keyup", clear, true);
      window.removeEventListener("pointerdown", clear, true);
      window.removeEventListener("compositionstart", clear, true);
      document.removeEventListener("visibilitychange", clear);
      window.removeEventListener("blur", clear);
      clear();
      delete root.dataset.customWorkspace;
      root.removeAttribute("data-focus-dim");
      root.removeAttribute("data-focus-reading");
    };
  }, [active, prefs.focusReading, prefs.focusRipple, prefs.glossShortcut]);
  return (
    <>
      <DeviceIdentitySync />
      <LimitObserver />
      <AgentMapHost />
    </>
  );
}
