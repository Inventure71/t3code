import { findLatestTaskList } from "../session-logic";
import { useAtomValue } from "@effect/atom-react";
import { parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import {
  ORCHESTRATION_V2_WS_METHODS,
  type OrchestrationV2PlanArtifact,
} from "@t3tools/contracts/orchestrationV2";
import { type RunId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { connectionAtomRuntime } from "../connection/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import {
  environmentThreadDetails,
  environmentThreadShells,
  runningThreadKeepAliveAtom,
} from "./threads";

export function currentAgentPlan(plans: readonly OrchestrationV2PlanArtifact[], runId: RunId) {
  const plan = plans.findLast(
    (p) => p.kind === "todo_list" && p.runId === runId && p.status !== "superseded",
  );
  return plan?.kind === "todo_list" && plan.steps.length ? plan : null;
}

export function progressChecklist(
  projection: NonNullable<Parameters<typeof findLatestTaskList>[0]>,
  runId: RunId,
) {
  const plan = currentAgentPlan(projection.plans, runId);
  if (plan) return { plan, previous: false };
  if (projection.plans.some((p) => p.kind === "todo_list" && p.runId === runId)) return null;
  const latest = findLatestTaskList(projection);
  if (
    !latest ||
    latest.status === "completed" ||
    !latest.steps.some((step) => step.status === "running" || step.status === "pending")
  )
    return null;
  return { plan: latest, previous: true };
}
// Linked machines need run ordinals to order checklists, but never a transcript.
const remotePlans = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "custom-agent-plans",
  tag: ORCHESTRATION_V2_WS_METHODS.getThreadProjection,
  // Sidebar and lineage can briefly unmount together. The refresh signal still
  // invalidates a reused result when the run or item count changed in between.
  idleTtlMs: 10_000,
  staleTimeMs: 10_000,
  refreshTrigger: ({ environmentId, input }) =>
    Atom.make((get) => {
      const shell = get(
        environmentThreadShells.quietThreadShellAtom({ environmentId, threadId: input.threadId }),
      );
      return [shell?.source.activeRunId, shell?.itemCount].join("/");
    }).pipe(Atom.debounce(2000)),
});

const noPlan = Atom.make(null);
const planForThread = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  return Atom.make((get) => {
    const shell = get(environmentThreadShells.quietThreadShellAtom(ref));
    const runId =
      shell?.source.activeRunId ??
      (shell?.source.activityRunStatus === "running" ? shell.source.latestRunId : null);
    if (!shell || !runId || (shell.connectionPhase && shell.connectionPhase !== "connected"))
      return null;
    // A status icon must never start a full history stream over a remote connection.
    const kept = get(runningThreadKeepAliveAtom).get(ref.environmentId)?.has(ref.threadId);
    const projection = kept
      ? get(environmentThreadDetails.quietThreadAtom(ref))?.projection
      : AsyncResult.getOrElse(
          get(
            remotePlans({
              environmentId: ref.environmentId,
              input: { threadId: ref.threadId, fields: ["plans", "runs"] },
            }),
          ),
          () => null,
        );
    return projection ? progressChecklist(projection, runId) : null;
  }).pipe(Atom.setIdleTTL(0));
});

export function useAgentPlan(ref: ScopedThreadRef | null) {
  return useAtomValue(ref ? planForThread(threadKey(ref)) : noPlan);
}

const noChildren = Atom.make([]);
const childrenForPanel = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  // A linked agent can be blocked without asking a question. Keep the grouping and the row on the same live shell.
  return Atom.make((get) => {
    const children = get(environmentThreadShells.childThreadInputsAtom(ref));
    const tasks = get(environmentThreadDetails.quietThreadAtom(ref))?.projection.subagents;
    if (!tasks?.some((task) => task.remoteChild)) return children;
    const byThread = new Map(
      children.map((child) => [
        threadKey({ environmentId: child.environmentId, threadId: child.id }),
        child,
      ]),
    );
    for (const task of tasks) {
      if (!task.remoteChild) continue;
      const shell = get(environmentThreadShells.quietThreadShellAtom(task.remoteChild));
      if (shell) byThread.set(threadKey(task.remoteChild), shell);
    }
    return [...byThread.values()];
  }).pipe(Atom.setIdleTTL(0));
});

export function useAgentChildren(ref: ScopedThreadRef | null) {
  return useAtomValue(ref ? childrenForPanel(threadKey(ref)) : noChildren);
}
