import { useEffect, use } from "react";
import { isCustomMacFrontend } from "../customMacFrontend";
import { BackgroundThreadContext } from "../components/chat/backgroundThread";
import type { TimelineEntry } from "../session-logic";

let latest: { prompt: string; reply: string } | undefined;

export function useRememberGlossExample(entries: readonly TimelineEntry[], working: boolean) {
  const background = use(BackgroundThreadContext);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep a bounded sample of the last foreground conversation in memory for the settings preview
  useEffect(() => {
    if (!isCustomMacFrontend || background || working) return;
    let reply = "";
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i]!;
      if (entry.kind !== "message") continue;
      const message = entry.message;
      if (message.role === "assistant" && !message.streaming && !reply && message.text.trim())
        reply = message.text.slice(0, 1200);
      if (message.role === "user" && reply) {
        latest = { prompt: message.text.slice(0, 600), reply };
        return;
      }
    }
    latest = undefined;
  }, [entries, background, working]);
}

export function recentGlossExample() {
  return latest;
}
