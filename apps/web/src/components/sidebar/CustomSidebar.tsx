import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useGT } from "gt-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { useTimelineVisibleTurnItems } from "../../state/entities";
import { useStableCallback } from "../../hooks/useStableCallback";
import { NEXT_ATTENTION } from "../../customFocus";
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
import { isCustomMacFrontend } from "../../customMacFrontend";
import {
  attentionEntry,
  hasUnreadAttentionResult,
  hasUnreadSideChatResult,
  resolveAttentionTarget,
  resolveUrgentThreadRequest,
  type AttentionEntry,
} from "../../threadAttention";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { sidebarThreadGroupAccents } from "./sidebarThreadGroupAccents";

type Preferences = ReturnType<typeof readCustomFrontendPreferences>;

export function customSidebarLayout(customPreferences: Preferences, boringSidebarEnabled: boolean) {
  const workingInsideGroups =
    isCustomMacFrontend && customPreferences.workingInsideGroups && !boringSidebarEnabled;
  const groupWorkingThreads =
    !isCustomMacFrontend || (!workingInsideGroups && customPreferences.groupWorkingThreads);
  return {
    workingInsideGroups,
    groupWorkingThreads,
    keepWorkingGroupPlace: isCustomMacFrontend
      ? workingInsideGroups || customPreferences.keepWorkingGroupPlace
      : undefined,
    twoLinePill: isCustomMacFrontend && customPreferences.twoLineThreadPills,
    showGroupIcon: isCustomMacFrontend && customPreferences.showThreadGroupIcons,
    smartAvailable: isCustomMacFrontend && customPreferences.smartGroupView,
  };
}

export function useCustomSidebarThreads(
  threads: readonly EnvironmentThreadShell[],
  settledThreads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
  customPreferences: Preferences,
) {
  const localVisits = useUiStateStore((state) =>
    isCustomMacFrontend ? state.threadLastVisitedAtById : null,
  );
  const attentionThreads = isCustomMacFrontend
    ? filterVisibleThreadListThreads(threads, { delegatedUnderParent })
    : [];
  const urgentThreads = attentionThreads.flatMap((thread) => {
    const request = resolveUrgentThreadRequest(thread);
    return request ? [attentionEntry(thread, request, false)] : [];
  });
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
      : new Map<string, AttentionEntry>();
  if (smartAttention !== null && localVisits !== null) {
    for (const thread of attentionThreads) {
      if (!thread.group) continue;
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      const withVisit = {
        ...thread,
        lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, localVisits[key]) ?? null,
      };
      const target = resolveAttentionTarget(withVisit);
      if (target)
        smartAttention.set(
          key,
          attentionEntry(thread, target, hasUnreadAttentionResult(withVisit)),
        );
    }
  }
  const groupAccents = isCustomMacFrontend
    ? sidebarThreadGroupAccents([...threads, ...settledThreads])
    : null;
  const runningCounts = new Map<string, number>();
  if (isCustomMacFrontend && customPreferences.showGroupRunningCounts) {
    for (const thread of threads) {
      if (thread.group && thread.archivedAt === null && isThreadWorking(thread)) {
        const id = thread.group.id;
        runningCounts.set(id, (runningCounts.get(id) ?? 0) + 1);
      }
    }
  }
  return { urgentThreads, parentsWithUnreadSideChats, smartAttention, groupAccents, runningCounts };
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
  const id = (entry: AttentionEntry) => JSON.stringify([entry.key, entry.runId, entry.kind]);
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
      className="mt-2 rounded-xl border border-border/70 bg-card/60 p-1"
      data-thread-selection-safe
    >
      <div className="flex items-center justify-between gap-1 ps-2">
        <h2 className="flex items-center gap-1.5 text-xs font-medium text-secondary-label">
          {gt`Needs you`}
          <span className="rounded-md bg-muted px-1.5 tabular-nums">{queue.length}</span>
        </h2>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          onClick={next}
          aria-keyshortcuts="Meta+Alt+J"
          aria-label={gt`Next thread that needs you`}
          title={gt`Next thread that needs you` + "  ⌘⌥J"}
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
            <li key={entry.key} className="flex items-center gap-1">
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
                    problem
                      ? "text-error-foreground"
                      : entry.kind === "approval"
                        ? "text-warning-foreground"
                        : "text-info-foreground",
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
