import { useLockdown } from "../../customFocus";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  threadGroupPinnable,
  threadGroupPullRequestCount,
  threadGroups,
  type ThreadGroupDestination,
} from "@t3tools/client-runtime/state/thread-groups";
import {
  canSnooze,
  hasQueuedTurnStart,
  QUEUED_TURN_START_GRACE_MS,
} from "@t3tools/client-runtime/state/thread-settled";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as Schema from "effect/Schema";
import { useLayoutEffect, useState } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useDeadlinePassed } from "../../hooks/useDeadline";
import { observeResize } from "~/lib/observeResize";
import { useUiStateStore } from "../../uiStateStore";
import { isCustomDesktopFrontend } from "../../customDesktopFrontend";
import { pickSnoozePreset, resolveSnoozePresets, type SnoozePreset } from "../Sidebar.snooze";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { ThreadGroup } from "@t3tools/contracts/orchestrationV2";
import type { ProjectIconColor } from "@t3tools/contracts/project";
import { T, useGT, useMessages, part, plural } from "gt-react";
import {
  ActivityIcon,
  AlarmClockOffIcon,
  ClockIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  EllipsisIcon,
  EyeIcon,
  ListTreeIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  Undo2Icon,
  UngroupIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import { ThreadGroupIcon } from "../ProjectFavicon";
import { projectIconTintClassName } from "../../projectIconColors";
import {
  animateSidebarLayoutChanges,
  resolveThreadLastVisitedAt,
  type SidebarSection,
} from "../Sidebar.logic";
import {
  SIDEBAR_GROUP_DRAG_OFFSET,
  SIDEBAR_SORTABLE_DRAG_DISABLED,
  SIDEBAR_SORTABLE_DRAG_ENABLED,
  SnoozeWakeLabel,
  TopStatusIcon,
  resolveThreadStatusPresentation,
} from "./SidebarThreadRow";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { resolveGroupView, type GroupAttention } from "./groupVisibility";
import {
  isNormalGroupMember,
  recentGroupVisits,
  useGroupSmartPreferences,
  type GroupSmartPreferences,
} from "./groupSmartPreferences";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
  MenuSub,
  MenuSubTrigger,
  MenuSubPopup,
  MenuItemDetail,
} from "../ui/menu";

type Thread = EnvironmentThreadShell;
interface Outline {
  readonly id: string;
  readonly group: ThreadGroup;
  readonly members: readonly Thread[];
  readonly displayMembers: readonly Thread[];
  readonly workingMembers: ReadonlySet<Thread>;
  readonly workingDividerBefore: string | undefined;
  readonly shelfMembers: readonly Thread[];
  readonly lastVisibleMember: Thread | undefined;
  /** The Settled page lists only some of the group's loaded settled threads. */
  readonly partial: boolean;
  readonly section: SidebarSection;
  readonly active: boolean;
  readonly collapsed: boolean;
  readonly smartAvailable: boolean;
  readonly smart: boolean;
  readonly hasUnread: boolean;
  readonly visibleKeys: ReadonlySet<string>;
  readonly attentionCount: number;
  readonly sharedWakeAt: string | null;
}

// Lower is more urgent. A status left out, like offline, leaves the heading its count.
const HEADING_STATUS_RANK: Partial<Record<ThreadListStatus, number>> = {
  input: 0,
  approval: 1,
  request: 2,
  limited: 2,
  failed: 3,
  preparing: 4,
  working: 4,
  waiting: 5,
};
const UNREAD_DONE_RANK = 6;

/** The status of the member whose row status is most urgent, or null when none has one. */
function resolveHeadingStatus(
  members: readonly Thread[],
  localLastVisitedAtById: Readonly<Record<string, string>>,
) {
  let best: { status: ThreadListStatus; unread: boolean; goal: boolean; rank: number } | null =
    null;
  for (const thread of members) {
    const lastVisitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      localLastVisitedAtById[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
    );
    const row = { ...thread, lastVisitedAt };
    const status = resolveThreadListRowStatus(row);
    const unread = status === "ready" && hasUnseenCompletion(row);
    const rank =
      status === "ready" ? (unread ? UNREAD_DONE_RANK : undefined) : HEADING_STATUS_RANK[status];
    if (rank !== undefined && (best === null || rank < best.rank)) {
      best = { status, unread, goal: thread.goal?.status === "active", rank };
    }
  }
  return best;
}

