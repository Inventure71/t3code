import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useNavigate } from "@tanstack/react-router";
import { AssistantCitation } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { BookmarkIcon, CornerLeftUpIcon, XIcon } from "lucide-react";
import { createContext, use, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isCustomMacFrontend } from "../../customMacFrontend";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { openAssistantCitation } from "../../lib/assistantCitationNavigation";
import { readThreadShell } from "../../state/entities";
import type { TurnSignal, TurnSignals } from "./timelineSignals";
import type { ChatMessage } from "../../types";
import { Button } from "../ui/button";
import { Popover, PopoverTrigger, PopoverPopup } from "../ui/popover";
import {
  markdownPlainText,
  userMessagePreview,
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
  const prompt = message.role === "user";
  return (
    <span
      data-message-bookmark=""
      className={`pointer-events-none absolute inset-y-0 right-0 z-10 pr-1 pb-1 ${prompt ? "pt-0.5" : "pt-1"}`}
    >
      <span className="sticky top-6 block">
        <span className="peer flex opacity-0 group-hover/reading:pointer-events-auto group-hover/reading:opacity-100 has-[:focus-visible]:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100">
          <Button
            variant="glass"
            size={prompt ? "icon-tiny" : "icon-xs-pill"}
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
        {active && (
          <BookmarkIcon
            aria-hidden="true"
            className="absolute top-0.5 right-1 size-2.5 fill-current text-primary group-hover/reading:hidden peer-has-[:focus-visible]:hidden pointer-coarse:hidden"
          />
        )}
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

const ReadingHeader = createContext<{
  target: HTMLDivElement | null;
  bind: (node: HTMLDivElement | null) => void;
} | null>(null);

// Each chat owns its header. Embedded chats must never publish controls into the parent.
export function ReadingLayout({ children }: { children: ReactNode }) {
  const [target, bind] = useState<HTMLDivElement | null>(null);
  return isCustomMacFrontend ? (
    <ReadingHeader value={{ target, bind }}>{children}</ReadingHeader>
  ) : (
    children
  );
}

export function ReadingSlot() {
  const header = use(ReadingHeader);
  return (
    <div
      ref={header?.bind}
      className="@container flex min-w-7 flex-1 items-center justify-end gap-2 empty:min-w-0 has-[[data-reading-bookmarks]]:min-w-24 @[42rem]/chat-title:has-[[data-reading-prompt]]:min-w-1/3"
    />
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
  const target = use(ReadingHeader)?.target;
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const text = prompt?.userText;
  const question = text ? userMessagePreview(text) : null;
  if (!store || (!question && !store.marks.length)) return null;
  const controls = (
    <>
      {prompt && question && (
        <SharedTooltipTrigger
          label={question}
          side="bottom"
          render={
            <button
              type="button"
              data-reading-prompt=""
              aria-label={question}
              className="pointer-events-auto flex h-7 min-w-7 max-w-md cursor-pointer items-center justify-center gap-1.5 rounded-lg px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={() => jump(prompt.rowIndex)}
            />
          }
        >
          <CornerLeftUpIcon className="size-3.5 shrink-0" />
          {target && (
            <span dir="auto" className="hidden truncate @[9rem]:block">
              {question}
            </span>
          )}
        </SharedTooltipTrigger>
      )}
      {!!store.marks.length && (
        <div data-reading-bookmarks="" className="pointer-events-auto shrink-0">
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
                          {unavailable && <span className="text-xs">{gt`Message not loaded`}</span>}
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
    </>
  );
  return target ? (
    createPortal(controls, target)
  ) : (
    <div className="pointer-events-none absolute end-2 top-1 z-30 flex items-center gap-2">
      {controls}
    </div>
  );
}

const orderedSignals: TurnSignal[] = [
  "failed",
  "unconfirmed",
  "recovered",
  "approval",
  "bookmark",
  "plan",
  "change",
  "answer",
];
const colors = {
  approval: "bg-warning",
  failed: "bg-error-foreground",
  recovered: "bg-warning-foreground",
  unconfirmed: "border border-muted-foreground bg-background",
  plan: "bg-info",
  change: "bg-success",
  answer: "bg-foreground/60",
  bookmark: "bg-primary",
};

function IssueDetail({ issue }: { issue: NonNullable<TurnSignals["issue"]> }) {
  const gt = useGT();
  const { item, outcome } = issue;
  if (outcome === "failed")
    return item?.type === "error" ? item.failure.message.slice(0, 200) : null;
  if (outcome === "recovered") {
    if (item?.type === "error") return gt`The provider confirmed a successful retry.`;
    if (item?.type === "command_execution") return gt`The same command succeeded on retry.`;
    return gt`The same tool succeeded with matching inputs.`;
  }
  const reason =
    item?.type === "command_execution" && item.exitCode != null && item.exitCode !== 0
      ? gt`Command exited with code ${{ code: item.exitCode }}.`
      : item?.type === "dynamic_tool" && item.toolName
        ? gt`${{ tool: item.toolName }} failed.`
        : gt`A step failed.`;
  return (
    <>
      {reason} {gt`No matching successful retry was recorded.`}
    </>
  );
}

export function SignalDots({
  signals,
  labels = false,
  issue,
}: {
  signals: ReadonlySet<TurnSignal>;
  labels?: boolean;
  issue?: TurnSignals["issue"];
}) {
  const gt = useGT();
  const visible = orderedSignals.filter((signal) => signals.has(signal));
  const titles = labels
    ? {
        approval: gt`Approval`,
        failed: gt`Run failed`,
        recovered: gt`Recovered`,
        unconfirmed: gt`Unconfirmed`,
        plan: gt`Plan`,
        change: gt`Changes`,
        answer: gt`Final answer`,
        bookmark: gt`Bookmark`,
      }
    : null;
  return (
    <>
      <span
        className={
          labels
            ? "mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground"
            : "absolute top-0 left-0 flex -translate-y-1/2 gap-0.5"
        }
      >
        {(labels ? visible : visible.slice(0, 2)).map((s) => (
          <span className="flex items-center gap-1" key={s}>
            <span
              className={
                (labels ? "size-1.5 " : "size-1 ") +
                "rounded-full ring-1 ring-background/60 " +
                colors[s]
              }
            />
            {titles?.[s]}
          </span>
        ))}
      </span>
      {issue && (
        <span className="mt-1 line-clamp-2 text-xs leading-4 text-pretty wrap-anywhere">
          <IssueDetail issue={issue} />
        </span>
      )}
    </>
  );
}
