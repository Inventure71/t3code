import { MessageId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { type OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { deriveTimelineEntriesFromVisibleTurnItems } from "../../session-logic";
import { turnSignals, type SignalRun } from "./timelineSignals";

const runId = RunId.make("build");
const nextRun = RunId.make("release");
function base(ordinal: number) {
  const at = DateTime.makeUnsafe(ordinal * 1000);
  return {
    id: TurnItemId.make("item-" + ordinal),
    threadId: ThreadId.make("thread"),
    runId,
    ordinal,
    status: "completed" as const,
    startedAt: at,
    completedAt: at,
    updatedAt: at,
    title: null,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
  };
}
const prompt = (id: RunId, ordinal: number) =>
  ({
    ...base(ordinal),
    runId: id,
    messageId: MessageId.make("prompt-" + id),
    type: "user_message",
    text: "Check the build",
    createdBy: "user",
    creationSource: "web",
    inputIntent: "turn_start",
    attachments: [],
  }) satisfies OrchestrationV2TurnItem;
const command = (ordinal: number, input: string, exitCode: number) => ({
  ...base(ordinal),
  type: "command_execution" as const,
  input,
  exitCode,
  status: exitCode ? ("failed" as const) : ("completed" as const),
});
const first = prompt(runId, 0);
function markers(
  items: OrchestrationV2TurnItem[],
  runs: SignalRun[] = [],
  marks: { id: string }[] = [],
) {
  const entries = deriveTimelineEntriesFromVisibleTurnItems({
    optimisticMessages: [],
    visibleTurnItems: [first, ...items].map((item, position) => ({
      item,
      position,
      visibility: "local",
      sourceThreadId: item.threadId,
      sourceItemId: item.id,
    })),
  });
  return turnSignals(entries, marks, runs, null);
}
const failed = command(1, "vp build", 1);
const retried = command(2, "vp build", 0);
const firstId = "prompt-build";

it("shows no markers for tool failures, retries, changes or completed answers", () => {
  const change = {
    ...base(3),
    type: "file_change" as const,
    fileName: "app.ts",
    newStr: "updated",
  };
  const error = {
    ...base(4),
    type: "error" as const,
    failure: { class: "provider_error" as const, message: "Retry", code: null, retryable: true },
    retry: { attempt: 1, maxAttempts: 3, retryDelayMs: null },
  };
  const answer = {
    ...base(5),
    type: "assistant_message" as const,
    messageId: MessageId.make("answer"),
    text: "Done",
    streaming: false,
  };
  for (const items of [[failed], [failed, retried, change, error, answer]]) {
    const result = markers(items, [{ id: runId, status: "completed" }], [{ id: "unrelated" }]);
    expect(result.get(firstId)?.dots.size ?? 0).toBe(0);
  }
});

it("keeps a failed run and a bookmarked response on their prompt across handoffs", () => {
  const update = {
    ...prompt(runId, 2),
    messageId: MessageId.make("worker-report"),
    createdBy: "agent" as const,
    creationSource: "mcp" as const,
  };
  const late = {
    ...base(4),
    type: "assistant_message" as const,
    messageId: MessageId.make("late"),
    text: "Partial reply",
    streaming: false,
  };
  const error = {
    ...base(5),
    type: "error" as const,
    status: "failed" as const,
    failure: {
      class: "provider_error" as const,
      message: "Connection lost",
      code: null,
      retryable: false,
    },
  };
  const result = markers(
    [failed, update, prompt(nextRun, 3), late, error],
    [{ id: runId, status: "failed", userMessageId: MessageId.make(firstId) }],
    [{ id: late.messageId }, { id: "prompt-release" }],
  );
  expect(result.get(firstId)?.dots).toEqual(new Set(["failed", "bookmark"]));
  expect(result.get(firstId)?.failure).toBe("Connection lost");
  expect(result.get(update.messageId)?.dots.size ?? 0).toBe(0);
  expect(result.get("prompt-release")?.dots).toEqual(new Set(["bookmark"]));
});