/** The group of a heading's row id. Undefined for a thread row. */
export const outlineGroupId = (rowId: string) => /^group:[a-z]+:(.+)$/.exec(rowId)?.[1];
/** The section a heading's row id lists in. */
export const outlineSection = (rowId: string) => /^group:([a-z]+):/.exec(rowId)?.[1];

// Custom mode keeps its saved shelf behavior. Stock Snoozed and Settled start collapsed.
function startsCollapsed(section: SidebarSection) {
  return !isCustomDesktopFrontend && (section === "snoozed" || section === "settled");
}

// Pinned and Active cannot list the same group together, so sharing the Active key
// preserves collapse state across pin/unpin and keeps existing saved entries working.
// Parked shelves (Snoozed, Settled) keep section-scoped keys so toggling there never
// collapses or expands the same group above the viewport.
function collapseKey(section: SidebarSection, groupId: string) {
  return `group:${section === "pinned" ? "active" : section}:${groupId}`;
}

function storedCollapseKey(id: string) {
  return id.includes(":")
    ? id.replace(/^group:pinned:/, "group:active:")
    : collapseKey("active", id);
}

// One outline for each group in each section. `toggled` holds collapse keys.
function sidebarOutlines(
  sections: ReadonlyArray<readonly [SidebarSection, readonly Thread[]]>,
  toggled: ReadonlySet<string>,
  activeKey: string | null,
  settledThreads: readonly Thread[],
  loadedThreads: readonly Thread[],
  detachedWorkingKeys: ReadonlySet<string>,
  attention: GroupAttention | null,
  smartAvailable: boolean,
  preferences: GroupSmartPreferences,
  keepLastVisited: boolean,
  snoozeNow: string,
  groupedWorkingThreads?: ReadonlySet<Thread>,
  workingExpanded?: boolean,
) {
  const result = new Map<string, Outline>();
  const settledGroups = threadGroups(settledThreads);
  // A group's icon lives on its members; the first that has one shows in every section.
  const groupIcons = new Map<string, NonNullable<ThreadGroup["icon"]>>();
  for (const thread of loadedThreads) {
    if (thread.group?.icon && !groupIcons.has(thread.group.id))
      groupIcons.set(thread.group.id, thread.group.icon);
  }
  for (const [section, threads] of sections) {
    for (const [groupId, members] of threadGroups(threads)) {
      const keys = members.map((t) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id)));
      const id = `group:${section}:${groupId}`;
      const group = members[0]!.group!;
      const icon = groupIcons.get(groupId);
      const shelfKeys = keys.filter((key) => !detachedWorkingKeys.has(key));
      const shelfMembers = members.filter((_, index) => !detachedWorkingKeys.has(keys[index]!));
      const workingMembers = new Set(
        groupedWorkingThreads?.size && (section === "active" || section === "pinned")
          ? shelfMembers.filter((thread) => groupedWorkingThreads.has(thread))
          : [],
      );
      const displayMembers = workingMembers.size
        ? [...members.filter((member) => !workingMembers.has(member)), ...workingMembers]
        : members;
      const isCollapsed = toggled.has(collapseKey(section, groupId)) !== startsCollapsed(section);
      const preference = preferences[groupId];
      const smart = smartAvailable && preference?.enabled !== false;
      const eligibleKeys =
        isCollapsed && smart && keepLastVisited && (section === "active" || section === "pinned")
          ? new Set(
              members.flatMap((member, index) =>
                !detachedWorkingKeys.has(keys[index]!) && isNormalGroupMember(member, snoozeNow)
                  ? [keys[index]!]
                  : [],
              ),
            )
          : null;
      const view = resolveGroupView({
        collapsed: isCollapsed,
        smart,
        memberKeys: shelfKeys,
        attention,
        lastVisitedKey: eligibleKeys
          ? (recentGroupVisits(preference).find((key) => eligibleKeys.has(key)) ?? null)
          : null,
        openKey: activeKey,
      });
      // Visits can predate the group or come from another device. Only fill an
      // otherwise empty Smart view when we have a real visit to an eligible row.
      if (eligibleKeys && view.visibleKeys.size === 0) {
        let latest = -Infinity;
        let fallback: string | undefined;
        for (const [index, member] of members.entries()) {
          const key = keys[index]!;
          if (!eligibleKeys.has(key) || !member.lastVisitedAt) continue;
          const visit = Date.parse(member.lastVisitedAt);
          if (visit > latest) {
            latest = visit;
            fallback = key;
          }
        }
        if (fallback) view.visibleKeys.add(fallback);
      }
      if (!isCustomDesktopFrontend && activeKey !== null && shelfKeys.includes(activeKey))
        view.visibleKeys.add(activeKey);
      for (const member of workingMembers) {
        const key = scopedThreadKey(scopeThreadRef(member.environmentId, member.id));
        if (workingExpanded) view.visibleKeys.add(key);
        else view.visibleKeys.delete(key);
      }
      const visibleMembers = displayMembers.filter((member) =>
        view.visibleKeys.has(scopedThreadKey(scopeThreadRef(member.environmentId, member.id))),
      );
      const firstWorking = visibleMembers.find((member) => workingMembers.has(member));
      const outline = {
        id,
        ...view,
        group: icon ? { ...group, icon } : group,
        section,
        members,
        displayMembers,
        workingMembers,
        workingDividerBefore:
          firstWorking && visibleMembers[0] !== firstWorking
            ? scopedThreadKey(scopeThreadRef(firstWorking.environmentId, firstWorking.id))
            : undefined,
        shelfMembers,
        lastVisibleMember: visibleMembers.at(-1),
        partial:
          section === "settled" && (settledGroups.get(groupId)?.length ?? 0) > members.length,
        active: activeKey !== null && keys.includes(activeKey),
        collapsed: isCollapsed,
        smartAvailable,
        smart,
        sharedWakeAt:
          section === "snoozed" && members.every((t) => t.snoozedUntil === members[0]!.snoozedUntil)
            ? (members[0]!.snoozedUntil ?? null)
            : null,
      };
      for (const key of keys) result.set(key, outline);
    }
  }
  return result;
}

