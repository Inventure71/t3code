import { desktopCapabilities } from "../../customDesktopFrontend";
import { useFocusSession } from "../../customFocus";
import { RippleSample, RippleControls } from "./RippleControls";
import { Tabs } from "@base-ui/react/tabs";
import {
  CheckIcon,
  FocusIcon,
  MonitorIcon,
  PanelLeftIcon,
  PaintbrushIcon,
  WavesIcon,
} from "lucide-react";
import sceneSheet from "../../assets/ripple-scenes.webp";
import { useLocation } from "@tanstack/react-router";
import { useRef, useState, useSyncExternalStore } from "react";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  DEFAULT_RIPPLE_POINTER_MODE,
  DEFAULT_RIPPLE_SWITCH_MINUTES,
  type RipplePointerMode,
  useFormatterSettings,
  useGlossReading,
  DEFAULT_GLOSS_READING,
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
import { SceneThumbnail } from "./ArtThumbnail";
import {
  LIBRARIES,
  LIBRARY_SCENES,
  SHEET_SCENES,
  RIPPLE_SCENES,
  type RippleLibrary,
  type RippleSceneId,
} from "../../rippleRotation";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SettingsPageContainer, SettingsRow, SettingsSection } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { GlossSettings } from "./GlossSettings";
import { DEFAULT_GLOSS_STYLE, useGlossStyle } from "../../glossPreferences";
import { resetGroupSmartPreferences } from "../sidebar/groupSmartPreferences";
import { useCustomFrontendPreferences } from "../../customFrontendPreferences";
import {
  CustomSidebarAndComposerSettings,
  ResetCustomPreferences,
  FocusSettings,
} from "./CustomFrontendSettings";
import { CustomFrontendHealthStatus } from "../desktop/CustomFrontendHealth";
import { resetDeviceIdentityPreferences } from "../../deviceIdentity";
import { CustomDeviceSettings } from "./CustomDeviceSettings";

const TAB_STYLE =
  "flex min-w-0 cursor-pointer items-center justify-center gap-2 border-b-2 border-transparent px-1 pb-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-active:border-primary data-active:text-foreground [&>svg]:hidden @sm:[&>svg]:block [&>svg]:size-4 [&>svg]:shrink-0 data-active:[&>svg]:text-primary";

// The sheet holds a single frame per scene in rotation order, with no live canvases.
const SHEET_COLUMNS = 4;
const SHEET_ROWS = Math.ceil(SHEET_SCENES.length / SHEET_COLUMNS);

const LIBRARY_LABELS = {
  all: msg("All scenes"),
  water: msg("Water"),
  nature: msg("Nature"),
  abstract: msg("Abstract"),
  art: msg("Art"),
} satisfies Record<RippleLibrary, string>;

