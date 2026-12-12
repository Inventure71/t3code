import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useNavigate } from "@tanstack/react-router";
import { AssistantCitation } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { BookmarkIcon, CornerLeftUpIcon, XIcon } from "lucide-react";
import { createContext, use, useState } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { openAssistantCitation } from "../../lib/assistantCitationNavigation";
import { readThreadShell } from "../../state/entities";
import type { TimelineEntry } from "../../session-logic";
import type { ChatMessage, TurnDiffSummary } from "../../types";
import { Button } from "../ui/button";
import { Popover, PopoverTrigger, PopoverPopup } from "../ui/popover";
import {
  markdownPlainText,
  resolveTimelineMinimapPreview,
  type TimelineMinimapItem,
} from "./timelineMinimapItems";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

const Saved = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    excerpt: Schema.String,
    quote: Schema.optionalKey(AssistantCitation),
  }),
);
type Mark = (typeof Saved.Type)[number];
function keyOf(mark: Mark) {
  return JSON.stringify([mark.id, mark.quote?.start, mark.quote?.end]);
}
export function useReadingMarks(thread: string) {
  const [marks, save] = useLocalStorage("t3code:reading-marks:" + thread, [], Saved);
  const has = (mark: Mark) => marks.some((m) => keyOf(m) === keyOf(mark));
  const toggle = (mark: Mark) =>
    save((current) => {
      const others = current.filter((m) => keyOf(m) !== keyOf(mark));
      return others.length === current.length ? [mark, ...current] : others;
    });
  return { marks, has, toggle };
}
export const ReadingMarks = createContext<ReturnType<typeof useReadingMarks> | null>(null);

export function SaveMessage({ message }: { message: ChatMessage }) {
  const store = use(ReadingMarks);
  const gt = useGT();
  if (!store || message.streaming || message.role === "system") return null;
  const active = store.has({ id: message.id, excerpt: "" });
  return (
    <span
      className="pointer-events-none absolute inset-y-0 end-0 z-10 opacity-0 group-hover/reading:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100"
      style={active ? { opacity: 1 } : undefined}
    >
      <span className="pointer-events-auto sticky top-10 block">
        <Button
          variant="ghost-muted"
          size="icon-sm"
          aria-label={active ? gt`Remove bookmark` : gt`Bookmark message`}
          aria-pressed={active}
          onClick={() =>
            store.toggle({
              id: message.id,
              excerpt: markdownPlainText(message.text.slice(0, 320)).slice(0, 140) || gt`Message`,
            })
          }
        >
          <BookmarkIcon fill={active ? "currentColor" : "none"} />
        </Button>
      </span>
    </span>
  );
}

export function SavePassage({
  citation,
  dismiss,
}: {
  citation: AssistantCitation;
  dismiss: () => void;
}) {
  const gt = useGT();
  const store = use(ReadingMarks);
  if (!store) return null;
  const mark = { id: citation.messageId, excerpt: citation.text.slice(0, 140), quote: citation };
  const active = store.has(mark);
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        store.toggle(mark);
        dismiss();
      }}
    >
      <BookmarkIcon fill={active ? "currentColor" : "none"} />
      {active ? gt`Remove bookmark` : gt`Bookmark`}
    </Button>
  );
}

export function ReadingBar({
  prompt,
  rows,
  jump,
}: {
  prompt: TimelineMinimapItem | null;
  rows: readonly MessagesTimelineRow[];
  jump: (index: number) => void;
}) {
  const gt = useGT();
  const store = use(ReadingMarks);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const question = resolveTimelineMinimapPreview(
    prompt && { ...prompt, assistantText: null },
  )?.userText;
  if (!store || (!question && !store.marks.length)) return null;
  return (
    <div className="chat-composer-lane pointer-events-none absolute inset-x-0 top-1 z-30">
      <div className="mx-auto flex max-w-(--chat-content-max-width) items-center justify-end gap-2">
        {prompt && question && (
          <SharedTooltipTrigger
            label={question}
            side="bottom"
            render={
              <button
                type="button"
                className="dropdown-glass pointer-events-auto mx-auto flex min-w-0 max-w-[85%] cursor-pointer items-center gap-2 rounded-full border border-border/70 px-3 py-1.5 text-xs text-muted-foreground shadow-sm hover:text-foreground"
                onClick={() => jump(prompt.rowIndex)}
              />
            }
          >
            <CornerLeftUpIcon className="size-3 shrink-0" />
            <span dir="auto" className="truncate">
              {question}
            </span>
          </SharedTooltipTrigger>
        )}
        {!!store.marks.length && (
          <div className="pointer-events-auto">
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger
                render={<Button variant="secondary" size="compact" aria-label={gt`Bookmarks`} />}
              >
                <BookmarkIcon />
                {store.marks.length}
              </PopoverTrigger>
              <PopoverPopup align="end" width="md" padding="compact">
                <h3 className="px-1.5 py-1 text-xs font-medium text-secondary-label">{gt`Bookmarks`}</h3>
                <div className="max-h-72 overflow-y-auto">
                  {open &&
                    store.marks.map((mark) => {
                      const index = rows.findIndex(
                        (row) => row.kind === "message" && row.message.id === mark.id,
                      );
                      const unavailable = !mark.quote && index < 0;
                      return (
                        <div className="flex items-center gap-1" key={keyOf(mark)}>
                          <button
                            type="button"
                            disabled={unavailable}
                            className="min-w-0 flex-1 cursor-pointer rounded-lg p-2 text-left text-sm hover:bg-accent disabled:cursor-default disabled:text-muted-foreground"
                            onClick={() => {
                              setOpen(false);
                              if (mark.quote)
                                openAssistantCitation(
                                  navigate,
                                  mark.quote,
                                  readThreadShell(mark.quote)?.source ?? null,
                                );
                              else jump(index);
                            }}
                          >
                            <span className="line-clamp-2" dir="auto">
                              {mark.excerpt}
                            </span>
                            {unavailable && (
                              <span className="text-xs">{gt`Message not loaded`}</span>
                            )}
                          </button>
                          <Button
                            variant="ghost-muted"
                            size="icon-sm"
                            aria-label={gt`Remove bookmark`}
                            onClick={() => {
                              if (store.marks.length === 1) setOpen(false);
                              store.toggle(mark);
                            }}
                          >
                            <XIcon />
                          </Button>
                        </div>
                      );
                    })}
                </div>
              </PopoverPopup>
            </Popover>
          </div>
        )}
      </div>
    </div>
  );
}

