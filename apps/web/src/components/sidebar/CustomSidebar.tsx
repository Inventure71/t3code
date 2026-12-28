import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { threadWokeAt } from "@t3tools/client-runtime/state/thread-settled";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useGT } from "gt-react";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useEffect, useState } from "react";
import { useTimelineVisibleTurnItems } from "../../state/entities";
import { useStableCallback } from "../../hooks/useStableCallback";
import { attentionShortcut, NEXT_ATTENTION } from "../../customFocus";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import {
  ArrowDownIcon,
  CircleHelpIcon,
  ShieldCheckIcon,
  GaugeIcon,
  CircleAlertIcon,
  XIcon,
} from "lucide-react";
import type { readCustomFrontendPreferences } from "../../customFrontendPreferences";
import { isCustomDesktopFrontend } from "../../customDesktopFrontend";
import {
  attentionEntry,
  hasUnreadAttentionResult,
  hasUnreadSideChatResult,
  resolveAttentionTarget,
  resolveUrgentThreadRequest,
  type AttentionEntry,
} from "../../threadAttention";
import { useUiStateStore } from "../../uiStateStore";
import { hasUnseenWake, resolveThreadLastVisitedAt } from "../Sidebar.logic";

type Preferences = ReturnType<typeof readCustomFrontendPreferences>;

export function customSidebarLayout(customPreferences: Preferences, boringSidebarEnabled: boolean) {
  const workingInsideGroups =
    isCustomDesktopFrontend && customPreferences.workingInsideGroups && !boringSidebarEnabled;
  const groupWorkingThreads =
    !isCustomDesktopFrontend || (!workingInsideGroups && customPreferences.groupWorkingThreads);
  return {
    workingInsideGroups,
    groupWorkingThreads,
    keepWorkingGroupPlace: isCustomDesktopFrontend
      ? workingInsideGroups || customPreferences.keepWorkingGroupPlace
      : undefined,
    twoLinePill: isCustomDesktopFrontend && customPreferences.twoLineThreadPills,
    showGroupIcon: isCustomDesktopFrontend && customPreferences.showThreadGroupIcons,
    smartAvailable: isCustomDesktopFrontend && customPreferences.smartGroupView,
  };
}

const threadKey = (thread: EnvironmentThreadShell) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
const projectKey = (thread: { environmentId: string; projectId: string }) =>
  thread.environmentId + ":" + thread.projectId;

export function useFocusedSidebar(input: {
  threads: readonly EnvironmentThreadShell[];
  enabled: boolean;
  scope: Preferences["focusScope"];
  thread: string | null;
  draft: { environmentId: string; projectId: string } | null;
  draftId: string | null;
  visitingRequest: boolean;
}) {
  const { threads, enabled, scope, thread, draft, draftId, visitingRequest } = input;
  const current = enabled && thread ? threads.find((item) => threadKey(item) === thread) : draft;
  const project = current ? projectKey(current) : null;
  const [anchor, setAnchor] = useState<{
    thread: string | null;
    project: string | null;
    draftId: string | null;
  } | null>(null);
  // Opening Needs you is a detour. Keep the original list until the next regular navigation.
  const focus = !enabled
    ? null
    : anchor && (visitingRequest || (!thread && !draftId))
      ? anchor
      : { thread, project, draftId };
  if (
    anchor?.thread !== focus?.thread ||
    anchor?.project !== focus?.project ||
    anchor?.draftId !== focus?.draftId
  )
    setAnchor(focus);
  if (!focus) return { listedThreads: threads, focusProjects: null, onlyDraft: undefined };
  const listedThreads = threads.filter((item) => {
    if (scope === "project") return projectKey(item) === focus.project;
    if (threadKey(item) === focus.thread) return true;
    return (
      scope === "active" && (isThreadWorking(item) || resolveUrgentThreadRequest(item) !== null)
    );
  });
  return {
    listedThreads,
    focusProjects: scope === "project" ? new Set(focus.project ? [focus.project] : []) : null,
    onlyDraft: scope === "thread" ? focus.draftId : undefined,
  };
}

