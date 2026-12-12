import { useSyncExternalStore } from "react";
import { readPower, subscribePower } from "../../rippleLive/battery";
import { useGT, useLocale } from "gt-react";
import { StarIcon, CircleOffIcon } from "lucide-react";
import { Select, SelectTrigger, SelectPopup, SelectValue, SelectItem } from "../ui/select";
import {
  useRippleLiveSettings,
  batteryMode,
  BATTERY_MODES,
  DEFAULT_IDLE_SECONDS,
  motionRates,
  NORMAL_FPS,
  DEFAULT_BATTERY_THRESHOLD,
} from "../../rippleLivePreferences";
import { RIPPLE_SCENES, type RippleSceneId } from "../../rippleRotation";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";

function attach(canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  let gone = false;
  let dispose: (() => void) | undefined;
  void import("../../rippleLive/background")
    .then(({ startRippleLive }) => {
      if (!gone) dispose = startRippleLive(canvas, true);
    })
    .catch(() => canvas.removeAttribute("data-painted"));
  return () => {
    gone = true;
    dispose?.();
  };
}

export function RippleSample({ scene, label }: { scene: RippleSceneId; label: string }) {
  const gt = useGT();
  const [values, set] = useRippleLiveSettings();
  const { favorites = [], excluded = [] } = values;
  const favorite = favorites.includes(scene);
  const skipped = excluded.includes(scene);
  const toggle = (key: "favorites" | "excluded") =>
    set((prev) => {
      const other = key === "favorites" ? "excluded" : "favorites";
      const list = prev[key] ?? [];
      const selected = list.includes(scene) ? list.filter((id) => id !== scene) : [...list, scene];
      const rest = (prev[other] ?? []).filter((id) => id !== scene);
      const keepOnly =
        (key === "favorites" ? selected : rest).length > 0 && prev.favoritesOnly === true;
      return { ...prev, [key]: selected, [other]: rest, favoritesOnly: keepOnly };
    });
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border/70">
      <div data-scene-sample="" className="relative h-40 overflow-hidden bg-muted @lg:h-48">
        <div className="absolute inset-0">
          <canvas
            ref={attach}
            aria-label={label}
            className="block h-full w-full cursor-crosshair touch-none"
            style={{ opacity: "calc(0.7 * var(--ripple-strength,1))" }}
          />
        </div>
        <div className="absolute inset-x-0 bottom-5 mx-auto w-[min(70%,270px)]">
          <input
            data-chat-composer-main-surface=""
            data-composer-rich-text=""
            placeholder={gt`Try typing here…`}
            aria-label={gt`Try typing here…`}
            className="w-full rounded-2xl border border-white/15 bg-black/55 px-4 py-2.5 text-sm text-white shadow-sm outline-none placeholder:text-white/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-1 bg-muted/25 px-2 py-1.5">
        <span className="ps-1 text-xs font-medium text-secondary-label">{label}</span>
        <div className="flex gap-1">
          <Button
            variant={favorite ? "secondary" : "ghost-muted"}
            size="compact"
            aria-pressed={favorite}
            onClick={() => toggle("favorites")}
          >
            <StarIcon fill={favorite ? "currentColor" : "none"} />
            {gt`Favorite`}
          </Button>
          <Button
            variant={skipped ? "secondary" : "ghost-muted"}
            size="compact"
            disabled={!skipped && excluded.length >= RIPPLE_SCENES.length - 1}
            aria-pressed={skipped}
            onClick={() => toggle("excluded")}
          >
            <CircleOffIcon />
            {gt`Skip in rotation`}
          </Button>
        </div>
      </div>
    </div>
  );
}

function MotionSlider({
  label,
  value,
  min,
  max,
  step = 1,
  display,
  onChange,
  disabled = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={display}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
        className="w-36 cursor-pointer accent-primary disabled:cursor-default"
      />
      <span className="min-w-16 text-right text-xs text-muted-foreground tabular-nums">
        {display}
      </span>
    </div>
  );
}

