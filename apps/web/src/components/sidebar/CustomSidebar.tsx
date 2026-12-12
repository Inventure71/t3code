import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useGT } from "gt-react";
import { CircleHelpIcon } from "lucide-react";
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
  const urgentThreads = customPreferences.showUrgentThreads
    ? attentionThreads.flatMap((thread) => {
        const request = resolveUrgentThreadRequest(thread);
        return request ? [attentionEntry(thread, request, false)] : [];
      })
    : [];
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

export function UrgentThreads({
  urgentThreads,
  openUrgentThread,
}: {
  urgentThreads: readonly AttentionEntry[];
  openUrgentThread: (entry: AttentionEntry) => void;
}) {
  const gt = useGT();
  if (!urgentThreads.length) return null;
  return (
    <section
      aria-label={gt`Urgent`}
      className="mt-2 rounded-md border border-error/55 bg-error-surface p-1"
      data-thread-selection-safe
    >
      <h2 className="flex items-center justify-between px-2 py-1 text-3xs font-semibold tracking-wider text-error-foreground uppercase">
        {gt`Urgent`}
        <span className="tabular-nums">{urgentThreads.length}</span>
      </h2>
      <ul className="flex max-h-32 flex-col gap-px overflow-y-auto">
        {urgentThreads.map((entry) => (
          <li key={entry.key}>
            <button
              type="button"
              onClick={() => openUrgentThread(entry)}
              className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-sidebar-foreground hover:bg-error/15 focus-visible:bg-error/15 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-error"
            >
              <CircleHelpIcon aria-hidden className="size-3.5 shrink-0 text-error-foreground" />
              <span className="min-w-0 truncate">{entry.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
