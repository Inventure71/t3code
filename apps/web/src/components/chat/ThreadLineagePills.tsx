import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { fileDisplayName, normalizeProjectPathForComparison } from "@t3tools/shared/path";
import type { OrchestrationV2ThreadShell, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  ClockIcon,
  FolderGit2Icon,
  FolderIcon,
  PauseIcon,
  ShieldQuestionIcon,
  SquareIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";
import { useEnvironment, useEnvironmentMachines } from "~/state/environments";
import { useProject } from "~/state/entities";
import {
  SidebarThreadPill,
  THREAD_PILL_OUTLINE,
  THREAD_PILL_PADDING,
  ThreadPillConnector,
} from "../sidebar/SidebarThreadPill";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { ThreadRelationshipIcon, threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import {
  isLineageRunning,
  type LineageHumanRequest,
  type LineagePillMode,
  type LineagePillNode,
} from "./threadLineagePills.logic";

export function LineagePillButton({
  status,
  request,
  contextOnly,
  ...props
}: ComponentProps<"button"> & {
  status: string | null;
  request: LineageHumanRequest | null;
  contextOnly?: boolean | undefined;
}) {
  const active = request !== null || isLineageRunning(status);
  return (
    <button
      {...props}
      type="button"
      data-lineage-agent-row=""
      className={cn(
        "relative min-h-0 min-w-0 w-full cursor-pointer rounded-md text-start text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        !contextOnly && THREAD_PILL_OUTLINE,
        !contextOnly &&
          (active
            ? "before:border before:border-info/75"
            : "before:border before:border-muted-foreground/45"),
        props.className,
      )}
      style={{ padding: THREAD_PILL_PADDING }}
    />
  );
}

export function LineagePillContent({
  environmentId,
  fallbackLabel,
  thread,
  parentThread,
  title,
  provider,
  status,
  request,
  contextOnly = false,
  elapsed,
}: {
  environmentId: EnvironmentId | null;
  fallbackLabel?: string | undefined;
  thread?: OrchestrationV2ThreadShell | null | undefined;
  parentThread?:
    | Pick<OrchestrationV2ThreadShell, "projectId" | "worktreePath" | "branch">
    | undefined;
  title: string;
  provider?: ReactNode;
  status: string | null;
  request: LineageHumanRequest | null;
  contextOnly?: boolean | undefined;
  elapsed?: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const environment = useEnvironment(environmentId);
  const machines = useEnvironmentMachines();
  const sameWorktree =
    thread?.worktreePath &&
    parentThread?.worktreePath &&
    normalizeProjectPathForComparison(thread.worktreePath) ===
      normalizeProjectPathForComparison(parentThread.worktreePath);
  const sameProjectCheckout =
    thread &&
    parentThread &&
    !thread.worktreePath &&
    !parentThread.worktreePath &&
    thread.projectId === parentThread.projectId &&
    thread.branch === parentThread.branch;
  const checkout = thread
    ? thread.worktreePath
      ? {
          kind: "worktree" as const,
          label: gt({ context: "field label" })`Worktree`,
          name: sameWorktree ? null : fileDisplayName(thread.worktreePath),
        }
      : {
          kind: "checkout" as const,
          label: gt`Project checkout`,
          name: sameProjectCheckout ? null : thread.branch,
        }
    : null;
  if (contextOnly) {
    return <span className="block truncate text-xs text-muted-foreground">{title}</span>;
  }
  const running = status === "running" || status === "in_progress";
  const label =
    request === "approval"
      ? gt`Needs approval`
      : request === "input"
        ? gt`Needs input`
        : threadRelationshipStatusLabel(status, m);
  let Icon = ClockIcon;
  if (request === "approval") Icon = ShieldQuestionIcon;
  else if (request === "input") Icon = TriangleAlertIcon;
  else if (running) Icon = CircleDashedIcon;
  else if (status === "waiting" || status === "blocked") Icon = PauseIcon;
  else if (status === "completed") Icon = CheckIcon;
  else if (status === "failed" || status === "error") Icon = CircleXIcon;
  else if (status === "cancelled" || status === "interrupted" || status === "rolled_back")
    Icon = SquareIcon;

  return (
    <SidebarThreadPill
      title={<span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>}
      trailing={null}
      environmentLabel={environment?.label ?? fallbackLabel ?? null}
      environmentMachine={
        (environmentId === null ? undefined : machines.get(environmentId)) ?? "server"
      }
      checkout={checkout}
      provider={provider}
      working={
        status !== null || request !== null ? (
          <span
            data-lineage-status=""
            className={cn(
              "inline-flex items-center gap-1",
              request
                ? "text-foreground"
                : running
                  ? "text-info-foreground"
                  : "text-muted-foreground",
            )}
          >
            <Icon aria-hidden className="shrink-0" />
            <span className={request ? undefined : "sr-only"}>{label}</span>
            {running && !request ? elapsed : null}
          </span>
        ) : null
      }
    />
  );
}

export function LineageRelatedContent({
  icon: Icon,
  label,
  title,
}: {
  icon: LucideIcon;
  label: string;
  title: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="max-w-2/5 shrink-0 truncate text-2xs text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-xs font-medium">{title}</span>
    </span>
  );
}

export function LineageWorkspaceDetails({
  environmentId,
  fallbackLabel,
  thread,
  projectId,
  projectRoot,
}: {
  environmentId: EnvironmentId | null;
  fallbackLabel?: string | undefined;
  thread?: Pick<OrchestrationV2ThreadShell, "branch" | "worktreePath"> | undefined;
  projectId?: ProjectId | undefined;
  projectRoot?: string | undefined;
}) {
  const gt = useGT();
  const environment = useEnvironment(environmentId);
  const machines = useEnvironmentMachines();
  const device = environment?.label ?? fallbackLabel;
  const project = useProject(
    projectRoot === undefined && projectId !== undefined && environmentId !== null
      ? scopeProjectRef(environmentId, projectId)
      : null,
  );
  const path = thread?.worktreePath ?? projectRoot ?? project?.workspaceRoot;
  const branch = thread?.branch;
  const worktree = thread?.worktreePath != null;
  const Icon = worktree ? FolderGit2Icon : FolderIcon;
  const checkout = worktree
    ? branch
      ? gt`Worktree · ${{ name: branch }}`
      : gt({ context: "field label" })`Worktree`
    : branch
      ? gt`Project checkout · ${{ branch }}`
      : gt`Project checkout`;

  return (
    <>
      {thread ? (
        <div className="min-w-0">
          <div className="flex min-w-0 items-center gap-2">
            <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
            <span className="break-all">{checkout}</span>
          </div>
          {path ? (
            <div className="mt-0.5 ps-5 text-muted-foreground [overflow-wrap:anywhere]">{path}</div>
          ) : null}
        </div>
      ) : null}
      {device ? (
        <div className="flex min-w-0 items-center gap-2">
          <EnvironmentMachineIcon
            aria-hidden
            kind={(environmentId === null ? undefined : machines.get(environmentId)) ?? "server"}
            className="size-3 shrink-0 text-muted-foreground"
          />
          <span className="truncate">{device}</span>
        </div>
      ) : null}
    </>
  );
}

export function LineagePillProvider(
  props: Omit<ComponentProps<typeof ThreadRelationshipIcon>, "status" | "showStatusDot">,
) {
  return <ThreadRelationshipIcon {...props} status={null} showStatusDot={false} />;
}

const LINEAGE_VIEWS = ["active", "all"] as const;
export type LineageView = LineagePillMode | "legacy";

export function LineageViewControl({
  view,
  onChange,
}: {
  view: LineageView;
  onChange: (view: LineageView) => void;
}) {
  const gt = useGT();
  return (
    <ToggleGroup
      variant="default"
      size="segmented-tight"
      aria-label={gt`Lineage view`}
      value={view === "legacy" ? [] : [view]}
      onValueChange={(values) => {
        const next = LINEAGE_VIEWS.find((candidate) => candidate === values[0]);
        if (next !== undefined) onChange(next);
      }}
    >
      <ToggleGroupItem value="active" variant="underline">
        <T>Active</T>
      </ToggleGroupItem>
      <ToggleGroupItem value="all" variant="underline">
        <T>All</T>
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export function LineageStatusCounts({
  running,
  attention,
  done,
}: {
  running: number;
  attention: number;
  done: number;
}) {
  const gt = useGT();
  return (
    <span className="flex shrink-0 items-center gap-1 text-2xs tabular-nums">
      {running > 0 ? (
        <span className="flex items-center gap-0.5 text-info-foreground">
          <BotIcon aria-hidden className="size-3" />
          <span aria-hidden>{running}</span>
          <span className="sr-only">{gt`${{ running }} running`}</span>
        </span>
      ) : null}
      {attention > 0 ? (
        <span className="flex items-center gap-0.5 text-warning-foreground">
          <TriangleAlertIcon aria-hidden className="size-3" />
          <span aria-hidden>{attention}</span>
          <span className="sr-only">{gt`${{ attention }} need attention`}</span>
        </span>
      ) : null}
      {done > 0 ? (
        <span className="flex items-center gap-0.5 text-success">
          <CheckIcon aria-hidden className="size-3" />
          <span aria-hidden>{done}</span>
          <span className="sr-only">{gt`${{ done }} done`}</span>
        </span>
      ) : null}
    </span>
  );
}

export function LineagePillBranches<T>({
  nodes,
  render,
  depth = 0,
}: {
  nodes: ReadonlyArray<LineagePillNode<T>>;
  render: (node: LineagePillNode<T>) => ReactNode;
  depth?: number;
}) {
  return nodes.map((node, index) => (
    <li key={node.id} className={cn("relative pb-1", depth < 4 && "ps-2")}>
      {depth < 4 ? (
        <ThreadPillConnector
          last={index === nodes.length - 1}
          className={cn("start-0 text-foreground opacity-25", depth > 0 && index === 0 && "-top-1")}
        />
      ) : null}
      {render(node)}
      {node.children.length > 0 ? (
        <ul className="m-0 list-none p-0 pt-1">
          <LineagePillBranches nodes={node.children} render={render} depth={depth + 1} />
        </ul>
      ) : null}
    </li>
  ));
}
