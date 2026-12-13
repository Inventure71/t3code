import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { use, useEffect, useRef } from "react";
import { BackgroundThreadContext } from "./backgroundThread";
import type { MessagesTimelineHistoryControls } from "./MessagesTimeline";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";
import type { TimelineMinimapItem } from "./timelineMinimapItems";
import type { ChatMessage } from "../../types";

// Agent handoffs and answers to question cards also arrive with the user role.
const personalPrompts = new WeakMap<ChatMessage, boolean>();
export function isPersonalPrompt(message: ChatMessage) {
  const cached = personalPrompts.get(message);
  if (cached !== undefined) return cached;
  const personal =
    message.role === "user" &&
    (!message.createdBy || message.createdBy === "user") &&
    !message.senderThreadId &&
    !message.linkedSender &&
    !message.id.startsWith("async-answer:") &&
    resolveUserMessagePresentation(message).attribution === null;
  personalPrompts.set(message, personal);
  return personal;
}

export function readingPrompts(
  rows: readonly MessagesTimelineRow[],
  items: readonly TimelineMinimapItem[],
) {
  const prompts: TimelineMinimapItem[] = [];
  for (const item of items) {
    const row = rows[item.rowIndex];
    if (row?.kind !== "message") continue;
    const message = row.message;
    if (!isPersonalPrompt(message)) continue;
    if (item.userText?.trim()) {
      prompts.push(item);
    } else {
      const names = message.attachments?.map((a) => a.name).join(", ");
      if (names) prompts.push({ ...item, userText: names });
    }
  }
  return prompts;
}

// The footer can stay on screen after the last readable line has scrolled out.
export function isPromptClipped(row: HTMLElement | undefined, viewport: HTMLElement | undefined) {
  const body =
    row?.querySelector("[data-user-message-body]") ??
    row?.querySelector("[data-user-message-bubble]");
  if (!body || !viewport) return false;
  const rect = body.getBoundingClientRect();
  return rect.bottom - viewport.getBoundingClientRect().top < Math.min(rect.height / 2, 16);
}

export function pinnedPromptId(
  prompts: readonly TimelineMinimapItem[],
  range: { start: number | null; end: number | null },
  gapRows: readonly number[],
  bodyAboveViewport: (index: number) => boolean,
  focused = false,
) {
  const { start, end } = range;
  if (start === null || end === null) return null;
  const prompt = prompts.findLast((item) => item.rowIndex <= end);
  if (!prompt || (!focused && prompt.rowIndex > start)) return null;
  if (!focused && prompt.rowIndex === start && !bodyAboveViewport(start)) return null;
  if (gapRows.some((index) => index > prompt.rowIndex && index <= start)) return null;
  return prompt.id;
}

export function useEarlierPrompt(
  thread: string,
  history: MessagesTimelineHistoryControls | undefined,
) {
  const background = use(BackgroundThreadContext);
  const requested = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A cold-open page can start in the middle of a long run. Ask the existing bounded history loader once.
  useEffect(() => {
    if (
      background ||
      !history?.hasMoreHistory ||
      history.loading ||
      history.error ||
      history.gaps?.length ||
      requested.current === thread
    )
      return;
    requested.current = thread;
    history.onLoadEarlier();
  }, [thread, background, history]);
}
