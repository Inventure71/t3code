import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { getProjectionArrayReplacementIndex } from "@t3tools/client-runtime/state/orchestration-v2-projection";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import {
  isGlossEnabled,
  readFormatterAppearance,
  readGlossReading,
  subscribeReading,
  subscribeFormatter,
} from "../customAppearancePreferences";
import {
  readCustomFrontendPreferences,
  subscribeCustomFrontendPreferences,
} from "../customFrontendPreferences";
import { serializedGlossStyle, subscribeGlossStyle } from "../glossPreferences";
import { environmentThreadDetails, runningThreadKeepAliveAtom } from "../state/threads";
import { getGlossStatus, glossModelRevision, subscribeGlossModel } from "./glossClient";
import { resolveThreadRouteTarget } from "../threadRoutes";

export function createGlossReplyObserver(onComplete: (text: string) => void) {
  let previous: readonly OrchestrationV2ProjectedTurnItem[] | undefined;
  const pending = new Set<string>();
  let lastOrdinal = -1;
  return (rows: readonly OrchestrationV2ProjectedTurnItem[]) => {
    if (rows === previous) return false;
    let ordinal = lastOrdinal;
    let changed = !previous || rows.length < previous.length;
    const replacement = previous && getProjectionArrayReplacementIndex(previous, rows);
    const end = replacement === undefined ? rows.length : replacement + 1;
    for (let index = replacement ?? 0; index < end; index++) {
      const row = rows[index]!;
      const prior = previous?.[index];
      if (row === prior) continue;
      if (
        prior?.visibility === "local" &&
        prior.item.type === "assistant_message" &&
        prior.item.status === "completed"
      )
        changed = true;
      if (row.visibility !== "local") continue;
      const item = row.item;
      ordinal = Math.max(ordinal, item.ordinal);
      if (item.type !== "assistant_message") continue;
      if (item.status !== "completed" || item.streaming) {
        pending.add(item.id);
        continue;
      }
      changed = true;
      const completed = pending.delete(item.id);
      if (previous && !item.textOmitted && (completed || item.ordinal > lastOrdinal))
        onComplete(item.text);
    }
    previous = rows;
    lastOrdinal = ordinal;
    return changed;
  };
}

const RECENT_REPLIES = 8;
type RecentReply = {
  readonly id: string;
  readonly text: string;
  readonly at: number;
  readonly ordinal: number;
};

export function recentGlossReplies(
  rows: readonly OrchestrationV2ProjectedTurnItem[],
): readonly RecentReply[] {
  const recent: RecentReply[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const { item, visibility } = rows[i]!;
    if (
      visibility !== "local" ||
      item.type !== "assistant_message" ||
      item.status !== "completed" ||
      item.streaming ||
      item.textOmitted ||
      (recent.length === RECENT_REPLIES && recent[RECENT_REPLIES - 1]!.ordinal >= item.ordinal) ||
      !item.text.trim()
    )
      continue;
    const at = DateTime.toEpochMillis(item.completedAt ?? item.updatedAt);
    const index = recent.findIndex((other) => other.ordinal < item.ordinal);
    recent.splice(index < 0 ? recent.length : index, 0, {
      id: item.id,
      text: item.text,
      at,
      ordinal: item.ordinal,
    });
    if (recent.length > RECENT_REPLIES) recent.pop();
  }
  return recent;
}

