import { Tabs } from "@base-ui/react/tabs";
import { useLocation } from "@tanstack/react-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  DEFAULT_RIPPLE_POINTER_MODE,
  DEFAULT_RIPPLE_SWITCH_MINUTES,
  type RipplePointerMode,
  useFormatterSettings,
  useRipplePointerMode,
  useRippleSettings,
} from "../../customAppearancePreferences";
import {
  DEFAULT_RIPPLE_LIVE_SETTINGS,
  getRippleLiveScene,
  getNextRippleLiveSwitch,
  selectRippleLiveScene,
  subscribeToRippleLiveScene,
  useRippleLiveSettings,
} from "../../rippleLivePreferences";
import { RIPPLE_SCENES, type RippleSceneId } from "../../rippleRotation";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { GlossSettings } from "./GlossSettings";
import { DEFAULT_GLOSS_STYLE, useGlossStyle } from "../../glossPreferences";
import { resetGroupSmartPreferences } from "../sidebar/groupSmartPreferences";
import { useCustomFrontendPreferences } from "../../customFrontendPreferences";
import { CustomSidebarAndComposerSettings, ResetCustomPreferences } from "./CustomFrontendSettings";
import { CustomFrontendHealthStatus } from "../desktop/CustomFrontendHealth";

const SCENE_LABELS = {
  aurora: msg("Aurora"),
  clouds: msg("Clouds"),
  sea: msg("Sea"),
  shore: msg("Shore"),
  breakwater: msg("Breakwater"),
  line: msg("Line"),
  embers: msg("Embers"),
  rain: msg("Rain"),
  "magnetic-dust": msg("Magnetic Dust"),
  "bioluminescent-tide": msg("Bioluminescent Tide"),
  "lava-lamp": msg("Lava Lamp"),
} satisfies Record<RippleSceneId, string>;

const POINTER_OPTIONS = {
  off: msg("Off"),
  "click-drag": msg("Click & drag"),
  "hover-click-drag": msg("Hover, click & drag"),
} satisfies Record<RipplePointerMode, string>;

function timeValue(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function parseSchedule(times: readonly string[]): number[] | null {
  if (times.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) return null;
  const minutes = times.map((time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)));
  return new Set(minutes).size === minutes.length ? minutes.sort((a, b) => a - b) : null;
}

