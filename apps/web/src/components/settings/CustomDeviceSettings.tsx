import { msg, T, useGT, useMessages } from "gt-react";
import {
  DEVICE_COLORS,
  setDeviceColor,
  setUseDeviceNicknames,
  useDeviceIdentity,
  type DeviceColor,
} from "../../deviceIdentity";
import { cn } from "../../lib/utils";
import { useEnvironmentIdentities } from "../../state/environments";
import { DEVICE_COLOR_CLASSES, DeviceBadge } from "../DeviceBadge";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

const COLOR_NAMES = {
  red: msg("Red"),
  teal: msg("Teal"),
  violet: msg("Violet"),
  amber: msg("Amber"),
  blue: msg("Blue"),
  pink: msg("Pink"),
  green: msg("Green"),
  orange: msg("Orange"),
  cyan: msg("Cyan"),
  fuchsia: msg("Fuchsia"),
} satisfies Record<DeviceColor, string>;

export function CustomDeviceSettings() {
  const gt = useGT();
  const messages = useMessages();
  const searchableSetting = useSearchableSetting();
  const devices = useEnvironmentIdentities();
  const { useNicknames, assignments, colors } = useDeviceIdentity();

  return (
    <SettingsSection id="custom-devices" title={gt`Devices`} hideTitle>
      <SettingsRow
        {...searchableSetting("custom-devices-nicknames")}
        devicePreference
        control={
          <Switch
            aria-label={gt`Use device nicknames`}
            checked={useNicknames}
            onCheckedChange={setUseDeviceNicknames}
          />
        }
      />
      <SettingsRow {...searchableSetting("custom-devices-colors")} devicePreference>
        {devices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            <T>No devices available.</T>
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {devices.map(({ environmentId, label }) => {
              const override = Object.hasOwn(colors, environmentId)
                ? colors[environmentId]
                : undefined;
              const selected = override ?? assignments[environmentId]?.color;
              return (
                <li
                  key={environmentId}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"
                >
                  <DeviceBadge environmentId={environmentId} fallbackLabel={label} expanded />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <div
                      className="flex flex-wrap items-center gap-1"
                      role="radiogroup"
                      aria-label={gt`Icon color for ${{ device: label }}`}
                    >
                      {DEVICE_COLORS.map((color) => (
                        <SharedTooltipTrigger
                          key={color}
                          render={<label className="flex cursor-pointer" />}
                          label={messages(COLOR_NAMES[color])}
                        >
                          <input
                            type="radio"
                            name={`device-icon-color-${environmentId}`}
                            className="peer sr-only"
                            aria-label={messages(COLOR_NAMES[color])}
                            checked={selected === color}
                            onChange={() => setDeviceColor(environmentId, color)}
                          />
                          <span
                            aria-hidden
                            className={cn(
                              "flex size-6 items-center justify-center rounded-full border border-transparent hover:border-border peer-checked:border-current peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-ring",
                              DEVICE_COLOR_CLASSES[color],
                            )}
                          >
                            <span className="size-3 rounded-full bg-current forced-colors:forced-color-adjust-none" />
                          </span>
                        </SharedTooltipTrigger>
                      ))}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={gt`Reset icon color for ${{ device: label }}`}
                      disabled={override === undefined}
                      onClick={() => setDeviceColor(environmentId, null)}
                    >
                      <T>Reset color</T>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SettingsRow>
    </SettingsSection>
  );
}
