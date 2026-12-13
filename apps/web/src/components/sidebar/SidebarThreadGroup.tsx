import { useLockdown } from "../../customFocus";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroups } from "@t3tools/client-runtime/state/thread-groups";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadCurrentPullRequestLink } from "@t3tools/client-runtime/thread-pull-requests";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import * as Schema from "effect/Schema";
import { useLayoutEffect, useState, type CSSProperties } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { isCustomMacFrontend } from "../../customMacFrontend";
import {
  pickSnoozePreset,
  resolveSnoozePresets,
  snoozeWakeLabel,
  type SnoozePreset,
} from "../Sidebar.snooze";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import type { ScopedProjectRef, ThreadGroup } from "@t3tools/contracts";
import { T, part, plural, useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  AlarmClockOffIcon,
  ClockIcon,
  ChevronDownIcon,
  CircleCheckIcon,
  EllipsisIcon,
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
import {
  animateSidebarLayoutChanges,
  resolveSidebarFolderDot,
  type SidebarSection,
  type ThreadGroupDestination,
} from "../Sidebar.logic";
import {
  SIDEBAR_GROUP_DRAG_OFFSET,
  SIDEBAR_SORTABLE_DRAG_DISABLED,
  SIDEBAR_SORTABLE_DRAG_ENABLED,
} from "./SidebarThreadRow";
import { Button } from "../ui/button";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { resolveGroupView } from "./groupVisibility";
import {
  isNormalGroupMember,
  recentGroupVisits,
  useGroupSmartPreferences,
  type GroupSmartPreferences,
} from "./groupSmartPreferences";
import type { AttentionEntry } from "../../threadAttention";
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

function hasVisiblePullRequest(thread: Thread) {
  return (
    resolveThreadCurrentPullRequestLink(thread.pullRequests) !== null ||
    thread.linkedPullRequest != null ||
    thread.branchPullRequest != null
  );
}

/** The group of a heading's row id. Undefined for a thread row. */
export const outlineGroupId = (rowId: string) => /^group:[a-z]+:(.+)$/.exec(rowId)?.[1];
/** The section a heading's row id lists in. */
export const outlineSection = (rowId: string) => /^group:([a-z]+):/.exec(rowId)?.[1];

// Custom mode keeps its saved shelf behavior. Stock Snoozed and Settled start collapsed.
function startsCollapsed(section: SidebarSection) {
  return !isCustomMacFrontend && (section === "snoozed" || section === "settled");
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
  detachedWorkingKeys: ReadonlySet<string>,
  attention: ReadonlyMap<string, AttentionEntry> | null,
  smartAvailable: boolean,
  preferences: GroupSmartPreferences,
  keepLastVisited: boolean,
  snoozeNow: string,
  groupedWorkingThreads?: ReadonlySet<Thread>,
  workingExpanded?: boolean,
) {
  const result = new Map<string, Outline>();
  const settledGroups = threadGroups(settledThreads);
  for (const [section, threads] of sections) {
    for (const [groupId, members] of threadGroups(threads)) {
      const keys = members.map((t) => scopedThreadKey(scopeThreadRef(t.environmentId, t.id)));
      const id = `group:${section}:${groupId}`;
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
      if (!isCustomMacFrontend && activeKey !== null && shelfKeys.includes(activeKey))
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
        group: members[0]!.group!,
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
  readonly attention: ReadonlyMap<string, AttentionEntry> | null;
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
      isCustomMacFrontend &&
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
      isCustomMacFrontend &&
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
  accent?: CSSProperties | undefined;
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
  snoozeNow: string;
  onSnooze: (choice: Pick<SnoozePreset, "snoozedUntil">) => void;
  onWake: () => void;
  onEdit: (action: "rename" | "dissolve") => void;
  /** Read when the menu opens: the projects and machines a new thread in the group can start in. */
  newThreadDestinations: () => readonly ThreadGroupDestination[];
  onNewThread: (projectRef: ScopedProjectRef) => void;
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
  // Pinning promotes snoozed and settled threads, so those sections do not offer it.
  const pinnable = !settled && !snoozed;
  const m = useMessages();
  const [presets, setPresets] = useState<readonly SnoozePreset[]>([]);
  const pinnedThread = useLockdown();
  const [destinations, setDestinations] = useState<readonly ThreadGroupDestination[]>([]);
  const { environmentId } = members[0]!;
  const [menuOpen, setMenuOpen] = useState(false);
  // Right click opens the menu at the pointer; the ⋯ button opens it under the button.
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const prepareMenu = () => {
    setDestinations(props.newThreadDestinations());
    if (!snoozed)
      setPresets(resolveSnoozePresets(new Date(), props.timestampFormat, environmentId, m));
  };
  const sharedWake = props.outline.sharedWakeAt
    ? snoozeWakeLabel(props.outline.sharedWakeAt, { now: props.snoozeNow }, m)
    : null;
  const pullRequestCount = members.filter(hasVisiblePullRequest).length;
  const pullRequestLabel = `${pullRequestCount}${props.outline.partial ? "+" : ""}`;
  const dot = collapsed ? resolveSidebarFolderDot(shelfMembers) : null;
  const runningCount = props.runningCount;
  const smartLabel = gt`${{ count: attentionCount }} to see`;
  const treeParent = section === "active" || section === "pinned" ? undefined : `shelf:${section}`;
  const runningLabel = runningCount ? gt`${{ count: runningCount }} running` : null;
  const { listeners, node, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: props.draggable ? SIDEBAR_SORTABLE_DRAG_ENABLED : SIDEBAR_SORTABLE_DRAG_DISABLED,
    animateLayoutChanges: animateSidebarLayoutChanges,
  });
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
        dragging && "z-20 rounded-md bg-sidebar shadow-lg",
      )}
      style={{
        ...props.accent,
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
          props.accent && "bg-thread-group/14",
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
            className={cn(
              "flex w-7 shrink-0 cursor-pointer items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              props.accent ? "hover:bg-thread-group/8" : "hover:bg-sidebar-row-hover",
            )}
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
          aria-description={smart && attentionCount > 0 ? smartLabel : undefined}
          aria-label={smartAvailable ? gt`Smart view for ${{ name: group.name }}` : undefined}
          onClick={smartAvailable ? props.onToggleSmart : props.onToggle}
          className={cn(
            "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1.5 text-left text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            props.accent ? "gap-1 px-1 hover:bg-thread-group/8" : "hover:bg-sidebar-row-hover",
            props.accent
              ? "text-thread-group"
              : active
                ? "text-sidebar-foreground"
                : "text-sidebar-foreground/75 hover:text-sidebar-foreground",
          )}
        >
          {!smartAvailable ? (
            <ChevronDownIcon
              className={cn("size-3 shrink-0 text-icon-muted", collapsed && "-rotate-90")}
            />
          ) : null}
          {props.showIcon ? <ListTreeIcon aria-hidden className="size-4 shrink-0" /> : null}
          <span dir={textDirection(group.name)} className={cn("min-w-0 flex-1", "truncate")}>
            {group.name}
          </span>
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
              {sharedWake}
            </span>
          ) : null}
          {pullRequestCount > 0 ? (
            <span className="flex shrink-0 items-center gap-0.5 text-xs font-normal text-secondary-label tabular-nums">
              <PullRequestGlyph.pullRequest aria-hidden className="size-3" />
              <span aria-hidden>{pullRequestLabel}</span>
              <span className="sr-only">
                {gt`${plural(
                  { count: pullRequestCount },
                  {
                    one: part`${{ shown: pullRequestLabel }} thread with a pull request`,
                    other: part`${{ shown: pullRequestLabel }} threads with a pull request`,
                  },
                )}`}
              </span>
            </span>
          ) : null}
          {runningLabel ? (
            <span className="flex shrink-0 items-center gap-1 text-xs font-normal text-info-foreground tabular-nums">
              <ActivityIcon aria-hidden className="size-3" />
              {section === "working" &&
              runningCount === shelfMembers.length &&
              !(smart && attentionCount > 0) ? null : (
                <span aria-hidden>{runningCount}</span>
              )}
              <span className="sr-only">{runningLabel}</span>
            </span>
          ) : null}
          <span
            className={cn(
              "shrink-0 rounded px-1 text-xs font-normal tabular-nums",
              !props.accent &&
                "not-any-pointer-coarse:group-has-[[data-sidebar-action-for]:focus-visible]/thread-group:opacity-0 not-any-pointer-coarse:group-any-hover/thread-group:opacity-0",
              !props.accent && menuOpen && "not-any-pointer-coarse:opacity-0",
              smart ? "bg-thread-group/15 text-thread-group" : "text-secondary-label",
            )}
          >
            {smart && attentionCount > 0 ? smartLabel : shelfMembers.length}
            {props.outline.partial && !(smart && attentionCount > 0) ? "+" : null}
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
            props.accent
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
          {pinnable ? (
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
                  !shelfMembers.every((t) => canSnooze(t, { now: props.snoozeNow }))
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
            <T>Rename group</T>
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
