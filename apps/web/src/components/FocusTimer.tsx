import { useState, useEffect, useRef } from "react";
import { useGT } from "gt-react";
import { TimerIcon, LockKeyholeIcon } from "lucide-react";
import { useFocusSession, lockFocus, emergencyUnlock } from "../customFocus";
import { useCustomFrontendPreferences } from "../customFrontendPreferences";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverTrigger, PopoverPopup } from "./ui/popover";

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
export function FocusTimer() {
  const gt = useGT();
  const until = useFocusSession();
  const [prefs] = useCustomFrontendPreferences();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const minutes = Number(value);
  const locked = until > 0;
  const apply = (n: number) => {
    lockFocus(n);
    setOpen(false);
  };
  const label = locked ? gt`Extend Focus` : gt`Lock Focus`;
  return (
    <Popover
      open={open}
      onOpenChange={(v) => {
        if (v) setValue(String(prefs.focusMinutes));
        setOpen(v);
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost-muted"
            size={locked && prefs.focusCountdown ? "compact" : "icon-sm"}
            aria-label={label}
            data-focus-timer=""
          />
        }
      >
        {locked ? <LockKeyholeIcon /> : <TimerIcon />}
        {locked && prefs.focusCountdown && <Countdown until={until} />}
      </PopoverTrigger>
      <PopoverPopup align="end" width="md" padding="compact">
        <div className="flex flex-col gap-3 p-2 text-sm">
          <div className="flex items-center justify-between font-medium">
            {label}
            {locked && <Countdown until={until} />}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[15, 25, 45, 60].map((n) => (
              <Button key={n} size="sm" variant="secondary" onClick={() => apply(n)}>
                {locked ? "+" : ""}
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
              {label}
            </Button>
          </form>
          <span className="text-xs text-muted-foreground">
            {locked
              ? gt`Locked until ${{ time: new Date(until).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }}`
              : gt`You can extend a lock, but you can’t shorten it.`}
          </span>
          {locked && prefs.focusEmergency && <Emergency until={until} />}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
