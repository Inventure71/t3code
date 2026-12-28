import { localEnvironmentIdAtom } from "./state/primaryEnvironment";
import { useAtomValue } from "@effect/atom-react";
import * as Equal from "effect/Equal";
import * as Schema from "effect/Schema";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { getProjectionArrayReplacementIndex } from "@t3tools/client-runtime/state/orchestration-v2-projection";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import type { AnyRouter } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import type * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { environmentThreadDetails, runningThreadKeepAliveAtom } from "./state/threads";
import { resolveThreadRouteTarget } from "./threadRoutes";
import { PROVIDER_PRESENTATION } from "./components/usage/usageProviders";
import { useEffect, useState } from "react";

export type Reading = {
  kind: "limit";
  id: string;
  time: number;
  series: string;
  reset: number | null;
  duration?: number;
  left: number;
};
export type Charge = {
  kind: "turn";
  id: string;
  time: number;
  thread: string;
  provider: UsageProviderKind;
  model: string;
  input: number;
  output: number;
  read: number;
  write: number;
};
type Contact = { kind: "contact"; id: string; time: number; pair: string };
type Sample = Reading | Charge | Contact;
export const dayMs = 86400000;
export const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());
let database: Promise<IDBDatabase> | undefined;
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("custom-workspace-history", 2);
    request.onupgradeneeded = () => {
      const table = request.result.objectStoreNames.contains("samples")
        ? request.transaction!.objectStore("samples")
        : request.result.createObjectStore("samples", { keyPath: "id" });
      if (!table.indexNames.contains("byKindTime"))
        table.createIndex("byKindTime", ["kind", "time"]);
      if (!table.indexNames.contains("time")) table.createIndex("time", "time");
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        recent.clear();
        request.result.close();
        database = undefined;
      };
      observeOtherWindows();
      resolve(request.result);
    };
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  }));
}
const updates = new EventTarget();
// Keep only recent observations, never projections or message bodies. A different
// window may have corrected an earlier reading, so invalidate on its commit.
const recent = new Map<string, Sample>();
const MAX_RECENT = 2048;
let channel: BroadcastChannel | undefined;
function observeOtherWindows() {
  if (channel || typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel("custom-workspace-history");
  channel.addEventListener("message", ({ data }) => {
    if (data !== "turn" && data !== "contact") return;
    recent.clear();
    updates.dispatchEvent(new Event(data));
  });
}
let lastClean = 0;
let failed = false;
function failure() {
  recent.clear();
  lastClean = 0;
  failed = true;
  updates.dispatchEvent(new Event("failure"));
}
export function record(samples: Sample[]) {
  if (!samples.length) return;
  void open()
    .then((db) => {
      const now = Date.now();
      const changed = new Map<string, Sample>();
      for (const sample of samples)
        if (sample.time > now - 91 * dayMs) changed.set(sample.id, sample);
      const batch = [...changed.values()].filter(
        (sample) => sample.kind === "limit" || !Equal.equals(recent.get(sample.id), sample),
      );
      if (!batch.length && now - lastClean <= dayMs) return;
      const tx = db.transaction("samples", "readwrite");
      const store = tx.objectStore("samples");
      if (now - lastClean > dayMs) {
        lastClean = now;
        const old = store.index("time").openKeyCursor(IDBKeyRange.upperBound(now - 91 * dayMs));
        old.onsuccess = () => {
          const cursor = old.result;
          if (cursor) {
            store.delete(cursor.primaryKey);
            cursor.continue();
          }
        };
      }
      for (const sample of batch) {
        store.put(sample);
        if (sample.kind === "limit") continue;
        recent.set(sample.id, sample);
        if (recent.size > MAX_RECENT) recent.delete(recent.keys().next().value!);
      }
      tx.oncomplete = () => {
        for (const kind of new Set(batch.map((s) => s.kind))) {
          updates.dispatchEvent(
            new CustomEvent(kind, { detail: batch.filter((s) => s.kind === kind) }),
          );
          // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Same-origin invalidation only.
          if (kind !== "limit") channel?.postMessage(kind);
        }
      };
      tx.onabort = failure;
    })
    .catch(failure);
}
export function useSamples<K extends Sample["kind"]>(kind: K, enabled = true) {
  const [rows, setRows] = useState<Extract<Sample, { kind: K }>[]>([]);
  const [error, setError] = useState(() => failed);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribe to the local observation store only while the relevant view is mounted
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let loaded = false;
    const fail = () => {
      loaded = false;
      if (active) setError(true);
    };
    const read = (event?: Event) => {
      if (loaded && event instanceof CustomEvent) {
        const batch: Extract<Sample, { kind: K }>[] = event.detail;
        const cutoff = Date.now() - 91 * dayMs;
        const ids = new Set(batch.map((s) => s.id));
        setRows((old) => [
          ...old.filter((s) => s.time > cutoff && !ids.has(s.id)),
          ...batch.filter((s) => s.time > cutoff),
        ]);
        return;
      }
      void open()
        .then((db) => {
          const query = db
            .transaction("samples")
            .objectStore("samples")
            .index("byKindTime")
            .getAll(
              IDBKeyRange.bound([kind, Date.now() - 91 * dayMs], [kind, Number.MAX_SAFE_INTEGER]),
            );
          query.onsuccess = () => {
            if (active) {
              loaded = true;
              failed = false;
              setRows(query.result);
              setError(false);
            }
          };
          query.onerror = fail;
        })
        .catch(fail);
    };
    read();
    updates.addEventListener(kind, read);
    updates.addEventListener("failure", fail);
    return () => {
      active = false;
      updates.removeEventListener(kind, read);
      updates.removeEventListener("failure", fail);
    };
  }, [kind, enabled]);
  return { rows, error };
}
const providers = new Map(
  Object.entries(PROVIDER_PRESENTATION).map(([name, value]) => [
    value.driverKind,
    name as UsageProviderKind,
  ]),
);
export function startWorkspaceObservations(router: AnyRouter, registry: AtomRegistry.AtomRegistry) {
  const watched = new Map<string, () => void>();
  function observe(ref: ScopedThreadRef) {
    const atom = environmentThreadDetails.quietThreadAtom(ref);
    const thread = threadKey(ref);
    let previous: ThreadStructure | undefined;
    function read() {
      const p = registry.get(atom)?.projection;
      if (!p || previous === p) return;
      const batch: Sample[] = [];
      if (p.providerTurns !== previous?.providerTurns) {
        const drivers = new Map(p.providerThreads.map((t) => [t.id, t.driver]));
        for (const [index, t] of p.providerTurns.entries()) {
          if (t === previous?.providerTurns[index] || !t.completedAt || !t.model) continue;
          const usage = t.turnTokenUsage;
          const driver = drivers.get(t.providerThreadId);
          const provider = driver && providers.get(driver);
          if (
            !provider ||
            usage?.usageStatus !== "complete" ||
            usage.localCommand ||
            (usage.models?.length ?? 0) > 1
          )
            continue;
          const cached = usage.cachedInputTokens ?? 0;
          const write = usage.cacheCreationTokens ?? 0;
          batch.push({
            id: JSON.stringify(["turn", thread, t.id]),
            kind: "turn",
            time: DateTime.toEpochMillis(t.completedAt),
            thread,
            provider,
            model: t.model,
            input: Math.max(0, usage.inputTokens - cached - write),
            read: cached,
            write,
            output: usage.outputTokens,
          });
        }
      }
      const items = p.visibleTurnItems;
      const prior = previous?.visibleTurnItems;
      if (items !== prior) {
        const changed = prior && getProjectionArrayReplacementIndex(prior, items);
        const end = changed === undefined ? items.length : changed + 1;
        for (let i = changed ?? 0; i < end; i++) {
          const row = items[i]!;
          if (row === prior?.[i] || row.visibility !== "local" || row.item.type !== "user_message")
            continue;
          const item = row.item;
          const sender =
            item.linkedSender ??
            (item.senderThreadId ? scopeThreadRef(ref.environmentId, item.senderThreadId) : null);
          if (!sender || String(item.messageId) === ref.threadId) continue;
          const pair = pairKey(thread, threadKey(sender));
          const time = DateTime.toEpochMillis(item.startedAt ?? item.updatedAt);
          batch.push({ kind: "contact", id: JSON.stringify(["contact", pair, time]), pair, time });
        }
      }
      previous = p;
      record(batch);
    }
    const stop = registry.subscribe(atom, read, { immediate: true });
    return () => {
      read();
      stop();
    };
  }
  function sync() {
    const wanted = new Map<string, ScopedThreadRef>();
    for (const [env, ids] of registry.get(runningThreadKeepAliveAtom)) {
      for (const id of ids) {
        const ref = scopeThreadRef(env, id);
        wanted.set(threadKey(ref), ref);
      }
    }
    const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    if (target?.kind === "server") wanted.set(threadKey(target.threadRef), target.threadRef);
    for (const [key, stop] of watched)
      if (!wanted.has(key)) {
        stop();
        watched.delete(key);
      }
    for (const [key, ref] of wanted) if (!watched.has(key)) watched.set(key, observe(ref));
  }
  registry.subscribe(runningThreadKeepAliveAtom, sync, { immediate: true });
  router.subscribe("onResolved", sync);
}

