import {
  MessageId,
  RunId,
  ThreadId,
  TurnItemId,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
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
function markers(items: OrchestrationV2TurnItem[], runs: SignalRun[] = []) {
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
  return turnSignals(entries, [], [], [], runs, null);
}
const failed = command(1, "vp build", 1);
const retried = command(2, "vp build", 0);
const firstId = "prompt-build";

it("requires a matching successful retry after the failure, even in a completed run", () => {
  expect(markers([failed, retried]).get(firstId)?.issue?.outcome).toBe("recovered");
  for (const other of [
    command(2, "vp test", 0),
    { ...retried, startedAt: first.startedAt },
    { ...retried, status: "running" as const },
    { ...retried, status: "cancelled" as const },
    { ...retried, status: "completed" as const, exitCode: 1 },
  ]) {
    expect(
      markers([failed, other], [{ id: runId, status: "completed" }]).get(firstId)?.issue?.outcome,
    ).toBe("unconfirmed");
  }
  expect(markers([failed, retried, command(3, "vp test", 2)]).get(firstId)?.issue?.outcome).toBe(
    "unconfirmed",
  );
});
it("keeps late results with their run and gives the failed run priority", () => {
  const next = prompt(nextRun, 2);
  const success = { ...command(3, "vp build", 0), runId: nextRun };
  const results = markers([failed, next, success]);
  expect(results.get(firstId)?.issue?.outcome).toBe("unconfirmed");
  expect(results.get("prompt-release")?.issue).toBeUndefined();
  const late = markers([failed, next, command(3, "vp build", 0)]);
  expect(late.get(firstId)?.issue?.outcome).toBe("recovered");
  expect(late.get("prompt-release")?.issue).toBeUndefined();
  const runs = [{ id: runId, status: "failed" as const, userMessageId: MessageId.make(firstId) }];
  expect(markers([failed, retried], runs).get(firstId)?.issue?.outcome).toBe("failed");
  expect(markers([], runs).get(firstId)?.issue?.outcome).toBe("failed");
});
it("keeps retries and late change markers with their originating work across handoffs", () => {
  const update = {
    ...prompt(runId, 2),
    messageId: MessageId.make("worker-report"),
    createdBy: "agent" as const,
    creationSource: "mcp" as const,
  };
  const change = {
    ...base(5),
    type: "file_change" as const,
    fileName: "app.ts",
    newStr: "updated",
  };
  const result = markers([failed, update, command(3, "vp build", 0), prompt(nextRun, 4), change]);
  expect(result.get(firstId)?.dots).toEqual(new Set(["recovered", "change"]));
  expect(result.get(update.messageId)?.dots.size).toBe(0);
  expect(result.get("prompt-release")?.dots.size).toBe(0);
});

it("matches tools by name and complete arguments and respects explicit provider recovery", () => {
  const tool = {
    ...base(1),
    type: "dynamic_tool" as const,
    toolName: "read",
    input: { path: "app.ts", line: 2 },
    status: "failed" as const,
  };
  const retry = { ...tool, ...base(2), input: { line: 2, path: "app.ts" } };
  expect(markers([tool, retry]).get(firstId)?.issue?.outcome).toBe("recovered");
  expect(
    markers([tool, { ...retry, input: { path: "app.ts", line: 3 } }]).get(firstId)?.issue?.outcome,
  ).toBe("unconfirmed");
  expect(
    markers([
      {
        ...base(1),
        type: "error",
        failure: { class: "provider_error", message: "Retry", code: null, retryable: true },
        retry: { attempt: 1, maxAttempts: 3, retryDelayMs: null },
      },
    ]).get(firstId)?.issue?.outcome,
  ).toBe("recovered");
});
