import { useAgentConnections } from "./AgentConnections";
import { useAtomValue } from "@effect/atom-react";
import { projectKey, parseThreadKey, threadKey } from "@t3tools/client-runtime/state/entities";
import {
  resolveThreadWorkingStartedAt,
  type EnvironmentProject,
} from "@t3tools/client-runtime/state/models";
import { TurnItemId } from "@t3tools/contracts/baseSchemas";
import { type ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import * as DateTime from "effect/DateTime";
import * as Atom from "effect/reactivity/Atom";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import {
  BotIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  WaypointsIcon,
  UnplugIcon,
} from "lucide-react";
import { useState } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "../lib/utils";
import { projectIconColorClassName } from "../projectIconColors";
import { deriveProjectIdentity } from "../projectIdentity";
import { useProjects } from "../state/entities";
import { useEnvironmentProviders } from "../state/environments";
import { orchestrationEnvironment } from "../state/orchestration";
import {
  environmentThreadDetails,
  environmentThreadShells,
  runningThreadKeepAliveAtom,
} from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import {
  collectAgents,
  highlightedAgents,
  launchSender,
  layoutAgents,
  type AgentFilters,
  type AgentGroup,
  type AgentPoint,
} from "./agentMap.logic";
import { useAgentMap } from "./agentMapStore";
import {
  AgentRowStatus,
  LineageCheckoutBadge,
  LineagePillProvider,
} from "./chat/ThreadLineagePills";
import { DeviceBadge } from "./DeviceBadge";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { Button } from "./ui/button";
import { Dialog, DialogPopup, DialogTitle } from "./ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const nativeAgents = Atom.family((key: string) => {
  const ref = parseThreadKey(key);
  return Atom.make(
    (get) => get(environmentThreadDetails.quietThreadAtom(ref))?.projection.subagents,
  ).pipe(Atom.setIdleTTL(0));
});

const mapRows = Atom.make((get) => {
  const kept = get(runningThreadKeepAliveAtom);
  return collectAgents(
    get(environmentThreadShells.quietThreadShellsAtom),
    (ref) => {
      // Match IdAllocator.userTurnItem. Read just the launch record, even on a linked machine.
      const input = {
        threadId: ref.threadId,
        itemId: TurnItemId.make("turn-item:message:" + encodeURIComponent(ref.threadId)),
      };
      const result = get(
        orchestrationEnvironment.turnItem({ environmentId: ref.environmentId, input }),
      );
      return launchSender(ref, AsyncResult.getOrElse(result, () => null)?.item ?? null);
    },
    (ref) =>
      kept.get(ref.environmentId)?.has(ref.threadId)
        ? (get(nativeAgents(threadKey(ref))) ?? [])
        : [],
  );
}).pipe(Atom.setIdleTTL(0));

function closeMap() {
  useAgentMap.setState({ open: false });
}

function MapCard({
  point,
  project,
}: {
  point: AgentPoint;
  project: EnvironmentProject | undefined;
}) {
  const gt = useGT();
  const providers = useEnvironmentProviders();
  const { native, ref, shell, state } = point.row;
  const providerId =
    native?.providerInstanceId ?? shell.runtime?.providerInstanceId ?? shell.providerInstanceId;
  const provider = providers
    .get(ref.environmentId)
    ?.find((entry) => entry.instanceId === providerId);
  const title = native ? (native.title ?? native.model ?? gt`Agent`) : shell.title;
  const startedAt = native
    ? native.startedAt && DateTime.formatIso(native.startedAt)
    : resolveThreadWorkingStartedAt(shell);
  const request = state === "parent" || state === "input" || state === "approval" ? state : null;
  const crossing = point.parent && projectKey(shell) !== projectKey(point.parent.row.shell);
  const model = native?.executedModel ?? native?.model ?? shell.modelSelection.model;
  return (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        {provider || native ? (
          <LineagePillProvider provider={provider} driver={native?.driver} />
        ) : (
          <SharedTooltipTrigger
            label={providerId}
            render={<span className="inline-flex shrink-0 text-muted-foreground" />}
          >
            <BotIcon className="size-3.5" aria-label={providerId} />
          </SharedTooltipTrigger>
        )}
        <SharedTooltipTrigger
          render={<span className="min-w-0 flex-1 truncate font-medium" />}
          label={
            <span className="block max-w-72 wrap-anywhere">
              {title}
              <span className="block text-muted-foreground">{model}</span>
            </span>
          }
        >
          {title}
        </SharedTooltipTrigger>
      </span>
      <span className="flex min-w-0 items-center gap-2 text-2xs text-muted-foreground">
        <DeviceBadge environmentId={ref.environmentId} className="max-w-2/5" />
        {crossing && project ? (
          <SharedTooltipTrigger
            render={<span className="inline-flex min-w-0 items-center gap-1" />}
            label={project.title}
          >
            <FolderIcon className="size-3 shrink-0" />
            <span className="truncate">{project.title}</span>
          </SharedTooltipTrigger>
        ) : (
          <LineageCheckoutBadge
            worktreePath={shell.worktreePath}
            projectRoot={project?.workspaceRoot}
          />
        )}
        <span className="ms-auto flex shrink-0">
          {state === "offline" ? (
            <UnplugIcon className="size-3.5" aria-label={gt`Offline`} />
          ) : (
            <AgentRowStatus
              environmentId={ref.environmentId}
              compact
              status={state}
              request={request}
              threadRef={native ? null : ref}
              timing={
                point.row.live && startedAt
                  ? {
                      startedAt,
                      completedAt: null,
                      status: state === "running" ? "running" : "waiting",
                    }
                  : undefined
              }
            />
          )}
        </span>
      </span>
    </>
  );
}