const SCENE_LABELS = {
  leviathan: msg("Leviathan"),
  caustics: msg("Caustics"),
  "hanging-falls": msg("Hanging Falls"),
  murmuration: msg("Murmuration"),
  frost: msg("Frost"),
  "chladni-plate": msg("Chladni Plate"),
  "echo-mapping": msg("Echo Mapping"),
  tesseract: msg("Tesseract"),
  "infinite-city": msg("Infinite City"),
  "elastic-universe": msg("Elastic Universe"),
  "the-scream": msg("The Scream"),
  "composition-viii": msg("Composition VIII"),
  "midnight-express": msg("Midnight Express"),
  "starry-night": msg("The Starry Night"),
  "great-wave": msg("The Great Wave"),
  rhone: msg("Starry Night Over the Rhône"),
  "orbital-loom": msg("Orbital Loom"),
  "paper-gates": msg("Paper Gates"),
  "silk-peaks": msg("Silk Peaks"),
  "golden-eclipse": msg("Golden Eclipse"),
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
  "koi-pond": msg("Koi Pond"),
  dunes: msg("Dunes"),
  "night-garden": msg("Night Garden"),
  "meteor-shower": msg("Meteor Shower"),
  "circuit-board": msg("Circuit Board"),
  "moon-jellies": msg("Moon Jellies"),
  "event-horizon": msg("Event Horizon"),
  snowfall: msg("Snowfall"),
  fireworks: msg("Fireworks"),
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

export function CustomAppearanceSettings() {
  const gt = useGT();
  const hash = useLocation({ select: (location) => location.hash });
  const target = hash.replace(/^#/, "");
  const locked = useFocusSession() > 0;
  const [, , resetCustom] = useCustomFrontendPreferences();
  const [, setReading] = useGlossReading();
  const [, setFormatter] = useFormatterSettings();
  const [, setGloss] = useGlossStyle();
  const [, setRipple] = useRippleSettings();
  const [, setPointerMode] = useRipplePointerMode();
  const [, setLive] = useRippleLiveSettings();
  const [resetKey, setResetKey] = useState(0);
  const targetView = target.startsWith("custom-devices")
    ? "devices"
    : target.startsWith("custom-focus")
      ? "focus"
      : target.startsWith("custom-sidebar-")
        ? "sidebar"
        : target.startsWith("ripple-") || target === "custom-mac-appearance"
          ? "ripple"
          : desktopCapabilities.gloss &&
              (target.startsWith("gloss") || target === "custom-formatter")
            ? "gloss"
            : null;
  const [navigation, setNavigation] = useState({
    hash,
    view: targetView ?? (desktopCapabilities.gloss ? "gloss" : "ripple"),
  });
  if (hash !== navigation.hash) setNavigation({ hash, view: targetView ?? navigation.view });
  return (
    <SettingsPageContainer
      className="gap-5"
      searchTargetFallbacks={{
        "ripple-switch-times": "ripple-live-auto",
        "ripple-library": "ripple-live-auto",
      }}
    >
      <Tabs.Root
        className="@container"
        value={navigation.view}
        onValueChange={(value) => {
          if (typeof value === "string") setNavigation({ hash, view: value });
        }}
      >
        <Tabs.List
          aria-label={gt`Custom settings`}
          className="mb-5 flex flex-wrap items-stretch gap-x-3 gap-y-2 border-b border-border/70 @sm:gap-7"
        >
          {desktopCapabilities.gloss && (
            <Tabs.Tab value="gloss" className={TAB_STYLE}>
              <PaintbrushIcon aria-hidden="true" />
              <T>Gloss</T>
            </Tabs.Tab>
          )}
          <Tabs.Tab value="ripple" className={TAB_STYLE}>
            <WavesIcon aria-hidden="true" />
            <T>Ripple</T>
          </Tabs.Tab>
          <Tabs.Tab value="sidebar" className={TAB_STYLE}>
            <PanelLeftIcon aria-hidden="true" />
            <T>Sidebar &amp; Composer</T>
          </Tabs.Tab>
          <Tabs.Tab value="devices" className={TAB_STYLE}>
            <MonitorIcon aria-hidden="true" />
            <T>Devices</T>
          </Tabs.Tab>
          <Tabs.Tab value="focus" className={TAB_STYLE}>
            <FocusIcon aria-hidden="true" />
            <T>Focus</T>
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="focus">
          <FocusSettings />
        </Tabs.Panel>
        {desktopCapabilities.gloss && (
          <Tabs.Panel value="gloss" keepMounted>
            <GlossSettings key={resetKey} active={navigation.view === "gloss"} />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="ripple" keepMounted>
          <RippleSettings key={resetKey} active={navigation.view === "ripple"} />
        </Tabs.Panel>
        <Tabs.Panel value="sidebar">
          <CustomSidebarAndComposerSettings />
        </Tabs.Panel>
        <Tabs.Panel value="devices">
          <CustomDeviceSettings />
        </Tabs.Panel>
      </Tabs.Root>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/60 pt-3">
        <CustomFrontendHealthStatus />
        {locked ? (
          <span className="text-xs text-muted-foreground">{gt`Preferences can be reset after Focus unlocks`}</span>
        ) : (
          <ResetCustomPreferences
            onReset={() => {
              resetCustom();
              resetDeviceIdentityPreferences();
              resetGroupSmartPreferences();
              setReading(DEFAULT_GLOSS_READING);
              setFormatter("colors");
              setGloss(DEFAULT_GLOSS_STYLE);
              setRipple({ switchMinutes: DEFAULT_RIPPLE_SWITCH_MINUTES });
              setPointerMode(DEFAULT_RIPPLE_POINTER_MODE);
              setLive(DEFAULT_RIPPLE_LIVE_SETTINGS);
              setResetKey((current) => current + 1);
            }}
          />
        )}
      </div>
    </SettingsPageContainer>
  );
}

function RippleSettings({ active }: { active: boolean }) {
  const gt = useGT();
  const messages = useMessages();
  const searchableSetting = useSearchableSetting();
  const [ripple, setRipple] = useRippleSettings();
  const [pointerMode, setPointerMode] = useRipplePointerMode();
  const [live, setLive] = useRippleLiveSettings();
  const [gallery, setGallery] = useState<RippleLibrary>(live.library ?? "all");
  const pool = LIBRARY_SCENES[live.library ?? "all"];
  const hasFavorites = pool.some((id) => live.favorites?.includes(id));
  const activeScene = useSyncExternalStore(subscribeToRippleLiveScene, getRippleLiveScene);
  const nextSwitch = useSyncExternalStore(subscribeToRippleLiveScene, getNextRippleLiveSwitch);
  const nextSwitchTime =
    nextSwitch === null
      ? null
      : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
          nextSwitch,
        );

  function chooseScene(scene: RippleSceneId) {
    setLive((current) => ({ ...current, selection: selectRippleLiveScene(scene) }));
  }

  return (
    <div className="space-y-5">
      <SettingsSection id="custom-mac-appearance" title={gt`Ripple`} hideTitle>
        <SettingsRow
          {...searchableSetting("ripple-live-scene")}
          description={
            nextSwitchTime ? gt`Your choice lasts until the next scheduled switch.` : undefined
          }
          devicePreference
          control={
            <Select
              value={activeScene}
              onValueChange={(value) => {
                const scene = RIPPLE_SCENES.find((id) => id === value);
                if (scene) chooseScene(scene);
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
        >
          {active && (
            <RippleSample scene={activeScene} label={messages(SCENE_LABELS[activeScene])} />
          )}
          <div
            role="group"
            aria-label={gt`Scene library`}
            className="mt-3 flex flex-wrap items-center gap-1"
          >
            {LIBRARIES.map((id) => (
              <Button
                key={id}
                size="compact"
                variant={gallery === id ? "secondary" : "ghost-muted"}
                aria-pressed={gallery === id}
                onClick={() => setGallery(id)}
              >
                {messages(LIBRARY_LABELS[id])}
              </Button>
            ))}
          </div>
          <div
            className={
              gallery === "all"
                ? "grid grid-cols-5 gap-2 py-3 @lg:grid-cols-10"
                : "grid grid-cols-3 gap-2 py-3 @lg:grid-cols-5"
            }
          >
            {LIBRARY_SCENES[gallery].map((scene) => {
              const index = SHEET_SCENES.findIndex((id) => id === scene);
              return (
                <SharedTooltipTrigger
                  key={scene}
                  label={messages(SCENE_LABELS[scene])}
                  render={
                    <button
                      type="button"
                      aria-label={messages(SCENE_LABELS[scene])}
                      aria-pressed={scene === activeScene}
                      data-scene-state={
                        live.favorites?.includes(scene)
                          ? "favorite"
                          : live.excluded?.includes(scene)
                            ? "excluded"
                            : undefined
                      }
                      onClick={() => chooseScene(scene)}
                      className="relative isolate data-[scene-state=excluded]:opacity-40 aspect-[48/31] cursor-pointer rounded-md ring-1 ring-border/60 ring-inset outline-none hover:ring-foreground/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:ring-2 aria-pressed:ring-primary aria-pressed:ring-inset"
                      style={
                        index < 0
                          ? undefined
                          : {
                              backgroundImage: `url(${sceneSheet})`,
                              backgroundSize: `${SHEET_COLUMNS * 100}% ${SHEET_ROWS * 100}%`,
                              backgroundPosition: `${((index % SHEET_COLUMNS) * 100) / (SHEET_COLUMNS - 1)}% ${(Math.floor(index / SHEET_COLUMNS) * 100) / (SHEET_ROWS - 1)}%`,
                            }
                      }
                    />
                  }
                >
                  {index < 0 && <SceneThumbnail scene={scene} />}
                  {live.favorites?.includes(scene) && (
                    <span
                      className="absolute left-1 top-1 size-2 rounded-full bg-warning-foreground ring-1 ring-black/40"
                      aria-hidden
                    />
                  )}
                  {scene === activeScene ? (
                    <CheckIcon
                      aria-hidden="true"
                      className="absolute right-1 bottom-1 size-4 rounded-full bg-primary p-0.5 text-primary-foreground"
                    />
                  ) : null}
                </SharedTooltipTrigger>
              );
            })}
          </div>
        </SettingsRow>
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
        {live.automatic && (
          <SettingsRow
            {...searchableSetting("ripple-library")}
            devicePreference
            control={
              <Select
                value={live.library ?? "all"}
                onValueChange={(value) => {
                  const library = LIBRARIES.find((id) => id === value);
                  if (!library) return;
                  setGallery(library);
                  setLive((current) => ({
                    ...current,
                    library,
                    selection: null,
                    favoritesOnly: Boolean(
                      current.favoritesOnly &&
                      LIBRARY_SCENES[library].some((id) => current.favorites?.includes(id)),
                    ),
                  }));
                }}
              >
                <SelectTrigger size="sm" aria-label={gt`Rotation library`}>
                  <SelectValue>{messages(LIBRARY_LABELS[live.library ?? "all"])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {LIBRARIES.map((id) => (
                    <SelectItem
                      key={id}
                      value={id}
                      disabled={LIBRARY_SCENES[id].every((scene) => live.excluded?.includes(scene))}
                    >
                      {messages(LIBRARY_LABELS[id])}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            }
          />
        )}
        {live.automatic && (
          <SettingsRow
            {...searchableSetting("ripple-favorites")}
            devicePreference
            control={
              <Switch
                disabled={!hasFavorites}
                checked={Boolean(hasFavorites && live.favoritesOnly)}
                aria-label={gt`Rotate favorites only`}
                onCheckedChange={(favoritesOnly) => setLive((prev) => ({ ...prev, favoritesOnly }))}
              />
            }
          />
        )}
        {live.automatic ? (
          <RippleScheduleEditor
            times={ripple.switchMinutes}
            onSave={(switchMinutes) => setRipple({ switchMinutes })}
          />
        ) : null}
      </SettingsSection>
      <RippleControls active={active} scene={activeScene} />
      <SettingsSection title={gt`Interactions`}>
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
    </div>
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
            <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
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
                size="compact"
                onClick={() => setDraft(DEFAULT_RIPPLE_SWITCH_MINUTES.map(timeValue))}
              >
                <T>Reset times</T>
              </Button>
              <Button type="button" variant="outline" size="compact" onClick={closeEditor}>
                <T>Cancel</T>
              </Button>
              <Button type="submit" size="compact" disabled={unchanged || schedule === null}>
                <T>Save schedule</T>
              </Button>
            </div>
          </form>
        ) : null}
      </CollapsiblePanel>
    </Collapsible>
  );
}
