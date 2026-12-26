import { useEffect, use } from "react";
import { desktopCapabilities } from "../customDesktopFrontend";
import { BackgroundThreadContext } from "../components/chat/backgroundThread";
import { isPersonalPrompt } from "../components/chat/pinnedPrompt";
import type { ChatMessage } from "../types";
import type { TimelineEntry } from "../session-logic";

let latest: { prompt: string; reply: string } | undefined;

export function useRememberGlossExample(entries: readonly TimelineEntry[], working: boolean) {
  const background = use(BackgroundThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep a bounded sample of the last foreground conversation in memory for the settings preview
  useEffect(() => {
    if (!desktopCapabilities.gloss || background || working) return;
    const replies = new Map<ChatMessage["runId"], string>();
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (entry.kind !== "message") continue;
      const message = entry.message;
      if (
        message.role === "assistant" &&
        !message.streaming &&
        !replies.has(message.runId) &&
        (!entry.projectedItem || entry.projectedItem.item.status === "completed") &&
        message.text.trim()
      )
        replies.set(message.runId, message.text);
      const reply = replies.get(message.runId);
      if (reply && isPersonalPrompt(message)) {
        latest = { prompt: message.text.slice(0, 600), reply: reply.slice(0, 1200) };
        return;
      }
    }
    latest = undefined;
  }, [entries, background, working]);
}

export function recentGlossExample() {
  return latest;
}