const seedSchema = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    thread: ThreadId,
    completed: Schema.String,
    driver: ProviderDriverKind,
    model: Schema.String,
    input: Schema.Number,
    cached: Schema.Number,
    written: Schema.Number,
    output: Schema.Number,
  }),
);
let seed: Promise<typeof seedSchema.Type> | undefined;
function loadHistory() {
  return (seed ??= fetch("/forecast-history.json")
    .then((r) => r.json())
    .then(Schema.decodeUnknownSync(seedSchema)));
}
export function useTurnHistory(enabled: boolean) {
  const { rows, error } = useSamples("turn", enabled);
  const env = useAtomValue(localEnvironmentIdAtom);
  const [backfill, setBackfill] = useState<Charge[]>([]);
  const [unavailable, setUnavailable] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- private builds can seed the local environment without fetching conversations
  useEffect(() => {
    if (
      !enabled ||
      !env ||
      document.querySelector<HTMLMetaElement>('meta[name="forecast-local"]')?.content !== env
    )
      return;
    let active = true;
    void loadHistory()
      .then((data) => {
        if (!active) return;
        const charges: Charge[] = [];
        for (const t of data) {
          const provider = providers.get(t.driver);
          const time = Date.parse(t.completed);
          if (!provider || !Number.isFinite(time) || time < Date.now() - 91 * dayMs) continue;
          const thread = threadKey(scopeThreadRef(env, t.thread));
          charges.push({
            kind: "turn",
            id: JSON.stringify(["turn", thread, t.id]),
            thread,
            time,
            provider,
            model: t.model,
            input: Math.max(0, t.input - t.cached - t.written),
            read: t.cached,
            write: t.written,
            output: t.output,
          });
        }
        setBackfill(charges);
      })
      .catch(() => {
        if (active) setUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, [enabled, env]);
  const merged = new Map(backfill.map((t) => [t.id, t]));
  for (const row of rows) merged.set(row.id, row);
  return { rows: [...merged.values()], error: error || unavailable };
}