export type TurnSignal = "approval" | "error" | "plan" | "change" | "answer" | "bookmark";
export function turnSignals(
  entries: readonly TimelineEntry[],
  diffs: readonly TurnDiffSummary[],
  marks: readonly Mark[],
  rows: readonly MessagesTimelineRow[],
) {
  const answers = new Set(
    rows.flatMap((row) =>
      row.kind === "message" &&
      (row.showAssistantMeta || row.assistantMetaBelow) &&
      !row.assistantCopyStreaming &&
      (!row.projectedItem || row.projectedItem.item.status === "completed")
        ? [row.message.id]
        : [],
    ),
  );
  const signals = new Map<string, Set<TurnSignal>>();
  const edited = new Set(
    diffs.filter((d) => d.files.length || d.repositories?.length).map((d) => d.runId),
  );
  const saved = new Set(marks.map((mark) => mark.id));
  let current: Set<TurnSignal> | undefined;
  for (const entry of entries) {
    if (entry.kind === "message" && entry.message.role === "user") {
      current = new Set();
      signals.set(entry.id, current);
    }
    if (!current) continue;
    if (entry.kind === "message") {
      const message = entry.message;
      if (saved.has(message.id)) current.add("bookmark");
      if (message.runId && edited.has(message.runId)) current.add("change");
      if (answers.has(message.id) && message.text.trim()) current.add("answer");
      if (entry.projectedItem?.item.status === "failed") current.add("error");
    }
    if (entry.kind === "proposed-plan") current.add("plan");
    if (entry.kind === "work") {
      if (entry.entry.tone === "error" || entry.entry.toolLifecycleStatus === "failed")
        current.add("error");
      if (entry.entry.changedFiles?.length) current.add("change");
    }
    const item =
      entry.kind === "work"
        ? entry.entry.projectedItem?.item
        : entry.kind === "event"
          ? entry.projectedItem.item
          : undefined;
    const type = item?.type ?? (entry.kind === "work" ? entry.entry.itemType : undefined);
    if (type === "approval_request") current.add("approval");
    if (type === "file_change") current.add("change");
    if (item?.status === "failed") current.add("error");
  }
  return signals;
}

const orderedSignals: TurnSignal[] = ["error", "approval", "bookmark", "plan", "change", "answer"];
const colors = {
  approval: "bg-warning",
  error: "bg-error",
  plan: "bg-info",
  change: "bg-success",
  answer: "bg-foreground/60",
  bookmark: "bg-primary",
};
export function SignalDots({
  signals,
  labels = false,
}: {
  signals: ReadonlySet<TurnSignal>;
  labels?: boolean;
}) {
  const gt = useGT();
  const visible = orderedSignals.filter((signal) => signals.has(signal));
  const titles = labels
    ? {
        approval: gt`Approval`,
        error: gt`Error`,
        plan: gt`Plan`,
        change: gt`Changes`,
        answer: gt`Final answer`,
        bookmark: gt`Bookmark`,
      }
    : null;
  return (
    <span
      className={
        labels
          ? "mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground"
          : "absolute top-0 left-0 flex -translate-y-1/2 gap-0.5"
      }
    >
      {(labels ? visible : visible.slice(0, 2)).map((s) => (
        <span className="flex items-center gap-1" key={s}>
          <span className={"size-1 rounded-full ring-1 ring-background/60 " + colors[s]} />
          {titles?.[s]}
        </span>
      ))}
    </span>
  );
}