export function CustomMacAppearanceSettings() {
  const gt = useGT();
  const hash = useLocation({ select: (location) => location.hash });
  const target = hash.replace(/^#/, "");
  const [, , resetCustom] = useCustomFrontendPreferences();
  const [, setFormatter] = useFormatterSettings();
  const [, setGloss] = useGlossStyle();
  const [, setRipple] = useRippleSettings();
  const [, setPointerMode] = useRipplePointerMode();
  const [, setLive] = useRippleLiveSettings();
  const [resetKey, setResetKey] = useState(0);
  const targetView = target.startsWith("custom-sidebar-")
    ? "sidebar"
    : target.startsWith("ripple-") || target === "custom-mac-appearance"
      ? "ripple"
      : target.startsWith("gloss") || target === "custom-formatter"
        ? "gloss"
        : null;
  const [navigation, setNavigation] = useState({ hash, view: targetView ?? "gloss" });
  if (hash !== navigation.hash) setNavigation({ hash, view: targetView ?? navigation.view });
  return (
    <SettingsPageContainer
      searchTargetFallbacks={{
        "gloss-colors": "gloss-style",
        "gloss-advanced": "gloss-style",
        "ripple-switch-times": "ripple-live-auto",
      }}
    >
      <CustomFrontendHealthStatus />
      <Tabs.Root
        value={navigation.view}
        onValueChange={(value) => {
          if (typeof value === "string") setNavigation({ hash, view: value });
        }}
      >
        <Tabs.List
          aria-label={gt`Custom settings`}
          className="mb-5 inline-flex flex-wrap gap-1 rounded-lg bg-muted p-1"
        >
          <Tabs.Tab
            value="gloss"
            className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-active:bg-background data-active:text-foreground data-active:shadow-xs"
          >
            <T>Gloss</T>
          </Tabs.Tab>
          <Tabs.Tab
            value="ripple"
            className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-active:bg-background data-active:text-foreground data-active:shadow-xs"
          >
            <T>Ripple</T>
          </Tabs.Tab>
          <Tabs.Tab
            value="sidebar"
            className="rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-active:bg-background data-active:text-foreground data-active:shadow-xs"
          >
            <T>Sidebar &amp; Composer</T>
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="gloss">
          <GlossSettings key={resetKey} />
        </Tabs.Panel>
        <Tabs.Panel value="ripple">
          <RippleSettings key={resetKey} />
        </Tabs.Panel>
        <Tabs.Panel value="sidebar">
          <CustomSidebarAndComposerSettings />
        </Tabs.Panel>
      </Tabs.Root>
      <ResetCustomPreferences
        onReset={() => {
          resetCustom();
          resetGroupSmartPreferences();
          setFormatter("colors");
          setGloss(DEFAULT_GLOSS_STYLE);
          setRipple({ switchMinutes: DEFAULT_RIPPLE_SWITCH_MINUTES });
          setPointerMode(DEFAULT_RIPPLE_POINTER_MODE);
          setLive(DEFAULT_RIPPLE_LIVE_SETTINGS);
          setResetKey((current) => current + 1);
        }}
      />
    </SettingsPageContainer>
  );
}

function RippleSettings() {
  const gt = useGT();
  const messages = useMessages();
  const searchableSetting = useSearchableSetting();
  const [ripple, setRipple] = useRippleSettings();
  const [pointerMode, setPointerMode] = useRipplePointerMode();
  const [live, setLive] = useRippleLiveSettings();
  const activeScene = useSyncExternalStore(subscribeToRippleLiveScene, getRippleLiveScene);
  const nextSwitch = useSyncExternalStore(subscribeToRippleLiveScene, getNextRippleLiveSwitch);
  const nextSwitchTime =
    nextSwitch === null
      ? null
      : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
          nextSwitch,
        );

  return (
    <SettingsSection id="custom-mac-appearance" title={gt`Ripple`}>
      <SettingsRow
        {...searchableSetting("ripple-live-scene")}
        description={
          live.automatic ? gt`Your choice lasts until the next scheduled switch.` : undefined
        }
        devicePreference
        control={
          <Select
            value={activeScene}
            onValueChange={(value) => {
              const scene = RIPPLE_SCENES.find((id) => id === value);
              if (scene)
                setLive((current) => ({ ...current, selection: selectRippleLiveScene(scene) }));
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Scene`}>
              <SelectValue>{messages(SCENE_LABELS[activeScene])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {RIPPLE_SCENES.map((scene) => (
                <SelectItem key={scene} value={scene}>
                  {messages(SCENE_LABELS[scene])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...searchableSetting("ripple-live-auto")}
        description={nextSwitchTime ? gt`Next switch at ${{ time: nextSwitchTime }}` : undefined}
        devicePreference
        control={
          <Switch
            checked={live.automatic}
            onCheckedChange={(automatic) => {
              const selection = selectRippleLiveScene(getRippleLiveScene());
              setLive((current) => ({ ...current, automatic, selection }));
            }}
            aria-label={gt`Auto-switch scenes`}
          />
        }
      />
      {live.automatic ? (
        <RippleScheduleEditor
          times={ripple.switchMinutes}
          onSave={(switchMinutes) => setRipple({ switchMinutes })}
        />
      ) : null}
      <SettingsRow
        {...searchableSetting("ripple-live-reactive")}
        devicePreference
        control={
          <Select
            value={pointerMode}
            onValueChange={(mode) => {
              if (mode === "off" || mode === "click-drag" || mode === "hover-click-drag")
                setPointerMode(mode);
            }}
          >
            <SelectTrigger size="sm" aria-label={gt`Pointer ripples`}>
              <SelectValue>{messages(POINTER_OPTIONS[pointerMode])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {Object.entries(POINTER_OPTIONS).map(([mode, label]) => (
                <SelectItem key={mode} value={mode}>
                  {messages(label)}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
      <SettingsRow
        {...searchableSetting("ripple-live-typing")}
        devicePreference
        control={
          <Switch
            checked={live.typing}
            onCheckedChange={(typing) => setLive((current) => ({ ...current, typing }))}
            aria-label={gt`Typing ripples`}
          />
        }
      />
      <SettingsRow
        {...searchableSetting("ripple-live-bubbles")}
        devicePreference
        control={
          <Switch
            checked={live.bubbles}
            onCheckedChange={(bubbles) => setLive((current) => ({ ...current, bubbles }))}
            aria-label={gt`Reflect off messages and previews`}
          />
        }
      />
    </SettingsSection>
  );
}

function RippleScheduleEditor({
  times,
  onSave,
}: {
  times: readonly number[];
  onSave: (times: readonly number[]) => void;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => times.map(timeValue));
  const schedule = parseSchedule(draft);
  const unchanged = draft.every((time, index) => time === timeValue(times[index]!));

  const closeEditor = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <Collapsible
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(times.map(timeValue));
        setOpen(next);
      }}
    >
      <SettingsRow
        {...searchableSetting("ripple-switch-times")}
        devicePreference
        control={
          <CollapsibleTrigger
            ref={trigger}
            render={
              <Button type="button" variant="outline" size="sm">
                <T>Edit schedule</T>
              </Button>
            }
          />
        }
      />
      <CollapsiblePanel animate={false}>
        {open ? (
          <form
            className="space-y-3 border-t border-border/70 px-4 py-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!schedule) return;
              onSave(schedule);
              closeEditor();
            }}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {DEFAULT_RIPPLE_SWITCH_MINUTES.map((slot, index) => (
                <Input
                  key={slot}
                  type="time"
                  size="sm"
                  required
                  value={draft[index]!}
                  aria-label={gt`Scene switch ${{ number: index + 1 }}`}
                  aria-invalid={schedule === null}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setDraft((current) => current.map((time, i) => (i === index ? value : time)));
                  }}
                />
              ))}
            </div>
            {schedule === null ? (
              <p role="status" className="text-xs text-error-foreground">
                <T>Choose eight different times.</T>
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDraft(DEFAULT_RIPPLE_SWITCH_MINUTES.map(timeValue))}
              >
                <T>Reset times</T>
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={closeEditor}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" size="sm" disabled={unchanged || schedule === null}>
                <T>Save schedule</T>
              </Button>
            </div>
          </form>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  );
}
