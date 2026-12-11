import { resolveSidebarRowLayout, type SidebarRowLayout } from "../threadRowLayout.ts";
import type { ThreadGroup } from "@t3tools/contracts";
import {
  legacyThreadPullRequestKey,
  resolveThreadCurrentPullRequestLink,
  threadPullRequestKeyOf,
  visibleThreadPullRequests,
} from "../threadPullRequests.ts";
import { hasUnseenRunFailure } from "./threadSettled.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { ThreadListSection } from "./threadList.ts";

type Grouped = { readonly group?: ThreadGroup | null | undefined };

export function threadGroups<T extends Grouped>(threads: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const thread of threads) {
    if (!thread.group) continue;
    const members = groups.get(thread.group.id);
    if (members) members.push(thread);
    else groups.set(thread.group.id, [thread]);
  }
  return groups;
}

// Each block takes its highest member's position in the shelf order. With `groupsFirst`, the
// blocks keep that order but list before every ungrouped thread. Pinned keeps the order of its
// pins, and Settled the order it pages in, so neither asks for it.
export function adjacentGroupMembers<T extends Grouped>(
  threads: readonly T[],
  groupsFirst = false,
): readonly T[] {
  const groups = threadGroups(threads);
  if (groups.size === 0) return threads;
  if (groupsFirst)
    return [...groups.values()].flat().concat(threads.filter((thread) => !thread.group));
  const result: T[] = [];
  for (const thread of threads) {
    if (!thread.group) result.push(thread);
    else {
      const members = groups.get(thread.group.id);
      if (members) result.push(...members);
      groups.delete(thread.group.id);
    }
  }
  return result;
}

// A pinned member keeps the whole group in Pinned. Snoozed and settled members are not passed in:
// those decisions stay per thread.
export function placePinnedGroups<T extends Grouped>(pinned: T[], active: T[]) {
  const pinnedGroups = new Set<string>();
  for (const thread of pinned) if (thread.group) pinnedGroups.add(thread.group.id);
  if (pinnedGroups.size === 0) return;
  const stay: T[] = [];
  for (const thread of active.splice(0)) {
    (thread.group && pinnedGroups.has(thread.group.id) ? pinned : stay).push(thread);
  }
  active.push(...stay);
}

type InboxMember = Grouped &
  Pick<
    EnvironmentThreadShell,
    | "hasActionableProposedPlan"
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "interactionMode"
    | "latestRun"
    | "pendingSubagentRequest"
    | "runtime"
  > & {
    readonly pendingGuestMessageCount?: number | undefined;
    readonly lastVisitedAt?: string | null | undefined;
  };

function needsAttention(thread: InboxMember) {
  return (
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    hasUnseenRunFailure(thread) ||
    // A usage limit, or a failure with no failed run to date it, stays until the user acts.
    (thread.runtime?.status === "failed" &&
      (thread.runtime.lastErrorClass === "usage_limit" || thread.latestRun?.status !== "failed")) ||
    (thread.interactionMode === "plan" && thread.hasActionableProposedPlan)
  );
}

// Moves each group to one inbox shelf. A pinned member keeps the whole group in Pinned. Otherwise
// a working member hides the group in Working until a member needs attention. Snoozed and settled
// members are not passed in: those decisions stay per thread.
export function placeInboxGroups<T extends InboxMember>(
  pinned: T[],
  active: T[],
  working: T[],
  keepWorkingGroupPlace: boolean | undefined,
) {
  const activeWorking = new Set<T>();
  if (keepWorkingGroupPlace === undefined) {
    placePinnedGroups(pinned, active);
    return activeWorking;
  }

  const pinnedGroups = new Set<string>();
  for (const thread of pinned) if (thread.group) pinnedGroups.add(thread.group.id);
  const workingGroups = new Set<string>();
  for (const thread of working) {
    if (thread.group && !pinnedGroups.has(thread.group.id)) workingGroups.add(thread.group.id);
  }
  if (pinnedGroups.size === 0 && workingGroups.size === 0) return activeWorking;
  // A member can ask while it still works: a guest message waits on a running thread.
  for (const shelf of [active, working]) {
    for (const thread of shelf) {
      if (thread.group && needsAttention(thread)) workingGroups.delete(thread.group.id);
    }
  }
  const shelves = [pinned, active, working];
  for (const [index, threads] of shelves.map((shelf) => shelf.splice(0)).entries()) {
    for (const thread of threads) {
      const id = thread.group?.id;
      if (keepWorkingGroupPlace && id !== undefined && workingGroups.has(id)) {
        active.push(thread);
        if (index === 2) {
          working.push(thread);
          activeWorking.add(thread);
        }
        continue;
      }
      const shelf =
        id === undefined
          ? shelves[index]!
          : pinnedGroups.has(id)
            ? pinned
            : workingGroups.has(id)
              ? working
              : active;
      shelf.push(thread);
    }
  }
  return activeWorking;
}

