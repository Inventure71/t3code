import { projectKey, threadKey } from "@t3tools/client-runtime/state/entities";
import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  MessageId,
  NodeId,
  PlanId,
  ProjectId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { type OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { expect, it } from "vite-plus/test";
import { makeStreamingTimelineFixture, makeThreadFixture } from "../test-fixtures";
import { currentAgentPlan, progressChecklist } from "../state/customAgents";
import {
  filterConnections,
  collectAgents,
  highlightedAgents,
  launchSender,
  layoutAgents,
} from "./agentMap.logic";

const mac = EnvironmentId.make("mac");
const mini = EnvironmentId.make("mini");
const rootId = ThreadId.make("root");
const ref = { environmentId: mac, threadId: rootId };
const key = threadKey(ref);
const root = makeThreadFixture({ id: rootId, environmentId: mac });
const shell = (environmentId: EnvironmentId, overrides: Partial<OrchestrationV2ThreadShell>) =>
  presentThreadShell(environmentId, { ...root.source, status: "running", ...overrides });
const all = { device: null, project: null, status: "all" } as const;
const noAgents = () => [];

it("scopes edges by machine and retains ancestors without counting filtered or idle threads", () => {
  const app = ThreadId.make("worker");
  const one = shell(mac, {
    id: app,
    lineage: { parentThreadId: rootId, relationshipToParent: "subagent", rootThreadId: rootId },
  });
  const two = shell(mini, {
    id: app,
    projectId: ProjectId.make("remote"),
    delegatedFrom: { ...ref, threadId: app, title: "worker" },
    blockedOnThreadWait: true,
  });
  const sibling = shell(mac, { id: ThreadId.make("other"), lineage: one.lineage });
  const rows = collectAgents([root, one, two, sibling], () => null, noAgents);
  const group = layoutAgents(rows, all, false)[0]!;
  expect([group.running, group.waiting, group.lines, group.columns]).toEqual([2, 1, 2, 3]);
  const worker = threadKey({ environmentId: mac, threadId: app });
  const child = threadKey({ environmentId: mini, threadId: app });
  expect(rows.get(child)?.parent).toBe(worker);
  expect(highlightedAgents(group.points, worker)).toEqual(new Set([key, worker, child]));
  const filtered = layoutAgents(
    rows,
    { device: mini, project: projectKey(two), status: "waiting" },
    true,
  )[0]!;
  expect(filtered.points.map((p) => [p.depth, p.line, p.matched])).toEqual([
    [0, 0, false],
    [1, 1, false],
    [2, 2, true],
  ]);
  expect([filtered.running, filtered.waiting]).toEqual([0, 1]);
});

it("uses the original launch sender alone and never a later message, fork or similar title", () => {
  const threadId = ThreadId.make("command:mcp:launch");
  const target = { environmentId: mac, threadId };
  const user = makeStreamingTimelineFixture("").visibleTurnItems[0]!.item;
  if (user.type !== "user_message") throw new Error("Missing user message");
  const message = { ...user, threadId, senderThreadId: rootId };
  expect(launchSender(target, message)).toBeNull();
  const first = { ...message, messageId: MessageId.make(threadId) };
  expect(launchSender(target, first)).toEqual(ref);
  expect(
    launchSender(target, {
      ...first,
      linkedSender: { environmentId: mini, threadId: rootId, title: "Other" },
    })?.environmentId,
  ).toBe(mini);
  const launched = shell(mac, {
    id: threadId,
    createdBy: "agent",
    creationSource: "mcp",
    projectId: ProjectId.make("gloss"),
  });
  const fork = shell(mac, {
    ...launched.source,
    id: ThreadId.make("fork"),
    lineage: { relationshipToParent: "fork", parentThreadId: rootId, rootThreadId: rootId },
  });
  const reads: string[] = [];
  const rows = collectAgents(
    [root, launched, fork],
    (r) => {
      reads.push(r.threadId);
      return launchSender(r, first);
    },
    noAgents,
  );
  expect(reads).toEqual([threadId]);
  expect(rows.get(threadKey(target))).toMatchObject({ parent: key, edge: "launch" });
  expect(layoutAgents(rows, all, false)).toHaveLength(2);
  const day = 86400000;
  const now = Date.parse(launched.createdAt) + day * 2;
  const prefs = { mode: "relevant", days: 1, hidden: [] } as const;
  const id = threadKey(target);
  const filtered = filterConnections(rows, prefs, now, day, () => undefined);
  expect(filtered.rows.get(id)?.parent).toBeNull();
  expect(filterConnections(rows, prefs, now, day, () => now - 1000).rows.get(id)?.parent).toBe(key);
  expect(
    filterConnections(rows, { ...prefs, mode: "all" }, now, day, () => undefined).rows.get(id)
      ?.parent,
  ).toBe(key);
  expect(rows.get(id)?.parent).toBe(key);
  expect(collectAgents([launched], () => ref, noAgents).get(threadKey(target))?.parent).toBeNull();
});

it("ignores archived threads, keeps disconnected work out of live counts and breaks cycles", () => {
  const remote = { ...ref, environmentId: mini, title: "remote" };
  const rows = collectAgents(
    [
      shell(mac, { delegatedFrom: remote }),
      shell(mini, { delegatedFrom: { ...ref, title: "local" } }),
      { ...root, id: ThreadId.make("archived"), archivedAt: root.createdAt },
      shell(mac, {
        id: ThreadId.make("settled"),
        settledOverride: "settled",
        blockedOnThreadWait: true,
        status: "waiting",
      }),
      {
        ...shell(mac, { id: ThreadId.make("away"), latestRunId: RunId.make("run") }),
        connectionPhase: "offline",
      },
    ],
    () => null,
    noAgents,
  );
  expect(layoutAgents(rows, all, false).flatMap((group) => group.points)).toHaveLength(2);
});

it("shows only the current run's last usable checklist and respects a cleared plan", () => {
  const runId = RunId.make("now");
  const plan = {
    id: PlanId.make("plan"),
    threadId: rootId,
    runId,
    nodeId: NodeId.make("node"),
    kind: "todo_list",
    status: "active",
    steps: [{ id: "1", text: "Build", status: "completed" }],
  } as const;
  expect(currentAgentPlan([plan], RunId.make("later"))).toBeNull();
  expect(currentAgentPlan([{ ...plan, status: "superseded" }], runId)).toBeNull();
  expect(currentAgentPlan([plan, { ...plan, steps: [] }], runId)).toBeNull();
  expect(currentAgentPlan([plan, { ...plan, runId: RunId.make("past") }], runId)).toBe(plan);
  const later = RunId.make("later");
  const unfinished = { ...plan, steps: [{ id: "1", text: "Build", status: "running" as const }] };
  const runs = [
    { id: runId, ordinal: 1, status: "completed" },
    { id: later, ordinal: 2, status: "running" },
  ] as const;
  expect(progressChecklist({ plans: [unfinished], runs }, later)).toEqual({
    plan: unfinished,
    previous: true,
  });
  expect(progressChecklist({ plans: [plan], runs }, later)).toBeNull();
  expect(
    progressChecklist({ plans: [unfinished, { ...plan, runId: later, steps: [] }], runs }, later),
  ).toBeNull();
  expect(
    progressChecklist({ plans: [{ ...plan, runId: later }, unfinished], runs }, later)?.previous,
  ).toBe(false);
});