function BatteryStatus() {
  const gt = useGT();
  const power = useSyncExternalStore(subscribePower, readPower);
  if (!power) return null;
  const source = power.pluggedIn ? gt`Plugged in` : gt`On battery`;
  return (
    <>
      {source}
      {power.percent !== null ? " · " + power.percent + "%" : ""}
    </>
  );
}

export function RippleControls({ active }: { active: boolean }) {
  const gt = useGT();
  const locale = useLocale();
  const [values, set] = useRippleLiveSettings();
  const setting = useSearchableSetting();
  const strength = values.intensity ?? 100;
  const idleSeconds = values.idleSeconds ?? DEFAULT_IDLE_SECONDS;
  const { normal, reduced } = motionRates(values);
  const threshold = values.batteryThreshold ?? DEFAULT_BATTERY_THRESHOLD;
  const mode = batteryMode(values);
  const modes = {
    automatic: gt`When unplugged`,
    low: gt`Low battery`,
    always: gt`Always`,
    never: gt`Never`,
  };
  return (
    <>
      <SettingsSection title={gt`Motion`}>
        <SettingsRow
          {...setting("ripple-intensity")}
          devicePreference
          control={
            <MotionSlider
              label={gt`Intensity`}
              min={0}
              max={150}
              step={5}
              value={strength}
              display={strength + "%"}
              onChange={(intensity) => set((prev) => ({ ...prev, intensity }))}
            />
          }
        />
        <SettingsRow
          {...setting("ripple-normal-fps")}
          devicePreference
          control={
            <MotionSlider
              label={gt`Normal`}
              value={normal}
              min={2}
              max={NORMAL_FPS}
              display={normal + " fps"}
              onChange={(normalFps) => set((prev) => ({ ...prev, normalFps }))}
            />
          }
        />
        <SettingsRow
          {...setting("ripple-idle-fps")}
          devicePreference
          control={
            <MotionSlider
              label={gt`Reduced motion`}
              value={reduced}
              min={1}
              max={normal - 1}
              display={reduced + " fps"}
              onChange={(reducedFps) => set((prev) => ({ ...prev, reducedFps }))}
            />
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`When to reduce motion`}>
        <SettingsRow
          {...setting("ripple-battery")}
          devicePreference
          description={
            active && (mode === "automatic" || mode === "low") ? <BatteryStatus /> : undefined
          }
          control={
            <Select
              value={mode}
              onValueChange={(value) => {
                const battery = BATTERY_MODES.find((option) => option === value);
                if (battery) set((prev) => ({ ...prev, battery }));
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Battery saver`}>
                <SelectValue>{modes[mode]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {BATTERY_MODES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {modes[option]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
        {mode === "low" && (
          <SettingsRow
            title={gt`At or below`}
            description={gt`Only while unplugged.`}
            devicePreference
            control={
              <MotionSlider
                label={gt`At or below`}
                value={threshold}
                min={1}
                max={100}
                display={threshold + "%"}
                onChange={(batteryThreshold) => set((prev) => ({ ...prev, batteryThreshold }))}
              />
            }
          />
        )}
        <SettingsRow
          {...setting("ripple-adaptive")}
          devicePreference
          control={
            <Switch
              aria-label={gt`When idle`}
              checked={values.adaptive ?? false}
              onCheckedChange={(adaptive) => set((prev) => ({ ...prev, adaptive }))}
            />
          }
        />
        <SettingsRow
          {...setting("ripple-idle-delay")}
          devicePreference
          aria-disabled={!values.adaptive}
          control={
            <MotionSlider
              disabled={!values.adaptive}
              label={gt`Slow down after`}
              value={idleSeconds}
              min={1}
              max={120}
              display={new Intl.NumberFormat(locale, {
                style: "unit",
                unit: "second",
                unitDisplay: "short",
              }).format(idleSeconds)}
              onChange={(idleSeconds) => set((prev) => ({ ...prev, idleSeconds }))}
            />
          }
        />
      </SettingsSection>
    </>
  );
}