const COLLAPSED_GROUPS_KEY = "t3code:sidebar:collapsed-groups";
const CollapsedGroupIds = Schema.Array(Schema.String);
const MAX_COLLAPSED_GROUPS = 200;
const NO_COLLAPSED_GROUPS: ReadonlyArray<string> = [];

/**
 * The sidebar's group outlines and the collapse state they depend on. This is a hook so that
 * its maps are frozen for the sidebar: a map built in the sidebar's render and read on both
 * sides of a hook call stops the compiler from caching the drag callbacks.
 */
export function useSidebarOutlines(input: {
  readonly sections: ReadonlyArray<readonly [SidebarSection, readonly Thread[]]>;
  readonly routeKey: string | null;
  readonly revealToken?: string | undefined;
  readonly attention: GroupAttention | null;
  readonly smartAvailable: boolean;
  readonly keepLastVisited: boolean;
  readonly groupedWorkingThreads: ReadonlySet<Thread>;
  readonly workingExpanded: boolean;
  readonly snoozeNow: string;
  readonly projectedWorking: readonly Thread[];
  readonly detachedWorkingKeys: ReadonlySet<string>;
  /** Every thread key the sections list, in order. */
  readonly threadKeys: readonly string[];
  /** Every loaded settled thread, to tell a group the Settled page shows in part. */
  readonly settledThreads: readonly Thread[];
  /** Every loaded thread, so a heading finds its group's icon in a closed section. */
  readonly loadedThreads: readonly Thread[];
}) {
  const { routeKey, threadKeys } = input;
  const [stored, setStored] = useLocalStorage(
    COLLAPSED_GROUPS_KEY,
    NO_COLLAPSED_GROUPS,
    CollapsedGroupIds,
  );
  // Opening a thread in a collapsed group shows the group and keeps the saved choice.
  const [revealedCollapseKey, setRevealedCollapseKey] = useState<string | null>(null);
  const savedCollapsed = new Set(stored.map(storedCollapseKey));
  const collapsed = new Set([...savedCollapsed].filter((key) => key !== revealedCollapseKey));
  const [preferences, toggleSmartView] = useGroupSmartPreferences();
  const toggleGroup = (outline: Outline) => {
    const key = collapseKey(outline.section, outline.group.id);
    if (outline.collapsed !== startsCollapsed(outline.section)) {
      setStored((ids) => ids.filter((id) => storedCollapseKey(id) !== key));
    } else if (revealedCollapseKey === key && savedCollapsed.has(key)) {
      setRevealedCollapseKey(null);
    } else {
      setStored((ids) => [...ids, key].slice(-MAX_COLLAPSED_GROUPS));
    }
  };
  const outlines = sidebarOutlines(
    input.sections,
    collapsed,
    routeKey,
    input.settledThreads,
    input.loadedThreads,
    input.detachedWorkingKeys,
    input.attention,
    input.smartAvailable,
    preferences,
    input.keepLastVisited,
    input.snoozeNow,
    input.groupedWorkingThreads,
    input.workingExpanded,
  );
  const workingOutlines = sidebarOutlines(
    [["working", input.projectedWorking]],
    collapsed,
    routeKey,
    [],
    input.loadedThreads,
    new Set(),
    input.attention,
    input.smartAvailable,
    preferences,
    input.keepLastVisited,
    input.snoozeNow,
  );
  const visibleOutline = (key: string) =>
    input.detachedWorkingKeys.has(key) ? workingOutlines.get(key) : outlines.get(key);
  // The route can arrive before its thread loads, so it stays pending until its row is listed.
  const routeMarker = routeKey === null ? null : `${routeKey}:${input.revealToken ?? ""}`;
  const [previousRoute, setPreviousRoute] = useState<string | null>(null);
  if (previousRoute !== routeMarker) {
    const outline = routeKey ? visibleOutline(routeKey) : undefined;
    const key = outline ? collapseKey(outline.section, outline.group.id) : null;
    if (
      isCustomDesktopFrontend &&
      routeKey &&
      outline?.collapsed &&
      !outline.smart &&
      !outline.visibleKeys.has(routeKey)
    )
      setRevealedCollapseKey(key);
    else if (revealedCollapseKey !== null && key !== revealedCollapseKey)
      setRevealedCollapseKey(null);
    if (routeKey === null || outline || threadKeys.includes(routeKey))
      setPreviousRoute(routeMarker);
  }
  const displayThreadKeys =
    input.groupedWorkingThreads.size > 0
      ? threadKeys.flatMap((key) => {
          const outline = outlines.get(key);
          if (!outline?.workingMembers.size) return [key];
          const first = outline.members[0]!;
          return key === scopedThreadKey(scopeThreadRef(first.environmentId, first.id))
            ? outline.displayMembers.map((member) =>
                scopedThreadKey(scopeThreadRef(member.environmentId, member.id)),
              )
            : [];
        })
      : threadKeys;
  return {
    outlines,
    workingOutlines,
    /** By heading row id. */
    groupOutlines: new Map(
      [...outlines.values(), ...workingOutlines.values()].map((outline) => [outline.id, outline]),
    ),
    /** By group id. A group with rows in two sections has two outlines; either names it. */
    groupOutlinesByGroup: new Map(
      [...outlines.values()].map((outline) => [outline.group.id, outline]),
    ),
    toggleGroup,
    toggleSmartView,
    orderedThreadKeys:
      isCustomDesktopFrontend &&
      collapsed.size === 0 &&
      (input.workingExpanded || input.groupedWorkingThreads.size === 0)
        ? displayThreadKeys
        : displayThreadKeys.filter((key) => {
            const outline = visibleOutline(key);
            // The open thread stays in the order so settling it still finds the next thread.
            return key === routeKey || !outline || outline.visibleKeys.has(key);
          }),
  };
}

