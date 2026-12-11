import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { OrchestrationV2ProjectedTurnItem, ScopedThreadRef } from "@t3tools/contracts";
import type { AnyRouter } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import type { AtomRegistry } from "effect/reactivity";
import { readFormatterAppearance, subscribeFormatter } from "../customAppearancePreferences";
import {
  readCustomFrontendPreferences,
  subscribeCustomFrontendPreferences,
} from "../customFrontendPreferences";
import { serializedGlossStyle, subscribeGlossStyle } from "../glossPreferences";
import { environmentThreadDetails, runningThreadKeepAliveAtom } from "../state/threads";
import { resolveThreadRouteTarget } from "../threadRoutes";

export function createGlossReplyObserver(onComplete: (text: string) => void) {
  let previous: Map<string, boolean> | undefined;
  let lastOrdinal = -1;
  return (rows: readonly OrchestrationV2ProjectedTurnItem[]) => {
    const current = new Map<string, boolean>();
    let ordinal = lastOrdinal;
    for (const row of rows) {
      if (row.visibility !== "local") continue;
      ordinal = Math.max(ordinal, row.item.ordinal);
      const item = row.item;
      if (item.type !== "assistant_message") continue;
      const complete = item.status === "completed" && !item.streaming;
      const prior = previous?.get(item.id);
      if (
        previous &&
        complete &&
        !item.textOmitted &&
        (prior === false || (prior === undefined && item.ordinal > lastOrdinal))
      ) {
        onComplete(item.text);
      }
      current.set(item.id, complete);
    }
    previous = current;
    lastOrdinal = ordinal;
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
  return rows
    .flatMap(({ item, visibility }) =>
      visibility === "local" &&
      item.type === "assistant_message" &&
      item.status === "completed" &&
      !item.streaming &&
      !item.textOmitted &&
      item.text.trim()
        ? [
            {
              id: item.id,
              text: item.text,
              at: DateTime.toEpochMillis(item.completedAt ?? item.updatedAt),
              ordinal: item.ordinal,
            },
          ]
        : [],
    )
    .sort((before, after) => after.ordinal - before.ordinal)
    .slice(0, RECENT_REPLIES);
}

export function startGlossReplyObservation(router: AnyRouter, registry: AtomRegistry.AtomRegistry) {
  const watched = new Map<string, () => void>();
  const recent = new Map<string, readonly RecentReply[]>();
  const backfill = new Map<string, () => void>();
  let active: string | null = null;
  let { warmGlossReplies } = readCustomFrontendPreferences();

  function reconcileBackfill() {
    const wanted = new Map<string, string>();
    if (warmGlossReplies && readFormatterAppearance() !== "off") {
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
        wanted.set(JSON.stringify([thread, id, at, style]), text);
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
    const consume = createGlossReplyObserver((text) => {
      if (!warmGlossReplies) return;
      void import("./formatterPresentation").then(({ prefetchCompletedGlossReply }) => {
        if (warmGlossReplies) prefetchCompletedGlossReply(text);
      });
    });
    const read = (rows: readonly OrchestrationV2ProjectedTurnItem[]) => {
      if (!registry.get(environmentThreadDetails.threadAtom(ref))) return;
      consume(rows);
      recent.set(key, recentGlossReplies(rows));
      reconcileBackfill();
    };
    const stop = registry.subscribe(atom, read, { immediate: true });
    return () => {
      // The keep-alive set can change on the same update that carries the last reply.
      read(registry.get(atom));
      stop();
      recent.delete(key);
    };
  }

  function synchronize() {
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
  subscribeFormatter(reconcileBackfill);
  subscribeGlossStyle(reconcileBackfill);
  subscribeCustomFrontendPreferences(() => {
    const next = readCustomFrontendPreferences().warmGlossReplies;
    if (next === warmGlossReplies) return;
    warmGlossReplies = next;
    reconcileBackfill();
  });
}