export function startGlossReplyObservation(router: AnyRouter, registry: AtomRegistry.AtomRegistry) {
  const watched = new Map<string, () => void>();
  const recent = new Map<string, readonly RecentReply[]>();
  const backfill = new Map<string, () => void>();
  let active: string | null = null;
  let { warmGlossReplies } = readCustomFrontendPreferences();

  const shouldWarm = () =>
    warmGlossReplies && readFormatterAppearance() !== "off" && readGlossReading().density > 0;
  function reconcileBackfill() {
    const wanted = new Map<string, string>();
    if (shouldWarm()) {
      const style = serializedGlossStyle();
      const replies = [...recent].flatMap(([thread, items]) =>
        items.map((item) => ({ ...item, thread })),
      );
      replies.sort(
        (before, after) =>
          Number(after.thread === active) - Number(before.thread === active) ||
          after.at - before.at ||
          after.ordinal - before.ordinal,
      );
      for (const { id, text, at, thread } of replies.slice(0, RECENT_REPLIES)) {
        wanted.set(JSON.stringify([thread, id, at, style, glossModelRevision()]), text);
      }
    }

    for (const [key, cancel] of backfill) {
      if (wanted.has(key)) continue;
      cancel();
      backfill.delete(key);
    }
    for (const [key, text] of wanted) {
      if (backfill.has(key)) continue;
      let cancelRequest: (() => void) | undefined;
      let cancelled = false;
      const idle = window.requestIdleCallback(() => {
        void import("./formatterPresentation").then(({ prefetchCompletedGlossReply }) => {
          if (!cancelled) cancelRequest = prefetchCompletedGlossReply(text, "backfill")?.cancel;
        });
      });
      backfill.set(key, () => {
        cancelled = true;
        window.cancelIdleCallback(idle);
        cancelRequest?.();
      });
    }
  }

  function observe(ref: ScopedThreadRef) {
    const key = scopedThreadKey(ref);
    const atom = environmentThreadDetails.timelineVisibleTurnItemsAtom(ref);
    const structure = environmentThreadDetails.quietVisibleTurnItemsAtom(ref);
    const consume = createGlossReplyObserver((text) => {
      if (!warmGlossReplies) return;
      void import("./formatterPresentation").then(({ prefetchCompletedGlossReply }) => {
        if (warmGlossReplies) prefetchCompletedGlossReply(text);
      });
    });
    const read = () => {
      if (!registry.get(environmentThreadDetails.threadAtom(ref))) return;
      const rows = registry.get(atom);
      if (!consume(rows)) return;
      recent.set(key, recentGlossReplies(rows));
      reconcileBackfill();
    };
    const stop = registry.subscribe(structure, read, { immediate: true });
    return () => {
      // The keep-alive set can change on the same update that carries the last reply.
      read();
      stop();
      recent.delete(key);
    };
  }

  function synchronize() {
    if (!shouldWarm()) {
      for (const stop of watched.values()) stop();
      watched.clear();
      reconcileBackfill();
      return;
    }
    const wanted = new Map<string, ScopedThreadRef>();
    for (const [environmentId, ids] of registry.get(runningThreadKeepAliveAtom)) {
      for (const id of ids) {
        const ref = scopeThreadRef(environmentId, id);
        wanted.set(scopedThreadKey(ref), ref);
      }
    }
    const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    if (route?.kind === "server") {
      active = scopedThreadKey(route.threadRef);
      wanted.set(active, route.threadRef);
    } else {
      active = null;
    }

    for (const [key, stop] of watched) {
      if (wanted.has(key)) continue;
      stop();
      watched.delete(key);
    }
    for (const [key, ref] of wanted) {
      if (!watched.has(key)) watched.set(key, observe(ref));
    }
    reconcileBackfill();
  }

  registry.subscribe(runningThreadKeepAliveAtom, synchronize, { immediate: true });
  router.subscribe("onResolved", synchronize);
  subscribeFormatter(synchronize);
  subscribeReading(synchronize);
  subscribeGlossModel(reconcileBackfill);
  window.addEventListener("focus", () => {
    if (isGlossEnabled()) void getGlossStatus();
  });
  subscribeGlossStyle(reconcileBackfill);
  subscribeCustomFrontendPreferences(() => {
    const next = readCustomFrontendPreferences().warmGlossReplies;
    if (next === warmGlossReplies) return;
    warmGlossReplies = next;
    synchronize();
  });
}