type GroupMember = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "projectId"
  | "modelSelection"
  | "pullRequests"
  | "linkedPullRequest"
  | "branchPullRequest"
>;

function pullRequestIdentity(thread: GroupMember) {
  // Every shown link counts: a row with a second pull request shows a badge its sibling does not.
  if (thread.pullRequests && resolveThreadCurrentPullRequestLink(thread.pullRequests)) {
    return visibleThreadPullRequests(thread.pullRequests)
      .map(threadPullRequestKeyOf)
      .sort()
      .join("\n");
  }
  const legacy = thread.linkedPullRequest ?? thread.branchPullRequest;
  return legacy ? threadPullRequestKeyOf(legacyThreadPullRequestKey(legacy)) : null;
}

/** The traits that differ between the members of a group. Mobile rows show only these. */
export interface GroupDifferences {
  readonly environment: boolean;
  readonly model: boolean;
  readonly pullRequest: boolean;
  readonly project: boolean;
  /** Two or more traits differ, so they take a line under the title. */
  readonly multiline: boolean;
  readonly layout: SidebarRowLayout;
}

// One shared object for each combination, so a row re-renders only when its traits change.
const DIFFERENCES: readonly GroupDifferences[] = Array.from({ length: 16 }, (_, mask) => {
  const [environment, model, pullRequest, project] = [1, 2, 4, 8].map((bit) => (mask & bit) !== 0);
  const multiline = Number(environment) + Number(model) + Number(pullRequest) > 1;
  const top = [
    ...(project ? ["projectIcon"] : []),
    "title",
    ...(pullRequest ? ["pullRequest"] : []),
  ];
  const detail = [...(environment ? ["environment:wide"] : []), ...(model ? ["agents"] : [])];
  return {
    environment: environment!,
    model: model!,
    pullRequest: pullRequest!,
    project: project!,
    multiline,
    // An item takes its first place, so a trait placed above is not hidden.
    layout: resolveSidebarRowLayout({
      top: multiline ? top : [...top, ...detail],
      bottom: multiline ? detail : [],
      keep: multiline ? ["bottom"] : [],
      hidden: [
        "projectIcon",
        "projectName",
        "environment",
        "branch",
        "terminals",
        "subagents",
        "pullRequest",
        "issues",
        "agents",
        "time",
      ],
    }),
  };
});

function groupDifferences<T extends GroupMember>(
  members: readonly T[],
  projectKey: (thread: T) => string,
): GroupDifferences {
  const first = members[0]!;
  const pullRequest = pullRequestIdentity(first);
  const differs = (same: (thread: T) => boolean) => members.some((thread) => !same(thread));
  return DIFFERENCES[
    (differs((t) => t.environmentId === first.environmentId) ? 1 : 0) |
      (differs(
        (t) =>
          t.modelSelection.model === first.modelSelection.model &&
          t.modelSelection.instanceId === first.modelSelection.instanceId,
      )
        ? 2
        : 0) |
      (differs((t) => pullRequestIdentity(t) === pullRequest) ? 4 : 0) |
      (differs((t) => projectKey(t) === projectKey(first)) ? 8 : 0)
  ]!;
}

export interface ThreadGroupRow {
  /** The group name and member count, on the first row of the group only. */
  readonly heading: string | null;
  readonly differences: GroupDifferences;
}

export function groupRowsEqual(a: ThreadGroupRow | undefined, b: ThreadGroupRow | undefined) {
  return a === b || (a?.heading === b?.heading && a?.differences === b?.differences);
}

