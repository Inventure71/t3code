import { useEffect } from "react";
import { useGT } from "gt-react";
import { FocusIcon } from "lucide-react";
import { useCustomFrontendPreferences } from "../customFrontendPreferences";
import { nextAttention, toggleFocus, useFocusMode } from "../customFocus";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import "./customWorkspace.css";

export function FocusButton() {
  const gt = useGT();
  const active = useFocusMode();
  const label = active ? gt`Exit Focus mode` : gt`Focus mode`;
  return (
    <SharedTooltipTrigger
      label={label + "  ⌘⌥F"}
      render={
        <Button
          size="icon-sm"
          variant={active ? "secondary" : "ghost-muted"}
          aria-label={label}
          aria-pressed={active}
          aria-keyshortcuts="Meta+Alt+F"
          onClick={toggleFocus}
        />
      }
    >
      <FocusIcon aria-hidden="true" />
    </SharedTooltipTrigger>
  );
}

export function CustomWorkspace() {
  const [prefs] = useCustomFrontendPreferences();
  const active = useFocusMode();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scope temporary visual overrides and keyboard handling to the mounted desktop workspace
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.customWorkspace = "";
    root.toggleAttribute("data-focus-dim", active && prefs.focusRipple);
    root.toggleAttribute("data-focus-reading", active && prefs.focusReading);
    const clear = () => root.removeAttribute("data-gloss-original");
    const key = (e: KeyboardEvent) => {
      if (e.key === "Alt" && e.type === "keyup") clear();
      if (e.type !== "keydown" || e.defaultPrevented || e.isComposing || e.repeat) return;
      if (e.key === "Alt" && !e.metaKey && !e.ctrlKey)
        root.toggleAttribute("data-gloss-original", true);
      if (!e.altKey || !e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.code === "KeyF" || e.code === "KeyJ") {
        e.preventDefault();
        clear();
        if (e.code === "KeyF") toggleFocus();
        else nextAttention();
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      window.removeEventListener("blur", clear);
      clear();
      delete root.dataset.customWorkspace;
      root.removeAttribute("data-focus-dim");
      root.removeAttribute("data-focus-reading");
    };
  }, [active, prefs.focusReading, prefs.focusRipple]);
  return null;
}