const pitch = 72;
const column = 294;
const gap = 40;

function MapProject({
  group,
  projects,
  narrow,
  onOpen,
}: {
  group: AgentGroup;
  projects: ReadonlyMap<string, EnvironmentProject>;
  narrow: boolean;
  onOpen: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const [collapsed, setCollapsed] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const related = highlightedAgents(group.points, active);
  const project = projects.get(group.project);
  const name = project?.title ?? gt`Project`;
  const icon = project?.projectIcon;
  const color = projectIconColorClassName(
    icon && "color" in icon ? icon.color : deriveProjectIdentity(name).color,
  );
  const Chevron = collapsed ? ChevronRightIcon : ChevronDownIcon;
  const { running, waiting } = group;
  const left = (p: AgentPoint) => p.depth * (narrow ? 18 : column);
  const mid = (p: AgentPoint) => (p.line + 0.5) * pitch;
  return (
    <section className={cn("min-w-0", color)}>
      <button
        type="button"
        className="flex w-full items-center gap-2 rounded-lg px-1 py-2 text-left text-xs hover:bg-accent/50 focus-visible:outline-ring"
        aria-expanded={!collapsed}
        onClick={() => setCollapsed(!collapsed)}
      >
        <Chevron className="size-3.5 shrink-0 text-muted-foreground" />
        <FolderIcon className="size-4 shrink-0" />
        <span className="truncate font-semibold">{name}</span>
        <span className="ms-auto flex shrink-0 gap-3 tabular-nums">
          {running > 0 && (
            <span className="text-muted-foreground">{gt`${{ running }} running`}</span>
          )}
          {waiting > 0 && (
            <span className="text-warning-foreground">{gt`${{ waiting }} waiting`}</span>
          )}
        </span>
      </button>
      {!collapsed && (
        <div className="overflow-x-auto px-1 pb-1">
          <div
            className="relative"
            style={{
              minWidth: narrow ? 222 + (group.columns - 1) * 18 : group.columns * column - gap,
              height: group.lines * pitch,
            }}
          >
            <svg
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              {group.points.map((p) => {
                if (!p.parent) return null;
                const x = left(p.parent) + (narrow ? 8 : column - gap);
                const y = mid(p.parent);
                const b = left(p);
                const k = mid(p);
                const path = narrow
                  ? `M${x} ${y + 29} V${k - 8} Q${x} ${k} ${b} ${k}`
                  : `M${x} ${y} C${x + 24} ${y} ${b - 24} ${k} ${b} ${k}`;
                return (
                  <g
                    key={p.row.key}
                    data-agent-edge={p.row.edge}
                    opacity={related.size ? (related.has(p.row.key) ? 1 : 0.15) : 0.58}
                  >
                    <path d={path} strokeDasharray={p.row.edge === "launch" ? "4 3" : undefined} />
                    <circle cx={b} cy={k} r="2" fill="currentColor" />
                  </g>
                );
              })}
            </svg>
            {group.points.map((p) => (
              <button
                type="button"
                key={p.row.key}
                data-agent-node={p.row.state}
                className={cn(
                  "absolute flex h-[58px] flex-col justify-center gap-1 rounded-xl border border-border bg-card px-3 text-left text-xs text-foreground shadow-sm -outline-offset-2 transition-opacity focus-visible:outline-ring motion-reduce:transition-none",
                  !p.parent && "border-foreground/25",
                  related.size && !related.has(p.row.key)
                    ? "opacity-35"
                    : !p.matched && !related.has(p.row.key) && "opacity-65",
                  related.has(p.row.key) && "ring-1 ring-inset ring-ring",
                )}
                style={{
                  left: left(p),
                  top: mid(p) - 29,
                  width: narrow ? undefined : column - gap,
                  right: narrow ? 0 : undefined,
                }}
                onPointerEnter={() => setActive(p.row.key)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(p.row.key)}
                onBlur={() => setActive(null)}
                onClick={() => onOpen(p.row.ref)}
              >
                <MapCard point={p} project={projects.get(projectKey(p.row.shell))} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

const all: AgentFilters = { device: null, project: null, status: "all" };

function AgentMapContent() {
  const gt = useGT();
  const navigate = useNavigate();
  const narrow = useMediaQuery("(max-width: 660px)");
  const [filters, setFilters] = useState(all);
  const projects = new Map(
    useProjects().map((p) => [projectKey({ environmentId: p.environmentId, projectId: p.id }), p]),
  );
  const { rows, controls } = useAgentConnections(useAtomValue(mapRows));
  const live = [...rows.values()].filter((row) => row.live);
  const devices = [...new Set(live.map((row) => row.ref.environmentId))];
  if (filters.device && !devices.includes(filters.device)) devices.push(filters.device);
  const projectIds = [...new Set(live.map((row) => projectKey(row.shell)))];
  const groups = layoutAgents(rows, filters, narrow);
  const matching = groups.reduce((count, group) => count + group.running + group.waiting, 0);
  const open = (ref: ScopedThreadRef) => {
    closeMap();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) });
  };
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-5 py-3 pe-12">
        <WaypointsIcon className="size-4 text-muted-foreground" />
        <DialogTitle>{gt`Agent map`}</DialogTitle>
        <span className="me-auto text-xs text-muted-foreground tabular-nums">{matching}</span>
        {controls}
        <Menu>
          <MenuTrigger render={<Button size="sm" variant="ghost" />}>
            <span className="max-w-36 truncate">
              {filters.project
                ? (projects.get(filters.project)?.title ?? gt`Project`)
                : gt`All projects`}
            </span>
            <ChevronDownIcon />
          </MenuTrigger>
          <MenuPopup>
            <MenuItem
              onClick={() => setFilters({ ...filters, project: null })}
            >{gt`All projects`}</MenuItem>
            {projectIds.map((id) => (
              <MenuItem key={id} onClick={() => setFilters({ ...filters, project: id })}>
                {projects.get(id)?.title ?? gt`Project`}
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
        <ToggleGroup
          variant="segmented"
          size="segmented"
          value={[filters.status]}
          onValueChange={([next]) => {
            if (next === "all" || next === "running" || next === "waiting")
              setFilters({ ...filters, status: next });
          }}
        >
          <ToggleGroupItem value="all">{gt`All`}</ToggleGroupItem>
          <ToggleGroupItem value="running">{gt`Running`}</ToggleGroupItem>
          <ToggleGroupItem value="waiting">{gt`Waiting`}</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {(devices.length > 1 || filters.device) && (
        <div className="flex shrink-0 items-center overflow-x-auto border-b px-4 py-2">
          <ToggleGroup
            variant="segmented"
            size="segmented"
            value={[filters.device ?? ""]}
            onValueChange={([id]) =>
              setFilters({
                ...filters,
                device: devices.find((device) => device === id) ?? null,
              })
            }
          >
            <ToggleGroupItem value="">{gt`All devices`}</ToggleGroupItem>
            {devices.map((id) => (
              <ToggleGroupItem key={id} value={id}>
                <DeviceBadge environmentId={id} />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-background/45 px-4 py-3 [background-image:radial-gradient(color-mix(in_oklab,var(--foreground)_8%,transparent)_0.8px,transparent_0.8px)] [background-size:16px_16px]">
        {groups.map((group) => (
          <MapProject
            key={group.project}
            group={group}
            narrow={narrow}
            projects={projects}
            onOpen={open}
          />
        ))}
        {!groups.length && (
          <div className="flex h-48 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
            <WaypointsIcon className="size-6 opacity-60" />
            {live.length ? gt`No matching agents` : gt`No active agents`}
            {(filters.project || filters.device || filters.status !== "all") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setFilters(all)}
              >{gt`Clear filters`}</Button>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-5 py-3 text-2xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="w-6 border-t-2 border-current" />
          {gt`Delegated task`}
        </span>
        <span className="flex items-center gap-2">
          <span className="w-6 border-t-2 border-dashed border-current" />
          {gt`Launched thread`}
        </span>
      </div>
    </>
  );
}

export default function AgentMap() {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) closeMap();
      }}
    >
      <DialogPopup
        className="max-h-[85dvh] max-w-[920px] overflow-hidden"
        aria-describedby={undefined}
      >
        <AgentMapContent />
      </DialogPopup>
    </Dialog>
  );
}
