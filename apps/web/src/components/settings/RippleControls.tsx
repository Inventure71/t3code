import "../rippleLiveBackground.css";
import { useSyncExternalStore } from "react";
import { readPower, subscribePower } from "../../rippleLive/battery";
import { msg, useGT, useLocale, useMessages } from "gt-react";
import { StarIcon, CircleOffIcon } from "lucide-react";
import { Select, SelectTrigger, SelectPopup, SelectValue, SelectItem } from "../ui/select";
import {
  useRippleLiveSettings,
  batteryMode,
  BATTERY_MODES,
  EVENT_FREQUENCIES,
  SCROLL_RESPONSES,
  DEFAULT_IDLE_SECONDS,
  motionRates,
  NORMAL_FPS,
  DEFAULT_BATTERY_THRESHOLD,
} from "../../rippleLivePreferences";
import { LIBRARY_SCENES, type RippleSceneId } from "../../rippleRotation";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { Button } from "../ui/button";
import { Switch } from "../ui/switch";

const CREDITS: Partial<Record<RippleSceneId, string>> = {
  "great-wave": "Katsushika Hokusai",
  "starry-night": "Vincent van Gogh",
  rhone: "Vincent van Gogh",
  "the-scream": "Edvard Munch",
  "composition-viii": "Wassily Kandinsky",
};
const EVENT_NAMES = {
  sea: msg("Cross sea"),
  shore: msg("King tide"),
  breakwater: msg("Rogue breaker"),
  rain: msg("Passing squall"),
  "bioluminescent-tide": msg("Plankton bloom"),
  "koi-pond": msg("Feeding frenzy"),
  "moon-jellies": msg("Bell chorus"),
  aurora: msg("Polar crown"),
  clouds: msg("Eye of the storm"),
  embers: msg("Fire whirl"),
  dunes: msg("Sandstorm"),
  "night-garden": msg("Midnight bloom"),
  "meteor-shower": msg("Perseids"),
  snowfall: msg("Whiteout"),
  fireworks: msg("Grand finale"),
  line: msg("Harmonic cascade"),
  "magnetic-dust": msg("Pole reversal"),
  "lava-lamp": msg("Heat plume"),
  "circuit-board": msg("Boot sequence"),
  "event-horizon": msg("Polar jets"),
  "starry-night": msg("Spiral sky"),
  "great-wave": msg("Breaking foam"),
  rhone: msg("Lantern river"),
  "orbital-loom": msg("Kaleidoscope"),
  "paper-gates": msg("Endless passage"),
  "silk-peaks": msg("Valley mist"),
  "golden-eclipse": msg("Diamond ring"),
  leviathan: msg("Passing calf"),
  caustics: msg("Whirlpool"),
  "hanging-falls": msg("Cloudburst"),
  murmuration: msg("Twin flocks"),
  frost: msg("Ice bloom"),
  "chladni-plate": msg("Radial resonance"),
  "echo-mapping": msg("Double sonar"),
  tesseract: msg("Mirror cubes"),
  "infinite-city": msg("Rolling blackout"),
  "elastic-universe": msg("Shockwaves"),
  "the-scream": msg("Aftershocks"),
  "composition-viii": msg("Free orbit"),
  "midnight-express": msg("Shooting stars"),
} satisfies Record<RippleSceneId, string>;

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
  const pool = LIBRARY_SCENES[values.library ?? "all"];
  const credit = CREDITS[scene];
  const favorite = favorites.includes(scene);
  const skipped = excluded.includes(scene);
  const toggle = (key: "favorites" | "excluded") =>
    set((prev) => {
      const other = key === "favorites" ? "excluded" : "favorites";
      const list = prev[key] ?? [];
      const selected = list.includes(scene) ? list.filter((id) => id !== scene) : [...list, scene];
      const rest = (prev[other] ?? []).filter((id) => id !== scene);
      const keepOnly =
        (key === "favorites" ? selected : rest).some((id) =>
          LIBRARY_SCENES[prev.library ?? "all"].includes(id),
        ) && prev.favoritesOnly === true;
      return { ...prev, [key]: selected, [other]: rest, favoritesOnly: keepOnly };
    });
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border/70">
      <div
        data-scene-sample=""
        className={
          LIBRARY_SCENES.art.includes(scene)
            ? "relative aspect-[2/1] w-full overflow-hidden bg-black"
            : "relative h-40 overflow-hidden bg-muted @lg:h-48"
        }
      >
        <div data-ripple-live-background="" className="absolute inset-0">
          <canvas
            ref={attach}
            aria-label={label}
            className="block h-full w-full cursor-crosshair touch-none"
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
        <span className="ps-1 text-xs font-medium text-secondary-label">
          {label}
          {credit && <span className="font-normal text-muted-foreground"> · {credit}</span>}
        </span>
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
            disabled={!skipped && pool.every((id) => id === scene || excluded.includes(id))}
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

export function RippleControls({ active, scene }: { active: boolean; scene: RippleSceneId }) {
  const messages = useMessages();
  const gt = useGT();
  const locale = useLocale();
  const [values, set] = useRippleLiveSettings();
  const setting = useSearchableSetting();
  const events = values.events ?? true;
  const frequency = values.eventFrequency ?? "normal";
  const response = values.scrollResponse ?? "normal";
  const frequencies = {
    demo: gt`Demo · 12–22 sec`,
    normal: gt`Normal · 2–8 min`,
    rare: gt`Rare · 10–20 min`,
  };
  const responses = {
    off: gt`Off`,
    subtle: gt`Subtle`,
    normal: gt`Normal`,
    strong: gt`Strong`,
  };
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
      <SettingsSection title={gt`Scene events`}>
        <SettingsRow
          {...setting("ripple-events")}
          devicePreference
          description={gt`Play ${{ event: messages(EVENT_NAMES[scene]) }} occasionally in this scene.`}
          control={
            <Switch
              aria-label={gt`Enable events`}
              checked={events}
              onCheckedChange={(events) => set((prev) => ({ ...prev, events }))}
            />
          }
        />
        <SettingsRow
          {...setting("ripple-event-frequency")}
          devicePreference
          aria-disabled={!events}
          control={
            <Select
              disabled={!events}
              value={frequency}
              onValueChange={(value) => {
                const eventFrequency = EVENT_FREQUENCIES.find((option) => option === value);
                if (eventFrequency) set((prev) => ({ ...prev, eventFrequency }));
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Event frequency`}>
                <SelectValue>{frequencies[frequency]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {EVENT_FREQUENCIES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {frequencies[option]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />
      </SettingsSection>
      <SettingsSection title={gt`Motion`}>
        <SettingsRow
          {...setting("ripple-scroll")}
          devicePreference
          control={
            <Select
              value={response}
              onValueChange={(value) => {
                const scrollResponse = SCROLL_RESPONSES.find((option) => option === value);
                if (scrollResponse) set((prev) => ({ ...prev, scrollResponse }));
              }}
            >
              <SelectTrigger size="sm" aria-label={gt`Scroll response`}>
                <SelectValue>{responses[response]}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                {SCROLL_RESPONSES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {responses[option]}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          }
        />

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
