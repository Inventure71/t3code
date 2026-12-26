import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useComposerDraftStore } from "../composerDraftStore";
import { Toggle } from "./ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { useState, useEffect, useRef } from "react";
import { useGT } from "gt-react";
import { FocusIcon, ShieldIcon, TimerIcon } from "lucide-react";
import {
  useLockdown,
  useFocusSession,
  startFocus,
  toggleFocus,
  emergencyUnlock,
} from "../customFocus";
import { useCustomFrontendPreferences } from "../customFrontendPreferences";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverPopup } from "./ui/popover";

function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- update just this clock, independent of chat rendering
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <span className="font-mono tabular-nums">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}
function Emergency({ until }: { until: number }) {
  const gt = useGT();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cancel() {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }
  function start() {
    cancel();
    timer.current = setTimeout(() => emergencyUnlock(until), 15000);
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release a held emergency action on unmount or window blur
  useEffect(() => {
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
    };
  }, [cancel]);
  return (
    <Button
      variant="ghost-muted"
      size="sm"
      onPointerDown={(e) => {
        if (e.button === 0) start();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onBlur={cancel}
      onKeyDown={(e) => {
        if (!e.repeat && (e.key === " " || e.key === "Enter")) start();
      }}
      onKeyUp={cancel}
    >{gt`Hold 15 seconds to end Focus`}</Button>
  );
}
export function FocusButton({ thread }: { thread: ScopedThreadRef }) {
  const gt = useGT();
  const until = useFocusSession();
  const pinned = useLockdown();
  const [prefs] = useCustomFrontendPreferences();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const [strict, setStrict] = useState(false);
  const [value, setValue] = useState("");
  const minutes = Number(value);
  const timed = until > 0;
  const active = until !== 0;
  const label = pinned
    ? gt`Lockdown`
    : timed
      ? gt`Focus locked`
      : active
        ? gt`Exit Focus mode`
        : gt`Focus mode`;
  function show() {
    setStrict(!!pinned);
    setValue(String(prefs.focusMinutes));
    setOpen(true);
  }
  function apply(n?: number) {
    const target = strict
      ? (pinned ?? {
          environmentId: thread.environmentId,
          threadId: thread.threadId,
          draftId: useComposerDraftStore.getState().getDraftIdByRef(thread),
        })
      : null;
    startFocus(target, n);
    setOpen(false);
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        label={gt`${{ label }} · Right-click for options`}
        render={
          <Toggle
            ref={anchor}
            size="sm"
            variant="ghost"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-keyshortcuts="Meta+Alt+F Shift+F10"
            pressed={active}
            onPressedChange={toggleFocus}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              show();
            }}
            onKeyDown={(e) => {
              if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
                e.preventDefault();
                e.stopPropagation();
                show();
              }
            }}
          />
        }
      >
        {pinned ? (
          <ShieldIcon />
        ) : (
          <FocusIcon
            aria-hidden="true"
            className={active ? "[&_circle]:fill-current" : undefined}
          />
        )}
        {timed && prefs.focusCountdown && <Countdown until={until} />}
      </SharedTooltipTrigger>
      <PopoverPopup
        anchor={anchor}
        align="end"
        width="md"
        padding="compact"
        aria-label={gt`Focus options`}
        onContextMenu={(e) => {
          e.stopPropagation();
          e.preventDefault();
        }}
      >
        <div className="flex flex-col gap-3 p-2 text-sm">
          <ToggleGroup
            variant="segmented"
            className="grid w-full grid-cols-2"
            aria-label={gt`Focus mode`}
            value={[(timed ? !!pinned : strict) ? "lockdown" : "focus"]}
            onValueChange={(v) => {
              if (!timed && v[0]) setStrict(v[0] === "lockdown");
            }}
          >
            <ToggleGroupItem disabled={timed} value="focus">
              <FocusIcon />
              {gt`Focus`}
            </ToggleGroupItem>
            <ToggleGroupItem disabled={timed} value="lockdown">
              <ShieldIcon />
              {gt`Lockdown`}
            </ToggleGroupItem>
          </ToggleGroup>
          <p className="text-xs text-muted-foreground">
            {strict
              ? gt`Stay in this thread. Urgent requests remain available.`
              : gt`Filter the sidebar while keeping navigation available.`}
          </p>
          {!timed && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => apply()}
            >{gt`Use without timer`}</Button>
          )}
          <div className="flex items-center gap-2 font-medium">
            <TimerIcon className="size-4" />
            {timed ? gt`Extend timer` : gt`Start timer`}
            {timed && <Countdown until={until} />}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[15, 25, 45, 60].map((n) => (
              <Button key={n} size="sm" variant="secondary" onClick={() => apply(n)}>
                {timed ? "+" : ""}
                {gt`${{ n }} min`}
              </Button>
            ))}
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              apply(minutes);
            }}
          >
            <Input
              size="sm"
              type="number"
              min={1}
              max={1440}
              required
              aria-label={gt`Minutes`}
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              disabled={!Number.isInteger(minutes) || minutes < 1 || minutes > 1440}
            >
              {timed ? gt`Extend timer` : gt`Start timer`}
            </Button>
          </form>
          <span className="text-xs text-muted-foreground">
            {timed
              ? gt`Locked until ${{ time: new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }}`
              : gt`You can extend a lock, but you can’t shorten it.`}
          </span>
          {timed && prefs.focusEmergency && <Emergency until={until} />}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
