import { useGT } from "gt-react";
import { StarIcon, CircleOffIcon } from "lucide-react";
import { useRippleLiveSettings } from "../../rippleLivePreferences";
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

export function RippleControls() {
  const gt = useGT();
  const [values, set] = useRippleLiveSettings();
  const setting = useSearchableSetting();
  const strength = values.intensity ?? 100;
  return (
    <SettingsSection title={gt`Motion`}>
      <SettingsRow
        {...setting("ripple-intensity")}
        devicePreference
        control={
          <div className="flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={150}
              step={5}
              value={strength}
              aria-label={gt`Intensity`}
              aria-valuetext={strength + "%"}
              onChange={(event) => {
                const intensity = event.currentTarget.valueAsNumber;
                set((prev) => ({ ...prev, intensity }));
              }}
              className="w-36 cursor-pointer accent-primary"
            />
            <span className="w-10 text-right text-xs text-muted-foreground tabular-nums">
              {strength}%
            </span>
          </div>
        }
      />
      <SettingsRow
        {...setting("ripple-adaptive")}
        devicePreference
        description={gt`Slow down after five seconds of inactivity.`}
        control={
          <Switch
            aria-label={gt`Adaptive motion`}
            checked={values.adaptive ?? false}
            onCheckedChange={(adaptive) => set((prev) => ({ ...prev, adaptive }))}
          />
        }
      />
      <SettingsRow
        {...setting("ripple-battery")}
        devicePreference
        description={gt`Limit animation to 12 frames per second.`}
        control={
          <Switch
            aria-label={gt`Battery saver`}
            checked={values.battery ?? false}
            onCheckedChange={(battery) => set((prev) => ({ ...prev, battery }))}
          />
        }
      />
    </SettingsSection>
  );
}
