import * as Schema from "effect/Schema";
import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  useLocalStorage,
} from "./hooks/useLocalStorage";

const STORAGE_KEY = "t3code:custom-frontend-preferences";
export const GLOSS_SHORTCUTS = ["⌘⌥⇧", "⌃⌘⇧", "⌥⇧", "off"] as const;
export const FOCUS_SCOPES = ["thread", "project", "active"] as const;
export const STASH_SCOPES = ["thread", "group", "project", "all"] as const;
export type StashScope = (typeof STASH_SCOPES)[number];

const Preferences = Schema.Struct({
  showUrgentThreads: Schema.optionalKey(Schema.Boolean),
  workingInsideGroups: Schema.optionalKey(Schema.Boolean),
  keepWorkingGroupPlace: Schema.optionalKey(Schema.Boolean),
  groupWorkingThreads: Schema.optionalKey(Schema.Boolean),
  showGroupRunningCounts: Schema.optionalKey(Schema.Boolean),
  showThreadGroupIcons: Schema.optionalKey(Schema.Boolean),
  twoLineThreadPills: Schema.optionalKey(Schema.Boolean),
  smartGroupView: Schema.optionalKey(Schema.Boolean),
  stashScope: Schema.optionalKey(Schema.Literals(STASH_SCOPES)),
  keepLastVisitedInSmartView: Schema.optionalKey(Schema.Boolean),
  focusMinutes: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1440 })),
  ),
  focusKeep: Schema.optionalKey(Schema.Boolean),
  focusEmergency: Schema.optionalKey(Schema.Boolean),
  focusNotify: Schema.optionalKey(Schema.Boolean),
  focusAutoLock: Schema.optionalKey(Schema.Boolean),
  focusCountdown: Schema.optionalKey(Schema.Boolean),
  focusScope: Schema.optionalKey(Schema.Literals(FOCUS_SCOPES)),
  focusSidebar: Schema.optionalKey(Schema.Boolean),
  focusRipple: Schema.optionalKey(Schema.Boolean),
  focusTools: Schema.optionalKey(Schema.Boolean),
  focusReading: Schema.optionalKey(Schema.Boolean),
  glossShortcut: Schema.optionalKey(Schema.Literals(GLOSS_SHORTCUTS)),
  warmGlossReplies: Schema.optionalKey(Schema.Boolean),
});

type PreferenceOverrides = typeof Preferences.Type;

const DEFAULT_CUSTOM_FRONTEND_PREFERENCES = {
  showUrgentThreads: true,
  workingInsideGroups: true,
  keepWorkingGroupPlace: true,
  groupWorkingThreads: true,
  showGroupRunningCounts: true,
  showThreadGroupIcons: true,
  twoLineThreadPills: true,
  smartGroupView: true,
  stashScope: "project",
  keepLastVisitedInSmartView: true,
  focusMinutes: 25,
  focusKeep: true,
  focusEmergency: false,
  focusNotify: true,
  focusAutoLock: false,
  focusCountdown: true,
  focusScope: "project",
  focusSidebar: true,
  focusRipple: true,
  focusTools: false,
  focusReading: true,
  glossShortcut: GLOSS_SHORTCUTS[0],
  warmGlossReplies: true,
} satisfies Required<PreferenceOverrides>;

export function readCustomFrontendPreferences() {
  return {
    ...DEFAULT_CUSTOM_FRONTEND_PREFERENCES,
    ...readLocalStorageValue(STORAGE_KEY, {}, Preferences),
  };
}

export const subscribeCustomFrontendPreferences = (onChange: () => void) =>
  subscribeLocalStorageKey(STORAGE_KEY, onChange);

export function useCustomFrontendPreferences() {
  const [values, setValues] = useLocalStorage(STORAGE_KEY, {}, Preferences);
  return [
    { ...DEFAULT_CUSTOM_FRONTEND_PREFERENCES, ...values },
    (patch: PreferenceOverrides) => setValues((current) => ({ ...current, ...patch })),
    () => setValues({}),
  ] as const;
}
