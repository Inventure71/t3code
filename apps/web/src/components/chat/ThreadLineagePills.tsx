import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveProviderInstanceDisplayName } from "@t3tools/client-runtime/state/provider-instance-display";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";
import { fileDisplayName } from "@t3tools/shared/path";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import { textDirection } from "~/textDirection";
import { T, useGT, useMessages } from "gt-react";
import {
  ActivityIcon,
  CheckIcon,
  CircleXIcon,
  ClockIcon,
  FolderGit2Icon,
  FolderIcon,
  MessageCircleQuestionMarkIcon,
  PauseIcon,
  ShieldQuestionIcon,
  SquareIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";
import { useEnvironmentLabel, useEnvironmentMachines } from "~/state/environments";
import { useProject } from "~/state/entities";
import { formatProviderDriverKindLabel } from "~/providerModels";
import {
  THREAD_PILL_OUTLINE,
  THREAD_PILL_PADDING,
  ThreadPillConnector,
} from "../sidebar/SidebarThreadPill";
import { AgentProgress } from "../AgentProgress";
import { DeviceBadge } from "../DeviceBadge";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { AgentElapsed } from "./AgentElapsed";
import { ThreadRelationshipIcon, threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import {
  lineageAgentState,
  type LineageHumanRequest,
  type LineagePillMode,
  type LineagePillNode,
} from "./threadLineagePills.logic";

export const LINEAGE_STOP_CLASS =
  "pointer-events-none absolute opacity-0 group-hover/agent:pointer-events-auto group-hover/agent:opacity-100 group-has-[:focus-visible]/agent:pointer-events-auto group-has-[:focus-visible]/agent:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100";

// Center the 24px Stop target over the 16px provider without moving the title.
export const LINEAGE_PILL_STOP_POSITION =
  "end-[calc(var(--sidebar-row-content-inset)-var(--spacing))] top-1 flex";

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
  const state = lineageAgentState(status, request);
  return (
    <button
      {...props}
      type="button"
      data-lineage-agent-row=""
      className={cn(
        "relative min-h-0 min-w-0 w-full cursor-pointer rounded-md text-start text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        !contextOnly && THREAD_PILL_OUTLINE,
        !contextOnly &&
          (state === "failed"
            ? "before:border before:border-destructive/65"
            : state === "running" || state === "queued"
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
  timingEnvironmentId = environmentId,
  fallbackLabel,
  thread,
  projectRoot,
  threadRef,
  title,
  provider,
  status,
  request,
  contextOnly = false,
  timing,
  reserveAction = false,
}: {
  environmentId: EnvironmentId;
  timingEnvironmentId?: EnvironmentId;
  fallbackLabel?: string | undefined;
  thread?: OrchestrationV2ThreadShell | null | undefined;
  projectRoot?: string | undefined;
  threadRef: ScopedThreadRef | null;
  title: string;
  provider?: ReactNode;
  status: string | null;
  request: LineageHumanRequest | null;
  contextOnly?: boolean | undefined;
  timing?: ComponentProps<typeof AgentElapsed>["agent"] | undefined;
  reserveAction?: boolean;
}) {
  if (contextOnly) {
    return (
      <span
        dir={textDirection(title)}
        className={cn("block truncate text-xs text-muted-foreground", reserveAction && "pe-6")}
      >
        {title}
      </span>
    );
  }
  return (
    <span data-lineage-pill="" className="grid min-w-0 gap-0.5">
      <span className="flex h-6 min-w-0 items-center gap-1.5">
        <span className="min-w-0 flex-1 truncate text-sm font-medium" dir={textDirection(title)}>
          {title}
        </span>
        {reserveAction ? (
          <span className="inline-flex size-4 shrink-0 group-hover/agent:opacity-0 group-has-[:focus-visible]/agent:opacity-0 pointer-coarse:opacity-0 [@media(hover:none)]:opacity-0">
            {provider}
          </span>
        ) : (
          provider
        )}
      </span>
      <span className="flex min-h-4 min-w-0 items-center gap-1.5 text-2xs text-muted-foreground">
        <DeviceBadge
          environmentId={environmentId}
          fallbackLabel={fallbackLabel}
          className="max-w-2/5"
          showTooltip={false}
        />
        <LineageCheckoutBadge worktreePath={thread?.worktreePath} projectRoot={projectRoot} />
        <span className="ms-auto flex min-w-0 shrink-0 items-center">
          <AgentRowStatus
            environmentId={timingEnvironmentId}
            status={status}
            request={request}
            timing={timing}
            threadRef={threadRef}
            compact
          />
        </span>
      </span>
    </span>
  );
}

export function LineageCheckoutBadge({
  worktreePath,
  projectRoot,
}: {
  worktreePath?: string | null | undefined;
  projectRoot?: string | null | undefined;
}) {
  const path = worktreePath ?? projectRoot;
  if (!path) return null;
  const Icon = worktreePath ? FolderGit2Icon : FolderIcon;
  return (
    <span data-agent-checkout="" className="inline-flex min-w-0 items-center gap-1">
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{fileDisplayName(path) || path}</span>
    </span>
  );
}

export function AgentRowStatus({
  environmentId,
  status,
  request,
  timing,
  threadRef,
  compact = false,
}: {
  environmentId: EnvironmentId;
  status: string | null;
  request: LineageHumanRequest | null;
  timing?: ComponentProps<typeof AgentElapsed>["agent"] | undefined;
  threadRef: ScopedThreadRef | null;
  compact?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const state = lineageAgentState(status, request);
  if (status === null && request === null) return null;
  const label =
    request === "approval"
      ? gt`Needs approval`
      : request === "input"
        ? gt`Needs input`
        : request === "parent"
          ? gt`Waiting for parent`
          : status === "blocked"
            ? gt({ context: "agent status" })`Blocked`
            : threadRelationshipStatusLabel(status, m);
  let Icon = ClockIcon;
  if (request === "approval") Icon = ShieldQuestionIcon;
  else if (request === "input") Icon = TriangleAlertIcon;
  else if (request === "parent") Icon = MessageCircleQuestionMarkIcon;
  else if (state === "waiting") Icon = PauseIcon;
  else if (state === "done") Icon = CheckIcon;
  else if (state === "failed") Icon = CircleXIcon;
  else if (status === "cancelled" || status === "interrupted" || status === "rolled_back")
    Icon = SquareIcon;

  return (
    <span
      data-agent-status=""
      className={cn(
        "inline-flex min-w-0 items-center gap-1 whitespace-nowrap tabular-nums",
        state === "running" && "text-info-foreground",
        (state === "waiting" || state === "attention") && "text-warning-foreground",
        state === "failed" && "text-destructive",
        state === "done" && "text-success",
      )}
    >
      {state === "running" ? (
        <AgentProgress threadRef={threadRef} showCount={!compact}>
          <ActivityIcon aria-hidden className="size-3.5 shrink-0" />
        </AgentProgress>
      ) : compact ? (
        <SharedTooltipTrigger label={label} render={<span className="shrink-0" />}>
          <Icon aria-hidden className="size-3.5" />
        </SharedTooltipTrigger>
      ) : (
        <Icon aria-hidden className="size-3.5 shrink-0" />
      )}
      <span className={compact && state !== "attention" ? "sr-only" : "truncate"}>{label}</span>
      {timing && deriveSubagentElapsedMs(timing, 0) !== null ? (
        <span className="shrink-0 text-muted-foreground">
          <AgentElapsed environmentId={environmentId} agent={timing} compact />
        </span>
      ) : null}
    </span>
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
      <span className="min-w-0 truncate text-xs font-medium" dir={textDirection(title)}>
        {title}
      </span>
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
  const environmentLabel = useEnvironmentLabel(environmentId);
  const machines = useEnvironmentMachines();
  const device = environmentLabel ?? fallbackLabel;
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
  const driver = props.driver ?? props.provider?.driver;
  if (driver === undefined || driver === "remote") return null;
  const name = props.provider
    ? resolveProviderInstanceDisplayName(props.provider)
    : (PROVIDER_DISPLAY_NAMES[driver] ?? formatProviderDriverKindLabel(driver));
  return (
    <SharedTooltipTrigger
      label={name}
      render={<span data-agent-provider="" className="inline-flex shrink-0 items-center" />}
    >
      <span aria-hidden className="inline-flex shrink-0">
        <ThreadRelationshipIcon {...props} driver={driver} status={null} showStatusDot={false} />
      </span>
      <span className="sr-only">{name}</span>
    </SharedTooltipTrigger>
  );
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
  waiting,
  attention,
  failed,
  done,
}: {
  running: number;
  waiting: number;
  attention: number;
  failed: number;
  done: number;
}) {
  const gt = useGT();
  return (
    <span className="flex shrink-0 items-center gap-1 text-2xs tabular-nums">
      {running > 0 ? (
        <SharedTooltipTrigger
          label={gt`${{ running }} running`}
          render={<span className="flex items-center gap-0.5 text-info-foreground" />}
        >
          <ActivityIcon aria-hidden className="size-3" />
          <span aria-hidden>{running}</span>
          <span className="sr-only">{gt`${{ running }} running`}</span>
        </SharedTooltipTrigger>
      ) : null}
      {waiting > 0 ? (
        <SharedTooltipTrigger
          label={gt`${{ waiting }} waiting`}
          render={<span className="flex items-center gap-0.5 text-warning-foreground" />}
        >
          <PauseIcon aria-hidden className="size-3" />
          <span aria-hidden>{waiting}</span>
          <span className="sr-only">{gt`${{ waiting }} waiting`}</span>
        </SharedTooltipTrigger>
      ) : null}
      {attention > 0 ? (
        <span className="flex items-center gap-0.5 text-warning-foreground">
          <TriangleAlertIcon aria-hidden className="size-3" />
          <span aria-hidden>{attention}</span>
          <span className="sr-only">{gt`${{ attention }} need attention`}</span>
        </span>
      ) : null}
      {failed > 0 ? (
        <SharedTooltipTrigger
          label={gt`${{ failed }} failed`}
          render={<span className="flex items-center gap-0.5 text-destructive" />}
        >
          <CircleXIcon aria-hidden className="size-3" />
          <span aria-hidden>{failed}</span>
          <span className="sr-only">{gt`${{ failed }} failed`}</span>
        </SharedTooltipTrigger>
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
