import { EnvironmentId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";

import {
  attentionNavigationForThread,
  hasUnreadAttentionResult,
  resolveAttentionTarget,
} from "./threadAttention";

const runId = RunId.make("completed-run");
const requestId = RuntimeRequestId.make("question");
const completedAt = "2026-03-17T19:12:28.000Z";
const unseen = {
  archivedAt: null,
  latestRun: {
    runId,
    status: "completed",
    completedAt,
    startedAt: completedAt,
    requestedAt: completedAt,
    assistantMessageId: null,
  },
  lastVisitedAt: "2026-03-16T19:12:28.000Z",
  hasPendingApprovals: false,
  hasPendingUserInput: false,
  runtime: null,
  interactionMode: "default",
  hasActionableProposedPlan: false,
  pendingBackgroundTasks: [],
  visibleItemCount: 3,
  lineage: {
    rootThreadId: ThreadId.make("thread"),
    parentThreadId: null,
    relationshipToParent: null,
  },
  source: {
    activeRunId: null,
    latestVisibleMessage: null,
    pendingRuntimeRequest: null,
    latestRunCompletedAt: DateTime.makeUnsafe(completedAt),
  },
} satisfies Parameters<typeof resolveAttentionTarget>[0];

it("uses the visit watermark for completed results and never clears an open question on visit", () => {
  expect(resolveAttentionTarget(unseen)).toMatchObject({ kind: "completion", runId });
  const read = { ...unseen, lastVisitedAt: completedAt };
  expect(resolveAttentionTarget(read)).toBeNull();
  const question = {
    ...read,
    hasPendingUserInput: true,
    source: {
      ...read.source,
      pendingRuntimeRequest: {
        id: requestId,
        kind: "user_input" as const,
        createdAt: DateTime.makeUnsafe(completedAt),
      },
    },
  };
  expect(resolveAttentionTarget(question)).toMatchObject({ kind: "input", requestId });
  expect(hasUnreadAttentionResult(question)).toBe(false);
  const unreadQuestion = { ...question, lastVisitedAt: unseen.lastVisitedAt };
  expect(resolveAttentionTarget(unreadQuestion)).toMatchObject({ kind: "input", requestId });
  expect(hasUnreadAttentionResult(unreadQuestion)).toBe(true);
  expect(resolveAttentionTarget({ ...question, hasPendingUserInput: false })).toBeNull();
});

it("keeps background stages, stops, and runs that are still executing out of results", () => {
  expect(
    resolveAttentionTarget({
      ...unseen,
      source: { ...unseen.source, latestRunStopRequested: true },
    }),
  ).toBeNull();
  expect(
    resolveAttentionTarget({
      ...unseen,
      source: { ...unseen.source, latestRunBackgroundWake: true },
    }),
  ).toBeNull();
  expect(
    resolveAttentionTarget({ ...unseen, source: { ...unseen.source, activeRunId: runId } }),
  ).toBeNull();
  expect(
    resolveAttentionTarget({
      ...unseen,
      lineage: {
        ...unseen.lineage,
        relationshipToParent: "subagent",
        parentThreadId: ThreadId.make("parent"),
      },
    }),
  ).toBeNull();
});

it("authorizes a navigation target only for its own environment and thread", () => {
  const threadId = ThreadId.make("same-id");
  const machineA = EnvironmentId.make("machine-a");
  const machineB = EnvironmentId.make("machine-b");
  const link = { ...resolveAttentionTarget(unseen)!, key: "machine-a:same-id", token: "open" };
  expect(attentionNavigationForThread(link, { environmentId: machineB, threadId })).toBeUndefined();
  expect(attentionNavigationForThread(link, { environmentId: machineA, threadId })).toEqual(link);
});