export function useCustomSidebarThreads(
  threads: readonly EnvironmentThreadShell[],
  snoozeNow: string,
  delegatedUnderParent: ReadonlySet<string>,
  customPreferences: Preferences,
  listedThreads: readonly EnvironmentThreadShell[],
  unscopedVisible: readonly EnvironmentThreadShell[] | null,
) {
  const localVisits = useUiStateStore((state) =>
    isCustomDesktopFrontend ? state.threadLastVisitedAtById : null,
  );
  const attentionThreads = isCustomDesktopFrontend
    ? (unscopedVisible ?? filterVisibleThreadListThreads(threads, { delegatedUnderParent }))
    : [];
  const urgentThreads: AttentionEntry[] = [];
  for (const thread of attentionThreads) {
    const request = resolveUrgentThreadRequest(thread);
    if (request) urgentThreads.push(attentionEntry(thread, request, false));
  }
  const parentsWithUnreadSideChats = new Set<string>();
  if (localVisits !== null) {
    for (const thread of threads) {
      const parentId = thread.lineage.parentThreadId;
      if (thread.lineage.sideChat !== true || parentId === null) continue;
      const lastVisitedAt = resolveThreadLastVisitedAt(
        thread.lastVisitedAt,
        localVisits[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
      );
      if (hasUnreadSideChatResult({ ...thread, lastVisitedAt: lastVisitedAt ?? null })) {
        parentsWithUnreadSideChats.add(
          scopedThreadKey(scopeThreadRef(thread.environmentId, parentId)),
        );
      }
    }
  }
  const smartAttention =
    localVisits === null || !customPreferences.smartGroupView
      ? null
      : new Map<string, { unreadResult: boolean }>();
  if (smartAttention !== null && localVisits !== null) {
    for (const thread of attentionThreads) {
      if (!thread.group) continue;
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      const withVisit =
        thread.lastVisitedAt === undefined
          ? { ...thread, lastVisitedAt: localVisits[key] ?? null }
          : thread;
      const target = resolveAttentionTarget(withVisit);
      if (
        target ||
        hasUnseenWake(
          threadWokeAt(thread, { now: snoozeNow }),
          withVisit.lastVisitedAt,
          thread.settledOverride,
        )
      ) {
        smartAttention.set(key, { unreadResult: hasUnreadAttentionResult(withVisit) });
      }
    }
  }
  const runningCounts = new Map<string, number>();
  if (isCustomDesktopFrontend && customPreferences.showGroupRunningCounts) {
    for (const thread of listedThreads) {
      if (thread.group && thread.archivedAt === null && isThreadWorking(thread)) {
        const id = thread.group.id;
        runningCounts.set(id, (runningCounts.get(id) ?? 0) + 1);
      }
    }
  }
  return { urgentThreads, parentsWithUnreadSideChats, smartAttention, runningCounts };
}

export function UnreadPreview({ threadRef }: { threadRef: ScopedThreadRef }) {
  const rows = useTimelineVisibleTurnItems(threadRef);
  const reply = rows.findLast(
    ({ item, visibility }) =>
      visibility === "local" &&
      item.type === "assistant_message" &&
      !item.streaming &&
      !item.textOmitted &&
      item.status === "completed" &&
      item.text.trim(),
  );
  if (reply?.item.type !== "assistant_message") return null;
  return (
    <p className="mb-1 line-clamp-3 text-sm leading-5 text-foreground" dir="auto">
      {markdownPlainText(reply.item.text.slice(0, 800))}
    </p>
  );
}

export function UrgentThreads({
  urgentThreads,
  openUrgentThread,
  currentKey,
  show,
}: {
  show: boolean;
  urgentThreads: readonly AttentionEntry[];
  openUrgentThread: (entry: AttentionEntry) => void;
  currentKey: string | null;
}) {
  const gt = useGT();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const id = (entry: AttentionEntry) =>
    JSON.stringify([entry.key, entry.runId, entry.requestId, entry.kind]);
  const queue = urgentThreads.filter((entry) => !dismissed.has(id(entry)));
  const next = useStableCallback(() => {
    if (!queue.length) return;
    const entry = queue[(queue.findIndex((e) => e.key === currentKey) + 1) % queue.length];
    if (entry) openUrgentThread(entry);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- route the keyboard and palette actions through the same scoped navigation as the sidebar
  useEffect(() => {
    window.addEventListener(NEXT_ATTENTION, next);
    return () => window.removeEventListener(NEXT_ATTENTION, next);
  }, [next]);
  if (!show || !queue.length) return null;
  return (
    <section
      aria-label={gt`Needs you`}
      className="mt-2 rounded-xl border border-error-foreground/65 bg-error/12 p-1"
      data-thread-selection-safe
    >
      <div className="flex items-center justify-between gap-1 ps-2">
        <h2 className="flex items-center gap-2 text-xs font-semibold tracking-wide text-error-foreground uppercase">
          {gt`Needs you`}
          <span className="rounded-md bg-error-foreground/15 px-1.5 font-bold tabular-nums">
            {queue.length}
          </span>
        </h2>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          onClick={next}
          aria-keyshortcuts="Meta+Alt+J"
          aria-label={gt`Next thread that needs you`}
          title={gt`Next thread that needs you` + "  " + attentionShortcut}
        >
          <ArrowDownIcon aria-hidden="true" />
        </Button>
      </div>
      <ul className="flex max-h-36 flex-col gap-px overflow-y-auto">
        {queue.map((entry) => {
          const problem = entry.kind === "failed" || entry.kind === "limited";
          const Icon =
            entry.kind === "approval"
              ? ShieldCheckIcon
              : entry.kind === "limited"
                ? GaugeIcon
                : problem
                  ? CircleAlertIcon
                  : CircleHelpIcon;
          const label =
            entry.kind === "approval"
              ? gt`Approval`
              : entry.kind === "limited"
                ? gt`Usage limit`
                : problem
                  ? gt`Failed`
                  : gt`Question`;
          return (
            <li
              key={id(entry)}
              data-needs-you-row=""
              className="flex items-center gap-1 rounded-lg"
            >
              <SharedTooltipTrigger
                label={label + " · " + entry.title}
                side="right"
                render={
                  <button
                    type="button"
                    onClick={() => openUrgentThread(entry)}
                    aria-label={label + " · " + entry.title}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-sidebar-foreground hover:bg-sidebar-row-hover focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
                  />
                }
              >
                <Icon
                  aria-hidden
                  className={cn(
                    "size-3.5 shrink-0",
                    entry.kind === "approval" ? "text-warning-foreground" : "text-error-foreground",
                  )}
                />
                <span className="truncate">{entry.title}</span>
              </SharedTooltipTrigger>
              {problem && (
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`Dismiss`}
                  onClick={() => setDismissed((current) => new Set(current).add(id(entry)))}
                >
                  <XIcon />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
