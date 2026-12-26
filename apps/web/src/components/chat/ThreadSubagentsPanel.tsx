import { useAtomValue } from "@effect/atom-react";
import { textDirection } from "~/textDirection";
import {
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  sideThreadComposer,
  sideThreadKindOf,
  type SideThreadOpenIntent,
} from "@t3tools/client-runtime/side-thread";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  formatSubagentDisplayTitle,
  resolveSubagentMetadata,
  subagentCardDetail,
  subagentDetailPreview,
  summarizeSubagentStatuses,
} from "@t3tools/client-runtime/state/subagent-display";
import {
  isTerminalSubagentStatus,
  promptTitle,
  workflowMemberModelSelection,
  type RuntimeSubagent,
} from "@t3tools/client-runtime/state/subagentRuntime";
import {
  deriveThreadSubagentsOverview,
  type ThreadSubagentOverviewRow,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest, threadFamilyRead } from "@t3tools/client-runtime/state/threads";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  OrchestrationV2Subagent,
  OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import type { ServerProvider } from "@t3tools/contracts/server";
import { deriveSubagentElapsedMs } from "@t3tools/shared/orchestrationTiming";
import { LegendList } from "@legendapp/list/react";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import {
  ArrowUpRightIcon,
  BotIcon,
  ChevronDownIcon,
  GitBranchIcon,
  GitForkIcon,
  ListIcon,
  ListTreeIcon,
  SquareIcon,
} from "lucide-react";
import { createContext, Fragment, use, useState, type ReactNode } from "react";

import { RelativeTime } from "~/components/RelativeTime";
import { isCustomDesktopFrontend } from "~/customDesktopFrontend";
import { useSideThreadTrigger } from "~/hooks/useSideThreadTrigger";
import { openSideThread } from "~/lib/sideChatPane";
import { cn } from "~/lib/utils";
import { requestWorkspaceFocus } from "~/lib/workspaceFocus";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import {
  readThreadShell,
  useDescendantSubagentShells,
  useHiddenThreadKeys,
  useProject,
  useProjects,
  useQuietThreadProjection,
  useQuietThreadShell,
  useReopenedRemoteTasks,
  useServerConfigs,
} from "~/state/entities";
import {
  useEnvironmentConnected,
  useEnvironmentProvidersIgnoringCheckedAt,
} from "~/state/environments";
import { useAgentChildren } from "~/state/customAgents";
import { useLinkedThreadOpener } from "~/state/linkedThreadView";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment, threadFamilies } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";

