import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import type { Presentation } from "./formatterPresentation";
import { useGlossFeedback, type FeedbackCapabilities } from "./glossClient";
import {
  overlay,
  mergeLines,
  readCorrections,
  revisionOf,
  storageKey,
  type Change,
  type Submission,
} from "./glossFeedback";
import { readDisplay } from "./glossSelection";

const openEvent = "t3-gloss-correct";
export function openCorrections(root: Element | undefined | null, range?: Range) {
  root?.dispatchEvent(new CustomEvent(openEvent, { detail: range }));
}

type RecordState = { key: string; text: string; revision: string; history: Submission[] };
type Draft = ReturnType<typeof readDisplay> & {
  view: Presentation;
  capabilities: FeedbackCapabilities;
  record: RecordState;
  ambiguous: boolean;
  replyWidth?: number | undefined;
};

export function useGlossCorrections(
  id: string | undefined,
  base: Presentation | null,
  ref: RefObject<HTMLElement | null>,
) {
  const key = id && base ? storageKey(id) : null;
  const text = key ? base?.result.text : undefined;
  const supported = useGlossFeedback(Boolean(key));
  const [record, setRecord] = useState<RecordState | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Async source fingerprint and local storage belong to the exact mounted reply.
  useEffect(() => {
    if (!key || !text) return;
    let live = true;
    const load = () =>
      void revisionOf(text).then((revision) => {
        if (!live) return;
        setRecord({ key, text, revision, history: readCorrections(key, revision, text.length) });
      });
    load();
    const refresh = (event: StorageEvent) => {
      if (event.key === key) load();
    };
    window.addEventListener("storage", refresh);
    return () => {
      live = false;
      window.removeEventListener("storage", refresh);
    };
  }, [key, text]);
  const active = record && key === record.key && record.text === text ? record : null;
  if (draft && draft.record !== active) setDraft(null);
  const view =
    active && base
      ? {
          ...base,
          reader: Boolean(supported),
          lines: mergeLines(
            [],
            active.history.flatMap((item) => item.lines ?? []),
          ),
          corrections: active.history.reduce<Change[]>(
            (all, item) => overlay(all, item.changes),
            [],
          ),
        }
      : base;
  const available = Boolean(supported && active && view);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Binds selection and message actions to this committed Markdown element, including separate meta rows.
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || !supported || !active || !view) return;
    const open = (event: Event) => {
      const range = (event as CustomEvent<Range | null>).detail ?? undefined;
      if (range && (range.collapsed || !root.contains(range.commonAncestorContainer))) return;
      const snapshot = readDisplay(root, active.text, range, undefined, supported);
      setDraft({
        ...snapshot,
        capabilities: supported,
        replyWidth: root.closest("[data-thread-find-text]")?.getBoundingClientRect().width,
        view,
        record: active,
        ambiguous: Boolean(snapshot.unmapped || (range && !snapshot.passage.ranges.length)),
      });
    };
    root.addEventListener(openEvent, open);
    return () => root.removeEventListener(openEvent, open);
  }, [ref, active, view, supported]);
  return {
    view,
    available,
    revision: available ? active?.revision : undefined,
    draft: draft?.record === active ? draft : null,
    close: () => setDraft(null),
    commit(history: Submission[]) {
      if (!active) return;
      const { key, revision } = active;
      if (history.length) localStorage.setItem(key, JSON.stringify({ revision, history }));
      else localStorage.removeItem(key);
      setRecord({ ...active, history });
      setDraft(null);
    },
  };
}
export type Corrections = ReturnType<typeof useGlossCorrections>;
