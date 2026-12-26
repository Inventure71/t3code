import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Schema from "effect/Schema";
import { isCustomDesktopFrontend } from "../../customDesktopFrontend";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";

const STORAGE_KEY = "t3code:sidebar:group-smart-view";
const GroupPreferences = Schema.Record(
  Schema.String,
  Schema.Struct({
    enabled: Schema.optionalKey(Schema.Boolean),
    lastVisited: Schema.optionalKey(Schema.String),
    recentVisits: Schema.optionalKey(Schema.Array(Schema.String)),
  }),
);
export type GroupSmartPreferences = typeof GroupPreferences.Type;

export function useGroupSmartPreferences() {
  const [values, setValues] = useLocalStorage(STORAGE_KEY, {}, GroupPreferences);
  const toggle = (groupId: string) =>
    setValues((current) => ({
      ...current,
      [groupId]: { ...current[groupId], enabled: current[groupId]?.enabled === false },
    }));
  return [values, toggle] as const;
}

export function isNormalGroupMember(thread: EnvironmentThreadShell, now: string) {
  return (
    thread.archivedAt === null &&
    thread.settledOverride !== "settled" &&
    !effectiveSnoozed(thread, { now }) &&
    !isThreadWorking(thread)
  );
}

export function recentGroupVisits(preference: GroupSmartPreferences[string] | undefined) {
  return preference?.recentVisits ?? (preference?.lastVisited ? [preference.lastVisited] : []);
}

export function rememberGroupVisit(thread: EnvironmentThreadShell | null | undefined) {
  if (
    !isCustomDesktopFrontend ||
    !thread?.group ||
    !isNormalGroupMember(thread, new Date().toISOString())
  )
    return;
  const groupId = thread.group.id;
  const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const values = readLocalStorageValue(STORAGE_KEY, {}, GroupPreferences);
  const preference = values[groupId];
  const recent = recentGroupVisits(preference);
  if (recent[0] === key) return;
  writeLocalStorageValue(
    STORAGE_KEY,
    {
      ...values,
      [groupId]: {
        ...preference,
        recentVisits: [key, ...recent.filter((visited) => visited !== key)],
      },
    },
    {},
    GroupPreferences,
  );
}

export function resetGroupSmartPreferences() {
  const values = readLocalStorageValue(STORAGE_KEY, {}, GroupPreferences);
  const recent: GroupSmartPreferences = Object.fromEntries(
    Object.entries(values).flatMap(([groupId, { lastVisited, recentVisits }]) =>
      lastVisited === undefined && recentVisits === undefined
        ? []
        : [
            [
              groupId,
              {
                ...(lastVisited === undefined ? {} : { lastVisited }),
                ...(recentVisits === undefined ? {} : { recentVisits }),
              },
            ],
          ],
    ),
  );
  writeLocalStorageValue(STORAGE_KEY, recent, {}, GroupPreferences);
}