import { DeviceBadge } from "../DeviceBadge";
import { ThreadHoverCardPopup } from "../ThreadHoverCard";
import { useOpenThreadFamily } from "../ThreadRouteView";
import { Button } from "../ui/button";
import { MiddleTruncate } from "../ui/middle-truncate";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { toastManager } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "../ui/tooltip";
import { AgentElapsed, WorkflowMemberElapsed } from "./AgentElapsed";
import { SubagentTooltipContent } from "./SubagentTooltipContent";
import {
  AgentRowStatus,
  LineageCheckoutBadge,
  LineagePillProvider,
  LineageStatusCounts,
  LineageWorkspaceDetails,
} from "./ThreadLineagePills";
import { phaseElapsed } from "./ThreadLineageWorkflowRow";
import { ThreadRelationshipIcon, threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import { EnvironmentSubagentAvatar } from "./V2LifecycleRow";
import { childAgentRequest, childAgentStatus } from "./threadLineagePills.logic";
import {
  groupPanelSubagentsByStatus,
  resolvePanelSubagentStopTarget,
  SUBAGENT_PANEL_STATUS_ORDER,
  toSubagentElapsedInput,
  type PanelSubagentStopTarget,
} from "./threadSubagentsPanel.logic";

const ROW_CLASS =
  "group/subagent-row relative flex w-full items-center gap-2.5 rounded-md py-1.5 pr-1.5 text-left transition-colors hover:bg-accent/60";
const HOVER_HIDE_CLASS =
  "transition-opacity group-hover/subagent-row:opacity-0 group-has-[[data-subagent-action]:focus-visible]/subagent-row:opacity-0 pointer-coarse:opacity-0";
const TRIGGER_CLASS =
  "flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70";

interface PanelCtxValue {
  readonly threadRef: ScopedThreadRef;
  readonly currentThread: Pick<
    OrchestrationV2ThreadShell,
    "projectId" | "worktreePath" | "branch"
  > | null;
  readonly currentProject: ReturnType<typeof useProjects>[number] | undefined;
  readonly projectsById: ReadonlyMap<string, ReturnType<typeof useProjects>[number]>;
  readonly providers: ReadonlyArray<ServerProvider> | undefined;
  readonly providersByInstanceId: ReadonlyMap<string, ServerProvider>;
  readonly providersByEnvironment: ReadonlyMap<string, ReadonlyArray<ServerProvider>>;
  readonly childInputs: ReadonlyMap<string, OrchestrationV2ThreadShell>;
  readonly descendantShells: ReadonlyMap<ThreadId, OrchestrationV2ThreadShell>;
  readonly openSurfaceIds: ReadonlySet<string>;
  readonly workflowMemberDescendants: ReadonlyMap<
    ThreadId,
    ReadonlyArray<ThreadSubagentOverviewRow>
  >;
  readonly stoppingId: string | null;
  readonly expandedWorkflows: ReadonlyMap<string, boolean>;
  readonly openPhases: ReadonlyMap<string, ReadonlyMap<number, boolean>>;
  readonly setWorkflowExpanded: (rowKey: string, expanded: boolean) => void;
  readonly setPhaseOpen: (rowKey: string, phaseIndex: number, open: boolean) => void;
  readonly canOperate: boolean;
  readonly canOperateWorkflow: boolean;
  readonly openSideThread: (threadId: ThreadId, intent: SideThreadOpenIntent) => void;
  readonly openInMain: (threadId: ThreadId) => void;
  readonly stopTarget: (stopKey: string, target: PanelSubagentStopTarget) => void;
}

const PanelCtx = createContext<PanelCtxValue | null>(null);

function nonEmptyTitle(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

function formatCompactPreview(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/^Requested model [^;\n]+;\s*the provider reported running [^\n]+?\.(?=\s|$)\s*/i, "")
    // Brackets that are no link are matched and kept whole, up to the last `](` that the same
    // whitespace breaks: retrying from each `[` is quadratic.
    .replace(
      /\[([^\]]+)(?:$|\](?:(\([^)\s]*(?:\)|$))|\((?:[^)\s]*\]\()?)?)/g,
      (match, label: string, destination?: string) => (destination === undefined ? match : label),
    )
    .replace(/[*`#]+/g, "")
    .trim();
  return subagentCardDetail(cleaned.length > 0 ? cleaned : raw);
}

function recentAssistantMessage(
  thread: OrchestrationV2ThreadShell | null | undefined,
  startedAt: DateTime.Utc | null,
): string | null {
  const message = thread?.latestVisibleMessage;
  if (message?.role !== "assistant") return null;
  return startedAt === null ||
    DateTime.toEpochMillis(message.updatedAt) >= DateTime.toEpochMillis(startedAt)
    ? message.text
    : null;
}

function focusOpenedPanelThread(parentRef: ScopedThreadRef, childThreadId: ThreadId) {
  const kind = sideThreadKindOf(
    readThreadShell(scopeThreadRef(parentRef.environmentId, childThreadId))?.source ?? null,
  );
  requestWorkspaceFocus(
    kind !== null && sideThreadComposer(kind) === "composer"
      ? {
          area: "panel",
          selector: `[data-side-chat-pane="${CSS.escape(childThreadId)}"] [data-workspace-area="composer"] [contenteditable="true"]`,
        }
      : { area: "panel" },
  );
}

function RowActionButton(props: {
  readonly label: string;
  readonly tooltip?: ReactNode;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          data-subagent-action=""
          variant="ghost"
          size="icon-micro"
          aria-label={props.label}
          disabled={props.disabled}
          onClick={(event) => {
            event.stopPropagation();
            props.onClick();
          }}
          className="relative"
        >
          {props.children}
        </Button>
      }
      label={props.tooltip ?? props.label}
    />
  );
}

function SubagentRowTrailing(props: {
  readonly environmentId: EnvironmentId;
  readonly status: ThreadSubagentOverviewRow["status"];
  readonly active: boolean;
  readonly attention?: string | null;
  readonly timing: ReturnType<typeof toSubagentElapsedInput>;
}) {
  const m = useMessages();
  const failed = props.status === "failed";
  const hasElapsed = deriveSubagentElapsedMs(props.timing, 0) !== null;
  const showLabel =
    props.active || failed || props.status === "waiting" || Boolean(props.attention) || !hasElapsed;
  return (
    <span
      className={cn(
        "flex items-center gap-1",
        props.attention || props.active
          ? "text-info"
          : failed
            ? "text-destructive"
            : "text-muted-foreground",
      )}
    >
      {showLabel ? (
        <span className={props.attention ? "font-medium" : undefined}>
          {props.attention ?? threadRelationshipStatusLabel(props.status, m)}
        </span>
      ) : null}
      {hasElapsed ? (
        <>
          {props.active || failed || props.attention ? <span aria-hidden>·</span> : null}
          <span className="text-muted-foreground">
            <AgentElapsed environmentId={props.environmentId} agent={props.timing} compact />
          </span>
        </>
      ) : null}
    </span>
  );
}

function SubagentRowMetadata(props: {
  readonly environmentId: EnvironmentId;
  readonly fallbackLabel?: string | undefined;
  readonly thread?: OrchestrationV2ThreadShell | null | undefined;
  readonly projectRoot?: string | undefined;
  readonly model?: string | null | undefined;
}) {
  return (
    <>
      <DeviceBadge
        environmentId={props.environmentId}
        fallbackLabel={props.fallbackLabel}
        className="max-w-2/5"
        showTooltip={false}
      />
      {props.thread?.worktreePath || props.projectRoot ? (
        <span className="flex min-w-0 max-w-2/5">
          <LineageCheckoutBadge
            worktreePath={props.thread?.worktreePath}
            projectRoot={props.projectRoot}
          />
        </span>
      ) : null}
      {props.thread?.branch ? (
        <span className="inline-flex min-w-0 max-w-1/3 items-center gap-0.5">
          <GitBranchIcon aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{props.thread.branch}</span>
        </span>
      ) : null}
      {props.model ? <span className="truncate">{props.model}</span> : null}
    </>
  );
}

function SubagentActivity({
  preview,
  failed,
}: {
  readonly preview: string;
  readonly failed: boolean;
}) {
  return (
    <span
      className={cn(
        "mt-0.5 block truncate text-2xs",
        failed ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {preview}
    </span>
  );
}

function SubagentRowLayout(props: {
  readonly rowId?: string;
  readonly depth: number;
  readonly rail?: boolean;
  readonly avatar: ReactNode;
  readonly title: string;
  readonly titleBadge?: ReactNode;
  readonly trailing?: ReactNode;
  readonly meta?: ReactNode;
  readonly activity?: ReactNode;
  readonly updatedAt?: string | null;
  readonly tooltip?: ReactNode;
  readonly triggerProps?: Record<string, unknown> | null;
  readonly endAccessory?: ReactNode;
  readonly actions?: ReactNode;
}) {
  const clampedDepth = Math.min(props.depth, 3);
  const hasActions = Boolean(props.actions);
  const indent = isCustomDesktopFrontend ? 0.625 : 1.25;
  const triggerClass = cn(TRIGGER_CLASS, isCustomDesktopFrontend && "self-stretch");
  const body = (
    <>
      {isCustomDesktopFrontend ? null : props.avatar}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          {isCustomDesktopFrontend ? props.avatar : null}
          <span
            className="min-w-0 truncate text-sm font-medium text-foreground"
            dir={textDirection(props.title)}
          >
            {props.title}
          </span>
          {props.titleBadge}
          {props.trailing ? (
            <span
              className={cn(
                "flex items-center gap-1 text-2xs tabular-nums",
                isCustomDesktopFrontend ? "ms-auto min-w-0 max-w-3/5" : "ml-auto shrink-0",
                !isCustomDesktopFrontend && hasActions && HOVER_HIDE_CLASS,
              )}
            >
              {props.trailing}
            </span>
          ) : null}
        </span>
        {props.meta || (!isCustomDesktopFrontend && props.updatedAt) ? (
          <span
            className={cn(
              "flex min-w-0 items-center gap-x-1.5 overflow-hidden text-2xs text-muted-foreground",
              isCustomDesktopFrontend && "mt-0.5 flex-wrap gap-y-0.5 empty:hidden",
            )}
          >
            {props.meta}
            {!isCustomDesktopFrontend && props.updatedAt ? (
              <span
                className={cn(
                  "ml-auto shrink-0 whitespace-nowrap tabular-nums",
                  hasActions && HOVER_HIDE_CLASS,
                )}
              >
                <RelativeTime timestamp={props.updatedAt} />
              </span>
            ) : null}
          </span>
        ) : null}
        {props.activity}
      </span>
    </>
  );
  return (
    <div
      data-subagent-panel-row={props.rowId}
      className={cn(ROW_CLASS, isCustomDesktopFrontend && "gap-1")}
      style={{
        [isCustomDesktopFrontend ? "paddingInlineStart" : "paddingLeft"]:
          `${0.5 + clampedDepth * indent}rem`,
      }}
    >
      {props.rail ? (
        <span aria-hidden className="-ml-2 h-7 w-px shrink-0 bg-border/70" />
      ) : clampedDepth > 0 ? (
        <span
          aria-hidden
          className="pointer-events-none absolute top-0 h-1/2 w-2 rounded-bl-sm border-b border-l border-border/70"
          style={{
            [isCustomDesktopFrontend ? "insetInlineStart" : "left"]: `${clampedDepth * indent}rem`,
          }}
        />
      ) : null}
      {props.tooltip ? (
        <Tooltip>
          <TooltipTrigger
            delay={300}
            render={
              props.triggerProps ? (
                <button type="button" {...props.triggerProps} className={triggerClass} />
              ) : (
                <div className="flex min-w-0 flex-1 items-center gap-2.5 text-left" />
              )
            }
          >
            {body}
          </TooltipTrigger>
          {props.tooltip}
        </Tooltip>
      ) : props.triggerProps ? (
        <button type="button" {...props.triggerProps} className={triggerClass}>
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2.5 text-left">{body}</div>
      )}
      {props.endAccessory}
      {props.actions ? (
        <span
          className={cn(
            isCustomDesktopFrontend
              ? "flex shrink-0 items-center gap-0.5"
              : cn(
                  "absolute top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-r-md bg-background py-0.5 pr-0.5 pl-4",
                  props.endAccessory ? "right-9" : "right-1",
                  "[mask-image:linear-gradient(to_right,transparent,black_1rem)]",
                ),
            "pointer-events-none opacity-0 group-hover/subagent-row:pointer-events-auto group-hover/subagent-row:opacity-100",
            "has-[[data-subagent-action]:focus-visible]:pointer-events-auto has-[[data-subagent-action]:focus-visible]:opacity-100",
            "pointer-coarse:pointer-events-auto pointer-coarse:opacity-100",
          )}
        >
          {isCustomDesktopFrontend ? null : (
            <span aria-hidden className="absolute inset-0 bg-accent/60" />
          )}
          {props.actions}
        </span>
      ) : null}
    </div>
  );
}

function RemoteSubagentRow(props: {
  readonly row: ThreadSubagentOverviewRow;
  readonly depth: number;
  readonly subagent: OrchestrationV2Subagent & {
    readonly remoteChild: NonNullable<OrchestrationV2Subagent["remoteChild"]>;
  };
}) {
  const ctx = use(PanelCtx)!;
  const gt = useGT();
  const trigger = useSideThreadTrigger();
  const { row, subagent } = props;
  const { remoteChild } = subagent;
  const childRef = scopeThreadRef(remoteChild.environmentId, remoteChild.threadId);
  const childShell = useQuietThreadShell(childRef);
  const childThread = childShell?.source;
  const childProject = useProject(
    isCustomDesktopFrontend && childThread
      ? scopeProjectRef(remoteChild.environmentId, childThread.projectId)
      : null,
  );
  const connected = useEnvironmentConnected(remoteChild.environmentId);
  const titles = useEnvironmentQuery(
    connected && childShell === null
      ? orchestrationEnvironment.threadTitles({
          environmentId: childRef.environmentId,
          input: { threadIds: [childRef.threadId] },
        })
      : null,
  );
  const title = formatSubagentDisplayTitle(
    nonEmptyTitle(childShell?.title) ??
      nonEmptyTitle(titles.data?.[childRef.threadId]) ??
      nonEmptyTitle(subagent.title) ??
      gt`Subagent`,
  );
  const opener = useLinkedThreadOpener(ctx.threadRef, remoteChild, title);
  const providerId = isCustomDesktopFrontend
    ? (childThread?.modelSelection.instanceId ?? subagent.providerInstanceId)
    : subagent.providerInstanceId;
  const provider = ctx.providersByEnvironment
    .get(remoteChild.environmentId)
    ?.find((entry) => entry.instanceId === providerId);
  const preview = formatCompactPreview(
    subagentDetailPreview(subagent) ??
      (isCustomDesktopFrontend ? recentAssistantMessage(childThread, row.startedAt) : null),
  );
  const model = isCustomDesktopFrontend
    ? (subagent.executedModel ??
      childThread?.modelSelection.model ??
      subagent.model ??
      subagent.modelSelection?.model ??
      null)
    : null;
  const timing = toSubagentElapsedInput(row);
  const request = childAgentRequest(childThread ?? ctx.childInputs.get(scopedThreadKey(childRef)));

  return (
    <div role="listitem">
      <SubagentRowLayout
        rowId={row.key}
        depth={props.depth}
        avatar={
          isCustomDesktopFrontend ? (
            <LineagePillProvider driver={provider?.driver ?? subagent.driver} provider={provider} />
          ) : (
            <EnvironmentSubagentAvatar
              environmentId={ctx.threadRef.environmentId}
              providerInstanceId={subagent.providerInstanceId}
              driver={provider?.driver}
              remote={remoteChild}
              status={row.status}
            />
          )
        }
        title={title}
        titleBadge={
          isCustomDesktopFrontend ? null : (
            <span className="shrink-0 text-2xs text-muted-foreground">
              <T>
                on <Var>{remoteChild.label}</Var>
              </T>
            </span>
          )
        }
        trailing={
          isCustomDesktopFrontend ? (
            <AgentRowStatus
              environmentId={ctx.threadRef.environmentId}
              status={childAgentStatus(row.status, childThread)}
              request={request}
              timing={timing}
              threadRef={childRef}
            />
          ) : (
            <SubagentRowTrailing
              environmentId={ctx.threadRef.environmentId}
              status={row.status}
              active={row.active}
              timing={timing}
            />
          )
        }
        meta={
          isCustomDesktopFrontend ? (
            <SubagentRowMetadata
              environmentId={remoteChild.environmentId}
              fallbackLabel={remoteChild.label}
              thread={childThread}
              projectRoot={childProject?.workspaceRoot}
              model={model ? resolveSubagentMetadata({ model, provider }).modelLabel : null}
            />
          ) : preview ? (
            <span
              dir="auto"
              className={cn(
                "min-w-0 flex-1 truncate",
                row.status === "failed" ? "text-destructive/90" : "text-muted-foreground/85",
              )}
            >
              {preview}
            </span>
          ) : null
        }
        activity={
          isCustomDesktopFrontend && preview ? (
            <SubagentActivity preview={preview} failed={row.status === "failed"} />
          ) : null
        }
        updatedAt={!row.active && row.updatedAt ? DateTime.formatIso(row.updatedAt) : null}
        triggerProps={opener ? trigger(opener.open, { panel: opener.mode === "linked" }) : null}
        tooltip={
          <TooltipPopup side="left">
            <span className="block font-medium">{title}</span>
            <span className="block text-muted-foreground">
              {opener?.mode === "linked"
                ? gt`Read the thread on ${{ label: remoteChild.label }}`
                : gt`Open on ${{ label: remoteChild.label }}`}
            </span>
            {isCustomDesktopFrontend ? (
              <>
                <LineageWorkspaceDetails
                  environmentId={remoteChild.environmentId}
                  fallbackLabel={remoteChild.label}
                  thread={childThread}
                  projectRoot={childProject?.workspaceRoot}
                />
                {preview ? <p className="line-clamp-3">{preview}</p> : null}
              </>
            ) : null}
          </TooltipPopup>
        }
      />
    </div>
  );
}

function SubagentRowItem(props: {
  readonly row: ThreadSubagentOverviewRow;
  readonly depthOverride?: number;
}) {
  const ctx = use(PanelCtx)!;
  const gt = useGT();
  const m = useMessages();
  const trigger = useSideThreadTrigger();
  const { row } = props;
  const { subagent, rawSubagent, childShell, childThreadId, workflowGroup, status, active } = row;
  const depth = props.depthOverride ?? row.depth;
  const workflowExpanded =
    ctx.expandedWorkflows.get(row.key) ?? (workflowGroup !== null && row.subtreeActive);
  const phaseOpen = ctx.openPhases.get(row.key);

  if (subagent?.remoteChild !== undefined) {
    return (
      <RemoteSubagentRow
        row={row}
        depth={depth}
        subagent={{ ...subagent, remoteChild: subagent.remoteChild }}
      />
    );
  }

  const title = formatSubagentDisplayTitle(
    nonEmptyTitle(workflowGroup?.workflow.workflowName) ??
      nonEmptyTitle(childShell?.title) ??
      nonEmptyTitle(subagent?.title) ??
      (subagent && subagent.prompt.trim().length > 0 ? promptTitle(subagent.prompt) : null) ??
      gt`Subagent`,
  );
  const metadataSelection =
    subagent?.modelSelection ?? (subagent?.model?.trim() ? undefined : childShell?.modelSelection);
  const providerInstanceId =
    metadataSelection?.instanceId ?? subagent?.providerInstanceId ?? childShell?.providerInstanceId;
  const provider =
    providerInstanceId !== undefined
      ? ctx.providersByInstanceId.get(providerInstanceId)
      : undefined;
  const driver = provider?.driver ?? subagent?.driver;
  const childProject =
    childShell?.projectId !== undefined ? ctx.projectsById.get(childShell.projectId) : undefined;
  const metadata = resolveSubagentMetadata(
    {
      model: subagent?.model ?? null,
      modelSelection: metadataSelection,
      provider,
      parentThread: ctx.currentThread,
      childThread: childShell,
      parentProject: ctx.currentProject,
      childProject,
    },
    m,
  );
  const reportedModel =
    subagent?.executedModel ??
    (subagent?.origin === "provider_native"
      ? (subagent.model ?? subagent.modelSelection?.model)
      : (childShell?.modelSelection.model ?? subagent?.model ?? subagent?.modelSelection?.model));
  const modelLabel = isCustomDesktopFrontend
    ? reportedModel
      ? resolveSubagentMetadata({ model: reportedModel, provider }, m).modelLabel
      : null
    : metadata.modelSlug !== null
      ? metadata.modelLabel
      : null;
  const branchLabel =
    childShell?.branch && childShell.branch !== ctx.currentThread?.branch
      ? childShell.branch
      : null;
  const failed = status === "failed";
  const attentionKind = childShell === null ? null : subagentRequest(childShell);
  const attention =
    attentionKind === "approval"
      ? gt`Needs approval`
      : attentionKind === "user_input"
        ? gt`Needs input`
        : null;
  const request = isCustomDesktopFrontend ? childAgentRequest(childShell) : null;
  const preview = formatCompactPreview(
    (subagent ? subagentDetailPreview(subagent) : null) ??
      (isCustomDesktopFrontend
        ? recentAssistantMessage(childShell, row.startedAt)
        : childShell?.latestVisibleMessage?.role === "assistant"
          ? childShell.latestVisibleMessage.text
          : null),
  );
  const timing = toSubagentElapsedInput(row);
  const hasElapsed = deriveSubagentElapsedMs(timing, 0) !== null;
  // A parked agent is idle but alive; only its label and hover read as waiting.
  const shownStatus = status === "idle" && rawSubagent?.parked === true ? "waiting" : status;
  const stopTarget = resolvePanelSubagentStopTarget({
    subagent: rawSubagent ?? subagent,
    childThreadId,
    childThread: childShell,
    active,
    canOperate: ctx.canOperate,
    canOperateWorkflow: ctx.canOperateWorkflow,
  });
  const stopKey =
    stopTarget?.kind === "workflow"
      ? stopTarget.input.subagentId
      : (childThreadId ?? subagent?.id ?? row.key);
  const openTrigger = (id: ThreadId | null) =>
    id !== null ? trigger((intent) => ctx.openSideThread(id, intent)) : null;
  const openDot = (id: ThreadId | null) =>
    id !== null && ctx.openSurfaceIds.has(`thread:${id}`) ? (
      <span className="size-1.5 shrink-0 rounded-full bg-primary/70" />
    ) : null;

  const renderWorkflowMembers = (members: ReadonlyArray<RuntimeSubagent>) => (
    <div role="list">
      {members.map((member) => {
        const memberThreadId = member.childThreadId as ThreadId | null;
        const memberFailed = member.status === "failed";
        const detail = isTerminalSubagentStatus(member.status)
          ? (member.error ?? member.result ?? member.progress)
          : member.progress;
        const memberShell =
          memberThreadId !== null ? ctx.descendantShells.get(memberThreadId) : undefined;
        const memberProject = memberShell ? ctx.projectsById.get(memberShell.projectId) : undefined;
        const memberProvider =
          ctx.providers?.find((entry) => entry.instanceId === memberShell?.providerInstanceId) ??
          provider;
        const activity = isCustomDesktopFrontend
          ? formatCompactPreview(detail ?? member.recentActivity.at(-1)?.summary)
          : subagentCardDetail(detail);
        const descendants =
          memberThreadId !== null ? (ctx.workflowMemberDescendants.get(memberThreadId) ?? []) : [];
        return (
          <Fragment key={member.id}>
            <div role="listitem">
              <SubagentRowLayout
                depth={depth + 1}
                rail
                avatar={
                  isCustomDesktopFrontend ? (
                    <LineagePillProvider
                      driver={memberProvider?.driver ?? driver}
                      provider={memberProvider}
                    />
                  ) : providerInstanceId ? (
                    <EnvironmentSubagentAvatar
                      environmentId={ctx.threadRef.environmentId}
                      providerInstanceId={providerInstanceId}
                      driver={driver}
                      status={member.status}
                    />
                  ) : null
                }
                title={member.title}
                titleBadge={openDot(memberThreadId)}
                trailing={
                  isCustomDesktopFrontend ? (
                    <AgentRowStatus
                      environmentId={ctx.threadRef.environmentId}
                      status={childAgentStatus(member.status, memberShell)}
                      request={childAgentRequest(memberShell)}
                      threadRef={
                        memberThreadId
                          ? scopeThreadRef(ctx.threadRef.environmentId, memberThreadId)
                          : null
                      }
                      timing={member}
                    />
                  ) : (
                    <span className={memberFailed ? "text-destructive" : "text-muted-foreground"}>
                      {member.cached ? (
                        <span className="sr-only">
                          {threadRelationshipStatusLabel(member.status, m)}
                        </span>
                      ) : null}
                      {member.cached || member.startedAt ? (
                        <WorkflowMemberElapsed
                          environmentId={ctx.threadRef.environmentId}
                          member={member}
                          compact
                        />
                      ) : (
                        threadRelationshipStatusLabel(member.status, m)
                      )}
                    </span>
                  )
                }
                meta={
                  isCustomDesktopFrontend ? (
                    <SubagentRowMetadata
                      environmentId={ctx.threadRef.environmentId}
                      thread={memberShell}
                      projectRoot={memberProject?.workspaceRoot}
                      model={
                        member.model
                          ? resolveSubagentMetadata(
                              { model: member.model, provider: memberProvider },
                              m,
                            ).modelLabel
                          : null
                      }
                    />
                  ) : activity ? (
                    <span
                      dir="auto"
                      className={cn(
                        "min-w-0 flex-1 truncate",
                        memberFailed ? "text-destructive/90" : "text-muted-foreground/85",
                      )}
                    >
                      {activity}
                    </span>
                  ) : null
                }
                activity={
                  isCustomDesktopFrontend && activity ? (
                    <SubagentActivity preview={activity} failed={memberFailed} />
                  ) : null
                }
                triggerProps={openTrigger(memberThreadId)}
                tooltip={
                  providerInstanceId ? (
                    <ThreadHoverCardPopup side="left">
                      <SubagentTooltipContent
                        title={member.title}
                        model={member.model}
                        providerInstanceId={providerInstanceId}
                        origin="provider_native"
                        modelSelection={workflowMemberModelSelection(member, providerInstanceId)}
                        provider={provider}
                        providers={ctx.providers}
                        driver={driver}
                        elapsed={
                          <WorkflowMemberElapsed
                            environmentId={ctx.threadRef.environmentId}
                            member={member}
                          />
                        }
                        status={member.status}
                        result={member.result ?? member.error}
                        progress={member.progress}
                      />
                    </ThreadHoverCardPopup>
                  ) : null
                }
              />
            </div>
            {descendants.map((descendant) => (
              <SubagentRowItem
                key={descendant.key}
                row={descendant}
                depthOverride={depth + 1 + descendant.depth}
              />
            ))}
          </Fragment>
        );
      })}
    </div>
  );

  const phases = workflowGroup?.phases.filter((phase) => phase.members.length > 0) ?? [];

  return (
    <div role="listitem">
      <SubagentRowLayout
        rowId={childThreadId ?? row.key}
        depth={depth}
        avatar={
          isCustomDesktopFrontend ? (
            <LineagePillProvider driver={driver} provider={provider} />
          ) : providerInstanceId ? (
            <EnvironmentSubagentAvatar
              environmentId={ctx.threadRef.environmentId}
              providerInstanceId={providerInstanceId}
              driver={driver}
              status={status}
            />
          ) : (
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border/70 bg-muted">
              <ThreadRelationshipIcon
                driver={driver}
                provider={provider}
                fallbackIcon={BotIcon}
                status={status}
              />
            </span>
          )
        }
        title={title}
        titleBadge={
          <>
            {openDot(childThreadId)}
            {!isCustomDesktopFrontend && row.childCount > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-2xs text-muted-foreground">
                <GitForkIcon aria-hidden className="size-3" />
                <span className="tabular-nums">{row.childCount}</span>
              </span>
            ) : null}
          </>
        }
        trailing={
          isCustomDesktopFrontend ? (
            <AgentRowStatus
              environmentId={ctx.threadRef.environmentId}
              status={childAgentStatus(status, childShell)}
              request={request}
              timing={timing}
              threadRef={
                childThreadId ? scopeThreadRef(ctx.threadRef.environmentId, childThreadId) : null
              }
            />
          ) : (
            <SubagentRowTrailing
              environmentId={ctx.threadRef.environmentId}
              status={shownStatus}
              active={active}
              attention={attention}
              timing={timing}
            />
          )
        }
        meta={
          isCustomDesktopFrontend ? (
            <SubagentRowMetadata
              environmentId={ctx.threadRef.environmentId}
              thread={childShell}
              projectRoot={childProject?.workspaceRoot}
              model={modelLabel}
            />
          ) : modelLabel || branchLabel || preview ? (
            <>
              {modelLabel ? <span className="shrink-0">{modelLabel}</span> : null}
              {branchLabel ? (
                <span className="inline-flex min-w-0 max-w-28 shrink-0 items-center gap-0.5 font-mono">
                  <GitBranchIcon aria-hidden className="size-2.5 shrink-0" />
                  <MiddleTruncate value={branchLabel} showTitle={false} />
                </span>
              ) : null}
              {preview ? (
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate",
                    failed ? "text-destructive/90" : "text-muted-foreground/85",
                  )}
                >
                  {modelLabel || branchLabel ? `· ${preview}` : preview}
                </span>
              ) : null}
            </>
          ) : null
        }
        activity={
          isCustomDesktopFrontend && preview ? (
            <SubagentActivity preview={preview} failed={failed} />
          ) : null
        }
        updatedAt={!active && row.updatedAt ? DateTime.formatIso(row.updatedAt) : null}
        triggerProps={openTrigger(childThreadId)}
        tooltip={
          subagent && providerInstanceId ? (
            <ThreadHoverCardPopup side="left">
              <SubagentTooltipContent
                title={title}
                model={isCustomDesktopFrontend ? (reportedModel ?? null) : (subagent.model ?? null)}
                providerInstanceId={providerInstanceId}
                origin={subagent.origin}
                modelSelection={metadataSelection}
                provider={provider}
                providers={ctx.providers}
                driver={driver}
                elapsed={
                  hasElapsed ? (
                    <AgentElapsed environmentId={ctx.threadRef.environmentId} agent={timing} />
                  ) : null
                }
                status={shownStatus}
                result={subagent.result}
                progress={subagent.progress}
                parentThread={ctx.currentThread ?? undefined}
                childThread={childShell ?? undefined}
                parentProject={ctx.currentProject}
                childProject={childProject}
                workspaceDetails={
                  isCustomDesktopFrontend ? (
                    <LineageWorkspaceDetails
                      environmentId={ctx.threadRef.environmentId}
                      thread={childShell ?? undefined}
                      projectRoot={childProject?.workspaceRoot}
                    />
                  ) : undefined
                }
              />
            </ThreadHoverCardPopup>
          ) : (
            <TooltipPopup side="left">
              <span className="block font-medium">{title}</span>
              <span className="block text-muted-foreground">
                {attention ?? threadRelationshipStatusLabel(shownStatus, m)}
              </span>
            </TooltipPopup>
          )
        }
        endAccessory={
          workflowGroup !== null ? (
            <Button
              variant="ghost"
              size="icon-micro"
              aria-expanded={workflowExpanded}
              aria-label={
                workflowExpanded ? gt`Collapse ${{ label: title }}` : gt`Expand ${{ label: title }}`
              }
              onClick={(event) => {
                event.stopPropagation();
                ctx.setWorkflowExpanded(row.key, !workflowExpanded);
              }}
            >
              <ChevronDownIcon
                aria-hidden
                className={cn("size-3.5 transition-transform", workflowExpanded && "rotate-180")}
              />
            </Button>
          ) : null
        }
        actions={
          stopTarget !== null || childThreadId !== null ? (
            <>
              {stopTarget !== null ? (
                <RowActionButton
                  label={
                    stopTarget.kind === "workflow"
                      ? gt`Stop entire workflow`
                      : gt`Stop subagent ${{ threadTitle: title }}`
                  }
                  tooltip={
                    stopTarget.kind === "workflow" ? (
                      <T>Stop entire workflow</T>
                    ) : (
                      <T>Stop subagent</T>
                    )
                  }
                  disabled={ctx.stoppingId !== null}
                  onClick={() => ctx.stopTarget(stopKey, stopTarget)}
                >
                  {ctx.stoppingId === stopKey ? (
                    <Spinner size="xs" />
                  ) : (
                    <SquareIcon aria-hidden className="size-3 fill-current text-destructive" />
                  )}
                </RowActionButton>
              ) : null}
              {childThreadId !== null ? (
                <RowActionButton
                  label={gt`Open in main view`}
                  onClick={() => ctx.openInMain(childThreadId)}
                >
                  <ArrowUpRightIcon aria-hidden className="size-3.5" />
                </RowActionButton>
              ) : null}
            </>
          ) : null
        }
      />

      {workflowGroup !== null && workflowExpanded && providerInstanceId ? (
        <div className="flex flex-col">
          {phases.map((phase) => {
            const isOpen =
              phaseOpen?.get(phase.index) ?? (isCustomDesktopFrontend || phase.state === "running");
            return (
              <div key={phase.index} className="flex flex-col">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => ctx.setPhaseOpen(row.key, phase.index, !isOpen)}
                  style={{
                    paddingLeft: `${0.5 + Math.min(depth + 1, 3) * (isCustomDesktopFrontend ? 0.625 : 1.25)}rem`,
                  }}
                  className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-md pr-2 text-left text-2xs font-medium text-muted-foreground hover:bg-accent/50 hover:text-foreground"
                >
                  <span aria-hidden className="-ml-2 h-5 w-px shrink-0 bg-border/70" />
                  <ChevronDownIcon
                    aria-hidden
                    className={cn("size-3 shrink-0 transition-transform", !isOpen && "-rotate-90")}
                  />
                  <span dir="auto" className="min-w-0 flex-1 truncate">
                    {phase.title}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {phase.settledCount}/{phase.members.length}
                  </span>
                  <span className="shrink-0 tabular-nums empty:hidden">
                    <AgentElapsed
                      environmentId={ctx.threadRef.environmentId}
                      agent={phaseElapsed(phase)}
                      compact
                    />
                  </span>
                </button>
                {isOpen ? renderWorkflowMembers(phase.members) : null}
              </div>
            );
          })}
          {workflowGroup.unphasedMembers.length > 0
            ? renderWorkflowMembers(workflowGroup.unphasedMembers)
            : null}
        </div>
      ) : null}
    </div>
  );
}

export function ThreadSubagentsPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const configs = useServerConfigs();
  if (configs.get(threadRef.environmentId) === undefined) return null;
  return (
    <EnabledThreadSubagentsPanel
      key={`${threadRef.environmentId}:${threadRef.threadId}`}
      threadRef={threadRef}
    />
  );
}

function EnabledThreadSubagentsPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { environmentId, threadId } = threadRef;

  useOpenThreadFamily(threadRef, true);
  const familyReadState = threadFamilyRead(
    useAtomValue(threadFamilies.familyAtom(environmentId, threadId)),
  );
  const projection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const currentShell = useQuietThreadShell(threadRef);
  const descendantShells = useDescendantSubagentShells(threadRef);
  const pendingChildInputs = useAgentChildren(isCustomDesktopFrontend ? threadRef : null);
  const providersByEnvironment = useEnvironmentProvidersIgnoringCheckedAt();
  const hiddenKeys = useHiddenThreadKeys();
  const allProjects = useProjects();
  const reopenedRemoteTasks = useReopenedRemoteTasks(threadRef);
  const openSurfaces = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces,
  );
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn);
  const stopWorkflowCommand = useAtomCommand(orchestrationEnvironment.stopWorkflow);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const canOperateWorkflow = useAtomValue(
    orchestrationEnvironment.stopWorkflow.permissionAtom(environmentId),
  );
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  // Rows unmount as they scroll out of view, so what the user opened and closed is kept here.
  const [expandedWorkflows, setExpandedWorkflows] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  );
  const [openPhases, setOpenPhases] = useState<ReadonlyMap<string, ReadonlyMap<number, boolean>>>(
    () => new Map(),
  );
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null);
  const [panelView, setPanelView] = useState<"tree" | "status">("tree");

  const currentThread = projection?.thread ?? currentShell?.source ?? null;
  const childInputs = new Map(
    pendingChildInputs.map(
      (child) =>
        [
          scopedThreadKey({ environmentId: child.environmentId, threadId: child.id }),
          child.source,
        ] as const,
    ),
  );
  const overview = deriveThreadSubagentsOverview({
    currentThreadId: threadId,
    projection,
    shells: descendantShells,
    reopenedRemoteTaskIds: reopenedRemoteTasks,
    isThreadHidden: (targetId) => hiddenKeys.has(threadKey({ environmentId, threadId: targetId })),
    childShellsComplete: familyReadState === "settled",
    resolve: m,
  });

  // A workflow starts expanded when it is active as its row first appears, and stays as it is
  // from then on, whether or not its row has been scrolled into view yet.
  const newWorkflowRows = overview.rows.filter(
    (row) => row.workflowGroup !== null && !expandedWorkflows.has(row.key),
  );
  if (newWorkflowRows.length > 0) {
    const next = new Map(expandedWorkflows);
    for (const row of newWorkflowRows) next.set(row.key, row.subtreeActive);
    setExpandedWorkflows(next);
  }

  const projectsById = new Map<string, ReturnType<typeof useProjects>[number]>();
  for (const project of allProjects) {
    if (project.environmentId === environmentId) projectsById.set(project.id, project);
  }
  const providers = providersByEnvironment.get(environmentId);
  const providersByInstanceId = new Map<string, ServerProvider>();
  for (const provider of providers ?? []) {
    providersByInstanceId.set(provider.instanceId, provider);
  }
  const groupedRows = isCustomDesktopFrontend
    ? groupPanelSubagentsByStatus(overview.rows, childInputs)
    : null;
  const workflowDescendantGroups = isCustomDesktopFrontend
    ? groupPanelSubagentsByStatus(
        [...overview.workflowMemberDescendants.values()].flat(),
        childInputs,
      )
    : null;
  // Keep the headings in the same virtual list as the agents so switching to
  // Status doesn't mount every past agent in long threads.
  type PanelStatus = (typeof SUBAGENT_PANEL_STATUS_ORDER)[number];
  const statusRows =
    groupedRows && panelView === "status"
      ? SUBAGENT_PANEL_STATUS_ORDER.flatMap<PanelStatus | ThreadSubagentOverviewRow>((state) => {
          const rows = groupedRows.get(state);
          return rows ? [state, ...rows] : [];
        })
      : null;
  const countState = (state: PanelStatus) =>
    (groupedRows?.get(state)?.length ?? 0) + (workflowDescendantGroups?.get(state)?.length ?? 0);
  const statusLabels = {
    running: threadRelationshipStatusLabel("running", m),
    waiting: threadRelationshipStatusLabel("waiting", m),
    blocked: gt({ context: "agent status" })`Blocked`,
    attention: gt`Needs attention`,
    queued: threadRelationshipStatusLabel("pending", m),
    failed: threadRelationshipStatusLabel("failed", m),
    done: threadRelationshipStatusLabel("completed", m),
    other: gt({ context: "other agent statuses" })`Other`,
  };
  const openInMain = (targetThreadId: ThreadId) => {
    if (targetThreadId === threadId) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, targetThreadId)),
    });
  };
  const stopTarget = async (stopKey: string, target: PanelSubagentStopTarget) => {
    if (stoppingId !== null) return;
    setStoppingId(stopKey);
    const result =
      target.kind === "workflow"
        ? await stopWorkflowCommand({ environmentId, input: target.input })
        : await interruptTurn({ environmentId, input: target.input });
    setStoppingId(null);
    if (result._tag === "Failure") {
      toastManager.add({
        type: "error",
        title:
          target.kind === "workflow" ? gt`Could not stop workflow` : gt`Could not stop subagent`,
      });
    }
  };

  if (overview.rows.length === 0) {
    const loadingEmpty =
      familyReadState === "pending" ||
      (familyReadState !== "failed" &&
        ((currentShell?.runningSubagentCount ?? 0) > 0 ||
          (currentShell?.pendingBackgroundTasks.some((task) => task.kind === "subagent") ??
            false)));
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        {loadingEmpty ? (
          <>
            <Spinner size="sm" />
            <p className="text-xs text-muted-foreground">
              <T>Loading…</T>
            </p>
          </>
        ) : (
          <>
            <BotIcon aria-hidden className="size-6 text-muted-foreground/60" />
            <p className="text-sm font-medium">
              {familyReadState === "failed" ? (
                <T>Could not load subagents</T>
              ) : (
                <T>No subagents yet</T>
              )}
            </p>
            {familyReadState === "failed" ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => threadFamilies.refresh(appAtomRegistry, environmentId, threadId)}
              >
                <T>Retry</T>
              </Button>
            ) : null}
          </>
        )}
      </div>
    );
  }

  return (
    <TooltipProvider>
      <PanelCtx
        value={{
          threadRef,
          currentThread,
          currentProject:
            currentThread?.projectId !== undefined
              ? projectsById.get(currentThread.projectId)
              : undefined,
          projectsById,
          providers,
          providersByInstanceId,
          providersByEnvironment,
          childInputs,
          descendantShells: new Map(
            isCustomDesktopFrontend ? descendantShells.map((shell) => [shell.id, shell]) : [],
          ),
          openSurfaceIds: new Set(openSurfaces.map((surface) => surface.id)),
          workflowMemberDescendants: overview.workflowMemberDescendants,
          stoppingId,
          expandedWorkflows,
          openPhases,
          setWorkflowExpanded: (rowKey, expanded) =>
            setExpandedWorkflows((current) => new Map(current).set(rowKey, expanded)),
          setPhaseOpen: (rowKey, phaseIndex, open) =>
            setOpenPhases((current) =>
              new Map(current).set(rowKey, new Map(current.get(rowKey)).set(phaseIndex, open)),
            ),
          canOperate,
          canOperateWorkflow,
          openSideThread: (targetThreadId, intent) => {
            const target = openSideThread({
              threadRef: scopeThreadRef(environmentId, targetThreadId),
              panelRef: threadRef,
              intent,
              navigate: (ref) =>
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(ref),
                }),
            });
            if (target === "panel") focusOpenedPanelThread(threadRef, targetThreadId);
          },
          openInMain,
          stopTarget: (stopKey, target) => void stopTarget(stopKey, target),
        }}
      >
        <div data-testid="thread-subagents-panel" className="flex h-full min-h-0 flex-col">
          {isCustomDesktopFrontend ? (
            <div className="flex justify-end border-b border-border/60 px-2.5 py-1">
              <ToggleGroup
                aria-label={gt`Subagent view`}
                size="segmented-tight"
                variant="default"
                value={[panelView]}
                onValueChange={(values) => {
                  const next = values[0];
                  if (next === "tree" || next === "status") setPanelView(next);
                }}
              >
                <ToggleGroupItem value="tree" variant="underline">
                  <ListTreeIcon aria-hidden className="size-3" />
                  <T>Tree</T>
                </ToggleGroupItem>
                <ToggleGroupItem value="status" variant="underline">
                  <ListIcon aria-hidden className="size-3" />
                  <T>Status</T>
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          ) : null}
          <ScrollArea scrollFade className="min-h-0 flex-1">
            <div
              ref={(node) =>
                setScrollElement(
                  node?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? null,
                )
              }
              className="flex flex-col p-1.5"
            >
              <LegendList<ThreadSubagentOverviewRow | PanelStatus>
                role="list"
                aria-label={gt`Subagents`}
                scrollElement={scrollElement}
                data={statusRows ?? overview.rows}
                keyExtractor={(row) => (typeof row === "string" ? `status:${row}` : row.key)}
                extraData={panelView}
                renderItem={({ item: row }) =>
                  typeof row === "string" ? (
                    <h3 className="px-2 py-1 text-2xs font-medium text-muted-foreground">
                      {statusLabels[row]}
                    </h3>
                  ) : statusRows ? (
                    <SubagentRowItem row={row} depthOverride={0} />
                  ) : (
                    <SubagentRowItem row={row} />
                  )
                }
                estimatedItemSize={48}
                drawDistance={480}
              />
              {familyReadState === "failed" ? (
                <div className="mt-2 flex items-center justify-between gap-2 border-t border-border/60 px-2 pt-2 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate">
                    <T>Could not load subagents</T>
                  </span>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => threadFamilies.refresh(appAtomRegistry, environmentId, threadId)}
                  >
                    <T>Retry</T>
                  </Button>
                </div>
              ) : null}
            </div>
          </ScrollArea>

          <footer className="flex items-center justify-between border-t border-border/60 px-2.5 py-1.5 text-2xs text-muted-foreground">
            {isCustomDesktopFrontend ? (
              <LineageStatusCounts
                running={countState("running")}
                waiting={countState("waiting") + countState("blocked")}
                attention={countState("attention")}
                failed={countState("failed")}
                done={countState("done")}
              />
            ) : null}
            <span className="min-w-0 truncate tabular-nums">
              {isCustomDesktopFrontend ? null : (
                <>
                  {summarizeSubagentStatuses(overview.statuses, m)}
                  {" · "}
                </>
              )}
              {gt`${plural(
                { count: overview.totalCount },
                {
                  one: part`${{ count: overview.totalCount }} subagent`,
                  other: part`${{ count: overview.totalCount }} subagents`,
                },
              )}`}
            </span>
          </footer>
        </div>
      </PanelCtx>
    </TooltipProvider>
  );
}