// Native virtual lists render a heading with the first row so that shelf offsets
// and swipe targets still refer to individual threads. `loaded` is every loaded thread of the
// shelf when `threads` is one page of it: a group with members below the page counts as "3+".
export function threadGroupRows(
  threads: readonly EnvironmentThreadShell[],
  loaded: readonly EnvironmentThreadShell[] = threads,
) {
  const rows = new Map<EnvironmentThreadShell, ThreadGroupRow>();
  const loadedGroups = loaded === threads ? null : threadGroups(loaded);
  for (const [id, members] of threadGroups(threads)) {
    const differences = groupDifferences(members, (t) => `${t.environmentId}:${t.projectId}`);
    const more = (loadedGroups?.get(id)?.length ?? 0) > members.length ? "+" : "";
    for (const thread of members) {
      rows.set(thread, {
        heading:
          thread === members[0] ? `${thread.group!.name}  ·  ${members.length}${more}` : null,
        differences,
      });
    }
  }
  return rows;
}

export function threadHasVisiblePullRequest(thread: GroupMember) {
  return (
    resolveThreadCurrentPullRequestLink(thread.pullRequests) !== null ||
    thread.linkedPullRequest != null ||
    thread.branchPullRequest != null
  );
}

// Snoozed and Settled hold threads set aside, so their groups start collapsed.
const threadGroupStartsCollapsed = (section: ThreadListSection) =>
  section === "snoozed" || section === "settled";

// A saved key is a group toggled away from how its section starts. Pinned and Active cannot
// list the same group together, so sharing the bare group id preserves the state across
// pin/unpin. Parked shelves keep section-scoped keys so toggling there never collapses or
// expands the same group above.
function threadGroupCollapseKey(section: ThreadListSection, groupId: string) {
  return threadGroupStartsCollapsed(section) ? `${section}:${groupId}` : groupId;
}

export function threadGroupCollapsed(
  section: ThreadListSection,
  groupId: string,
  toggled: ReadonlySet<string> | undefined,
) {
  return (
    (toggled?.has(threadGroupCollapseKey(section, groupId)) ?? false) !==
    threadGroupStartsCollapsed(section)
  );
}

const MAX_TOGGLED_THREAD_GROUPS = 200;

/** Flips a group's saved toggle. Ids the list does not show stay saved; the cap bounds storage. */
export function toggleThreadGroupCollapse(
  toggled: readonly string[],
  section: ThreadListSection,
  groupId: string,
): string[] {
  const key = threadGroupCollapseKey(section, groupId);
  return toggled.includes(key)
    ? toggled.filter((id) => id !== key)
    : [...toggled, key].slice(-MAX_TOGGLED_THREAD_GROUPS);
}

type Listed = Grouped & {
  readonly archivedAt: string | null;
  readonly settledOverride: "settled" | "active" | null;
};

/**
 * The groups a thread can join: one per id among the unarchived `threads`, by name. A group
 * whose members have all settled is left out; reopen it to add threads again.
 */
export function listedThreadGroups(threads: readonly Listed[]): ThreadGroup[] {
  return [...threadGroups(threads.filter((thread) => thread.archivedAt === null)).values()]
    .filter((members) => members.some((thread) => thread.settledOverride !== "settled"))
    .map((members) => members[0]!.group!)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * `listedThreadGroups` that returns the previous array while the groups and their names stay
 * the same, so list rows that take it re-render only when a group changes.
 */
export function createListedThreadGroupsCache() {
  let previous: ThreadGroup[] = [];
  let previousKey = "";
  return (threads: readonly Listed[]) => {
    const groups = listedThreadGroups(threads);
    const key = groups.map((group) => `${group.id}\u0000${group.name}`).join("\n");
    if (key !== previousKey) {
      previous = groups;
      previousKey = key;
    }
    return previous;
  };
}

/** A rename or ungroup covers every member, including threads a filter hides. */
export function threadGroupEditTargets<T extends Listed>(
  threads: readonly T[],
  groupId: string,
): T[] {
  return threads.filter((thread) => thread.group?.id === groupId && thread.archivedAt === null);
}

/** A typed group name the contract accepts, or null when nothing is left. */
export function threadGroupName(raw: string) {
  const name = raw
    .replace(/\p{Cc}/gu, " ")
    .trim()
    .slice(0, 80)
    .trim();
  return name.length > 0 ? name : null;
}
