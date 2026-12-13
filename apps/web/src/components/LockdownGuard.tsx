import { useBlocker, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useGT } from "gt-react";
import { readThreadShell, useQuietThreadShell } from "../state/entities";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { type LockTarget, blockDuringLockdown, toggleFocus, useFocusSession } from "../customFocus";
import { resolveUrgentThreadRequest } from "../threadAttention";
import { resolveThreadRouteTarget, type ThreadRouteTarget } from "../threadRoutes";
import { useThreadRouteTarget } from "../hooks/useThreadRouteTarget";
import { toastManager } from "./ui/toast";
import { Button } from "./ui/button";
import { ShieldIcon } from "lucide-react";
import { useAgentMap } from "./agentMapStore";
import { dispatchCommandPalette } from "../commandPaletteStore";

function destination(target: LockTarget) {
  const store = useComposerDraftStore.getState();
  const draftId = target.draftId ? DraftId.make(target.draftId) : null;
  const draft = draftId ? store.getDraftSession(draftId) : null;
  const promoted = draftId ? (draft?.promotedTo ?? store.getPromotedDraftRedirect(draftId)) : null;
  const { environmentId, threadId } = promoted ?? draft ?? target;
  return draft && draftId && !promoted
    ? ({ to: "/draft/$draftId", params: { draftId } } as const)
    : ({ to: "/$environmentId/$threadId", params: { environmentId, threadId } } as const);
}
function allowed(target: LockTarget, next: ThreadRouteTarget | null) {
  if (!next) return false;
  if (next.kind === "draft") return target.draftId === next.draftId;
  const { environmentId, threadId } = next.threadRef;
  const params = destination(target).params;
  if (
    "threadId" in params &&
    params.environmentId === environmentId &&
    params.threadId === threadId
  )
    return true;
  if (target.threadId === threadId && target.environmentId === environmentId) return true;
  const shell = readThreadShell(next.threadRef);
  return !!shell && !!resolveUrgentThreadRequest(shell);
}
export function LockdownGuard({ target }: { target: LockTarget }) {
  const gt = useGT();
  const current = useThreadRouteTarget();
  const visiting = useQuietThreadShell(
    current?.kind === "server" &&
      (current.threadRef.threadId !== target.threadId ||
        current.threadRef.environmentId !== target.environmentId)
      ? current.threadRef
      : null,
  );
  const detour = !!visiting && !!resolveUrgentThreadRequest(visiting);
  const navigate = useNavigate();
  useBlocker({
    enableBeforeUnload: false,
    shouldBlockFn: ({ next }) =>
      !allowed(
        target,
        resolveThreadRouteTarget(
          "threadId" in next.params || "draftId" in next.params ? next.params : {},
        ),
      ) && blockDuringLockdown(),
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reconcile restored routes and windows that were open when Lockdown began
  useEffect(() => {
    if (!detour && !allowed(target, current))
      void navigate({ ...destination(target), replace: true });
  }, [target, current, navigate, detour]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- dismiss navigation surfaces and report blocked shortcuts while locked
  useEffect(() => {
    useAgentMap.setState({ open: false });
    dispatchCommandPalette({ _tag: "SetOpen", open: false });
    const notify = () =>
      toastManager.add({ id: "focus-lockdown", title: gt`Unavailable during Lockdown` });
    window.addEventListener("t3:lockdown-blocked", notify);
    return () => window.removeEventListener("t3:lockdown-blocked", notify);
  }, [gt]);
  return null;
}
export function LockdownHeader({ target }: { target: LockTarget }) {
  const gt = useGT();
  const navigate = useNavigate();
  const timed = useFocusSession() > 0;
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
      <Button size="xs" variant="ghost" onClick={() => void navigate(destination(target))}>
        <ShieldIcon />
        {gt`Locked thread`}
      </Button>
      {!timed && (
        <Button size="xs" variant="ghost-muted" onClick={toggleFocus}>{gt`Exit Lockdown`}</Button>
      )}
    </div>
  );
}