export function SidebarThreadGroup(props: {
  outline: Outline;
  showIcon: boolean;
  activity?: "waiting" | "working" | "finished" | undefined;
  runningCount?: number | undefined;
  canEdit: boolean;
  canSettle: boolean;
  canPin: boolean;
  /** Pins the threads under the heading, or in Pinned unpins every pinned thread of the group. */
  onPin: (outlineId: string) => void;
  /** Dragging the heading moves the group. */
  draggable: boolean;
  /** The drag left the list, so the heading stays in place. */
  contextDrag: boolean;
  onToggle: () => void;
  onToggleSmart: () => void;
  onSettle: () => void;
  timestampFormat: TimestampFormat;
  onSnooze: (choice: Pick<SnoozePreset, "snoozedUntil">) => void;
  onWake: () => void;
  onEdit: (action: "rename" | "dissolve") => void;
  /** Read when the menu opens: the projects and machines a new thread in the group can start in. */
  newThreadDestinations: () => readonly ThreadGroupDestination[];
  onNewThread: (projectRef: ScopedProjectRef) => void;
  tint: ProjectIconColor | undefined;
}) {
  const gt = useGT();
  const {
    group,
    active,
    collapsed,
    members,
    id,
    section,
    shelfMembers,
    attentionCount,
    smart,
    smartAvailable,
    hasUnread,
  } = props.outline;
  const settled = section === "settled";
  const snoozed = section === "snoozed";
  const m = useMessages();
  const [presets, setPresets] = useState<readonly SnoozePreset[]>([]);
  const pinnedThread = useLockdown();
  const [destinations, setDestinations] = useState<readonly ThreadGroupDestination[]>([]);
  const { environmentId } = members[0]!;
  const [menuOpen, setMenuOpen] = useState(false);
  // Right click opens the menu at the pointer; the ⋯ button opens it under the button.
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  // Read when the menu opens and advanced only at the edges of a member's
  // queued-turn grace, the one clock input to whether the group may snooze. The
  // grace spans both sides of the message time, so a message dated ahead by
  // another device's clock enters it later.
  const [snoozeGateNowMs, setSnoozeGateNowMs] = useState(0);
  const snoozeGateNow = new Date(snoozeGateNowMs).toISOString();
  let snoozeGateEdgeAt: number | null = null;
  if (menuOpen && !snoozed) {
    for (const member of members) {
      const messageAt = Date.parse(member.latestUserMessageAt ?? "");
      if (Number.isNaN(messageAt)) continue;
      if (!hasQueuedTurnStart(member, { now: member.latestUserMessageAt ?? "" })) continue;
      // The grace holds through its last millisecond, so it ends one after.
      for (const edgeAt of [
        messageAt - QUEUED_TURN_START_GRACE_MS,
        messageAt + QUEUED_TURN_START_GRACE_MS + 1,
      ]) {
        if (edgeAt <= snoozeGateNowMs) continue;
        if (snoozeGateEdgeAt === null || edgeAt < snoozeGateEdgeAt) snoozeGateEdgeAt = edgeAt;
      }
    }
  }
  const snoozeGateEdgePassed = useDeadlinePassed(snoozeGateEdgeAt);
  if (snoozeGateEdgePassed && snoozeGateEdgeAt !== null) {
    const edgeAt = snoozeGateEdgeAt;
    // Reading the clock in the updater moves past every edge that passed meanwhile
    // (e.g. across a laptop sleep) in one step.
    setSnoozeGateNowMs(() => Math.max(Date.now(), edgeAt));
  }
  const prepareMenu = () => {
    const now = new Date();
    setSnoozeGateNowMs(now.getTime());
    setDestinations(props.newThreadDestinations());
    if (!snoozed) setPresets(resolveSnoozePresets(now, props.timestampFormat, environmentId, m));
  };
  const sharedWake = props.outline.sharedWakeAt;
  const localLastVisitedAtById = useUiStateStore((state) =>
    collapsed ? state.threadLastVisitedAtById : null,
  );
  const headingStatus = localLastVisitedAtById
    ? resolveHeadingStatus(members, localLastVisitedAtById)
    : null;
  const status =
    !isCustomDesktopFrontend && headingStatus
      ? resolveThreadStatusPresentation(gt, { ...headingStatus, woke: false })
      : null;
  const pullRequestCount = isCustomDesktopFrontend ? 0 : threadGroupPullRequestCount(members);
  const pullRequestLabel = `${pullRequestCount}${props.outline.partial ? "+" : ""}`;
  const dot =
    isCustomDesktopFrontend && headingStatus
      ? headingStatus.status === "input" ||
        headingStatus.status === "approval" ||
        headingStatus.status === "request" ||
        headingStatus.status === "limited"
        ? "attention"
        : headingStatus.status === "failed"
          ? "failed"
          : headingStatus.unread
            ? "unread"
            : "working"
      : null;
  const runningCount = props.runningCount;
  const showAttention = smart && attentionCount > 0;
  const treeParent = section === "active" || section === "pinned" ? undefined : `shelf:${section}`;
  const runningLabel = runningCount ? gt`${{ count: runningCount }} running` : null;
  const { listeners, node, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: props.draggable ? SIDEBAR_SORTABLE_DRAG_ENABLED : SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  const dragging = isDragging && !props.contextDrag;
  const offset = dragging ? (transform?.y ?? 0) : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the lifted heading's offset to its member rows, so they move in the same frame
  useLayoutEffect(() => {
    const keys = new Set(
      members.map((t) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id))),
    );
    for (
      let row = node.current?.nextElementSibling;
      row instanceof HTMLElement &&
      (keys.has(row.dataset.threadItem ?? "") || row.dataset.groupWorkingDivider === id);
      row = row.nextElementSibling
    ) {
      if (row.dataset.groupWorkingDivider === id) {
        row.style.setProperty("translate", offset === null ? "" : `0 ${offset}px`);
      } else if (offset === null) row.style.removeProperty(SIDEBAR_GROUP_DRAG_OFFSET);
      else row.style.setProperty(SIDEBAR_GROUP_DRAG_OFFSET, `${offset}px`);
    }
  }, [id, members, node, offset]);
  return (
    <li
      ref={setNodeRef}
      // The gap above is padding: the drag preview sums row heights and ignores margins.
      className={cn(
        "group/thread-group relative flex h-9 shrink-0 list-none items-center pt-1",
        props.tint &&
          cn(
            "isolate before:absolute before:inset-x-0 before:top-1 before:bottom-0 before:-z-10 before:rounded-t-md",
            !props.outline.lastVisibleMember && "before:rounded-b-md",
            projectIconTintClassName(props.tint),
          ),
        dragging && "z-20 rounded-md bg-sidebar shadow-lg",
      )}
      style={{
        transform: props.contextDrag ? undefined : CSS.Translate.toString(transform),
        transition,
        visibility: !dragging && transform?.scaleY === 0 ? "hidden" : undefined,
      }}
      onContextMenu={(event) => {
        if (!event.currentTarget.contains(event.target as Node)) return;
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        // The keyboard menu key reports no pointer position.
        setMenuPoint(
          event.clientX === 0 && event.clientY === 0
            ? { x: bounds.left, y: bounds.bottom }
            : { x: event.clientX, y: event.clientY },
        );
        prepareMenu();
        setMenuOpen(true);
      }}
    >
      <div
        data-unread-results={hasUnread || undefined}
        className={cn(
          "flex h-full min-w-0 flex-1 items-stretch rounded-md",
          hasUnread && "inset-ring-1 inset-ring-success/40",
        )}
      >
        {smartAvailable ? (
          <button
            type="button"
            data-sidebar-row={id}
            data-sidebar-parent={treeParent}
            aria-expanded={!collapsed}
            aria-description={hasUnread ? gt`Contains unread results` : undefined}
            aria-label={
              collapsed
                ? gt`Expand group ${{ name: group.name }}`
                : gt`Collapse group ${{ name: group.name }}`
            }
            onClick={props.onToggle}
            className="flex w-7 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <ChevronDownIcon className={cn("size-3 text-icon-muted", collapsed && "-rotate-90")} />
          </button>
        ) : null}
        <button
          type="button"
          {...listeners}
          data-sidebar-row={smartAvailable ? undefined : id}
          data-sidebar-parent={smartAvailable ? undefined : treeParent}
          data-sidebar-action-for={smartAvailable ? id : undefined}
          aria-expanded={smartAvailable ? undefined : !collapsed}
          aria-pressed={smartAvailable ? smart : undefined}
          aria-description={showAttention ? gt`${{ count: attentionCount }} to see` : undefined}
          aria-label={smartAvailable ? gt`Smart view for ${{ name: group.name }}` : undefined}
          onClick={smartAvailable ? props.onToggleSmart : props.onToggle}
          className={cn(
            "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            "hover:bg-sidebar-row-hover",
            isCustomDesktopFrontend && "gap-1 px-1",
            active
              ? "text-sidebar-foreground"
              : "text-sidebar-foreground/75 hover:text-sidebar-foreground",
          )}
        >
          {!smartAvailable ? (
            <ChevronDownIcon
              className={cn("size-3 shrink-0 text-icon-muted", collapsed && "-rotate-90")}
            />
          ) : null}
          {group.icon ? (
            <ThreadGroupIcon icon={group.icon} className="size-4 shrink-0" />
          ) : props.showIcon ? (
            <ListTreeIcon aria-hidden className="size-4 shrink-0" />
          ) : null}
          <SharedTooltipTrigger
            render={
              <span
                ref={(name) => {
                  if (name === null) return;
                  return observeResize(name, () =>
                    setCutOffName(name.scrollWidth > name.clientWidth ? group.name : null),
                  );
                }}
                className="min-w-0 flex-1 truncate"
                dir={textDirection(group.name)}
              />
            }
            label={group.name}
            align="start"
            disabled={cutOffName !== group.name || isDragging || menuOpen}
          >
            {group.name}
          </SharedTooltipTrigger>
          {props.activity ? (
            <span
              key={props.activity}
              role="img"
              aria-label={
                props.activity === "working"
                  ? gt`Working`
                  : props.activity === "waiting"
                    ? gt`Needs you`
                    : gt`Finished`
              }
              data-group-activity={props.activity}
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                props.activity === "working"
                  ? "bg-info"
                  : props.activity === "waiting"
                    ? "bg-warning"
                    : "bg-success",
              )}
            />
          ) : dot ? (
            <span
              className={cn(
                "size-1.5 rounded-full",
                dot === "attention"
                  ? "bg-warning"
                  : dot === "failed"
                    ? "bg-error"
                    : dot === "unread"
                      ? "bg-success"
                      : "bg-info",
              )}
            />
          ) : null}
          {sharedWake ? (
            <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-info-foreground">
              <ClockIcon className="size-3" />
              <SnoozeWakeLabel snoozedUntil={sharedWake} />
            </span>
          ) : null}
          {pullRequestCount > 0 ? (
            <SharedTooltipTrigger
              render={
                <span className="flex shrink-0 items-center gap-0.5 text-xs font-normal text-secondary-label tabular-nums" />
              }
              label={gt`${plural(
                { count: pullRequestCount },
                {
                  one: part`${{ shown: pullRequestLabel }} thread with a pull request`,
                  other: part`${{ shown: pullRequestLabel }} threads with a pull request`,
                },
              )}`}
              disabled={isDragging || menuOpen}
            >
              <PullRequestGlyph.pullRequest aria-hidden className="size-3" />
              <span aria-hidden>{pullRequestLabel}</span>
              <span className="sr-only">{gt`Pull requests: ${{ count: pullRequestLabel }}`}</span>
            </SharedTooltipTrigger>
          ) : null}
          {runningLabel ? (
            <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-info-foreground tabular-nums">
              <ActivityIcon aria-hidden className="size-3" />
              {section === "working" &&
              runningCount === shelfMembers.length &&
              !showAttention ? null : (
                <span aria-hidden>{runningCount}</span>
              )}
              <span className="sr-only">{runningLabel}</span>
            </span>
          ) : null}
          <span
            className={cn(
              "shrink-0 rounded px-1 text-xs font-normal tabular-nums",
              showAttention && "inline-flex items-center gap-0.5",
              !isCustomDesktopFrontend &&
                "not-any-pointer-coarse:group-has-[[data-sidebar-action-for]:focus-visible]/thread-group:opacity-0 not-any-pointer-coarse:group-any-hover/thread-group:opacity-0",
              !isCustomDesktopFrontend && menuOpen && "not-any-pointer-coarse:opacity-0",
              smart ? "bg-sidebar-foreground/10 text-sidebar-foreground" : "text-secondary-label",
            )}
          >
            {status ? (
              <>
                <TopStatusIcon
                  icon={status.icon}
                  className={cn(
                    "size-3",
                    status.icon === "waiting" ? "text-info-foreground" : status.className,
                  )}
                />
                <span className="sr-only">{status.label}</span>
              </>
            ) : showAttention ? (
              <>
                <EyeIcon aria-hidden className="size-3" />
                {attentionCount}
              </>
            ) : (
              <>
                {shelfMembers.length}
                {props.outline.partial ? "+" : null}
              </>
            )}
          </span>
        </button>
      </div>
      <Menu
        open={menuOpen}
        onOpenChange={(open) => {
          if (open) {
            setMenuPoint(null);
            prepareMenu();
          }
          setMenuOpen(open);
        }}
      >
        {/* Stock rows let the count and hover menu share space. */}
        <span
          className={cn(
            "flex items-center",
            isCustomDesktopFrontend
              ? "ms-1 w-6 shrink-0 justify-center"
              : "absolute top-1 right-0.5 bottom-0 opacity-0 group-any-hover/thread-group:opacity-100 has-[:focus-visible]:opacity-100 any-pointer-coarse:opacity-100 sm:right-1",
            menuOpen && "opacity-100",
          )}
        >
          <MenuTrigger
            render={
              <Button
                data-sidebar-action-for={id}
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Group actions for ${{ name: group.name }}`}
              />
            }
          >
            <EllipsisIcon />
          </MenuTrigger>
        </span>
        <MenuPopup
          align={menuPoint ? "start" : "end"}
          {...(menuPoint
            ? {
                sideOffset: 0,
                anchor: {
                  getBoundingClientRect: () =>
                    DOMRect.fromRect({ x: menuPoint.x, y: menuPoint.y, width: 0, height: 0 }),
                },
              }
            : {})}
        >
          {pinnedThread ? null : destinations.length > 1 ? (
            <MenuSub>
              <MenuSubTrigger>
                <SquarePenIcon />
                <T>New thread in group</T>
              </MenuSubTrigger>
              <MenuSubPopup>
                {destinations.map(({ projectRef, projectLabel, environmentLabel }) => (
                  <MenuItem
                    key={`${projectRef.environmentId}:${projectRef.projectId}`}
                    onClick={() => props.onNewThread(projectRef)}
                  >
                    {projectLabel}
                    {environmentLabel ? <MenuItemDetail>{environmentLabel}</MenuItemDetail> : null}
                  </MenuItem>
                ))}
              </MenuSubPopup>
            </MenuSub>
          ) : (
            <MenuItem
              disabled={destinations.length === 0}
              onClick={() => {
                const [destination] = destinations;
                if (destination) props.onNewThread(destination.projectRef);
              }}
            >
              <SquarePenIcon />
              <T>New thread in group</T>
            </MenuItem>
          )}
          <MenuSeparator />
          {threadGroupPinnable(section) ? (
            <MenuItem disabled={!props.canPin} onClick={() => props.onPin(id)}>
              {section === "pinned" ? <PinOffIcon /> : <PinIcon />}
              {section === "pinned" ? <T>Unpin group</T> : <T>Pin group</T>}
            </MenuItem>
          ) : null}
          <MenuItem disabled={!props.canSettle} onClick={props.onSettle}>
            {settled ? <Undo2Icon /> : <CircleCheckIcon />}
            {settled ? <T>Reopen group</T> : <T>Settle group</T>}
          </MenuItem>
          {snoozed ? (
            <MenuItem disabled={!props.canSettle} onClick={props.onWake}>
              <AlarmClockOffIcon />
              <T>Wake group</T>
            </MenuItem>
          ) : (
            <MenuSub>
              <MenuSubTrigger
                disabled={
                  !props.canSettle ||
                  !shelfMembers.every((t) => canSnooze(t, { now: snoozeGateNow }))
                }
              >
                <ClockIcon />
                <T>Snooze group</T>
              </MenuSubTrigger>
              <MenuSubPopup>
                {presets.map((preset) => (
                  <MenuItem
                    key={preset.id}
                    onClick={() => {
                      const choice = pickSnoozePreset(
                        presets,
                        preset.id,
                        props.timestampFormat,
                        environmentId,
                        m,
                      );
                      if (choice) props.onSnooze(choice);
                    }}
                  >
                    {preset.label}
                    <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
                  </MenuItem>
                ))}
                {presets.length ? <MenuSeparator /> : null}
                <MenuItem
                  onClick={async () => {
                    const choice = await requestCustomSnooze();
                    if (choice) props.onSnooze(choice);
                  }}
                >
                  <T>Custom…</T>
                </MenuItem>
              </MenuSubPopup>
            </MenuSub>
          )}
          <MenuSeparator />
          <MenuItem disabled={!props.canEdit} onClick={() => props.onEdit("rename")}>
            <PencilIcon />
            <T>Edit group</T>
          </MenuItem>
          <MenuItem disabled={!props.canEdit} onClick={() => props.onEdit("dissolve")}>
            <UngroupIcon />
            <T>Ungroup threads</T>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </li>
  );
}
