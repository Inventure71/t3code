import type { OrchestrationV2ThreadShell, EnvironmentId } from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import {
  BotIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  CircleDotDashedIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "~/lib/utils";
import { useEnvironment, useEnvironmentMachines } from "~/state/environments";
import {
  SidebarThreadPill,
  THREAD_PILL_PADDING,
  ThreadPillConnector,
  threadPillOutline,
} from "../sidebar/SidebarThreadPill";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { ThreadRelationshipIcon, threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import {
  isLineageRunning,
  type LineagePillMode,
  type LineagePillNode,
} from "./threadLineagePills.logic";

export function LineagePillButton({
  status,
  attention,
  ...props
}: ComponentProps<"button"> & {
  status: string | null;
  attention: boolean;
}) {
  return (
    <button
      {...props}
      type="button"
      className={cn(lineagePillClass(status, attention), props.className)}
      style={{ padding: THREAD_PILL_PADDING }}
    />
  );
}

function lineagePillClass(status: string | null, attention: boolean) {
  const running = isLineageRunning(status);
  const state =
    attention || status === "failed" || status === "error"
      ? "urgent"
      : status === "waiting"
        ? "waiting"
        : running
          ? "running"
          : status === "completed"
            ? "done"
            : "default";
  return cn(
    "relative h-auto min-h-0 min-w-0 w-full cursor-pointer overflow-hidden rounded-md bg-sidebar-row-hover/40 text-start text-sidebar-foreground outline-none hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    threadPillOutline(state, running),
  );
}

export function LineagePillContent({
  environmentId,
  fallbackLabel,
  thread,
  title,
  relationshipIcon: RelationshipIcon,
  provider,
  status,
  attention,
  elapsed,
}: {
  environmentId: EnvironmentId | null;
  fallbackLabel?: string | undefined;
  thread?: OrchestrationV2ThreadShell | null | undefined;
  title: string;
  relationshipIcon?: ComponentProps<typeof ThreadRelationshipIcon>["fallbackIcon"];
  provider?: ReactNode;
  status: string | null;
  attention: boolean;
  elapsed?: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const environment = useEnvironment(environmentId);
  const machines = useEnvironmentMachines();
  const worktree = thread?.worktreePath;
  const branch = thread?.branch;
  let checkout: ComponentProps<typeof SidebarThreadPill>["checkout"] = null;
  if (worktree) {
    const name = branch ?? worktree.split(/[\\/]/).filter(Boolean).at(-1) ?? worktree;
    const label = gt`Worktree · ${{ name }}`;
    checkout = { kind: "worktree", label, detail: `${label} · ${worktree}` };
  } else if (thread) {
    const label = branch ? gt`Project checkout · ${{ branch }}` : gt`Project checkout`;
    checkout = { kind: "checkout", label, detail: label };
  }
  const running = isLineageRunning(status);
  const failed = status === "failed" || status === "error";
  const Icon =
    attention || failed
      ? CircleAlertIcon
      : status === "completed"
        ? CheckIcon
        : status === "waiting"
          ? CircleDotDashedIcon
          : running
            ? CircleDashedIcon
            : null;
  const label = attention ? gt`Needs your attention` : threadRelationshipStatusLabel(status, m);
  return (
    <SidebarThreadPill
      title={
        <>
          {RelationshipIcon ? (
            <RelationshipIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
          ) : null}
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
        </>
      }
      trailing={null}
      environmentLabel={environment?.label ?? fallbackLabel ?? null}
      environmentMachine={
        (environmentId === null ? undefined : machines.get(environmentId)) ?? "server"
      }
      checkout={checkout}
      provider={provider}
      working={
        Icon ? (
          <span
            className={cn(
              "inline-flex items-center gap-1",
              attention || failed
                ? "text-error-foreground"
                : running
                  ? "text-info-foreground"
                  : "text-success",
            )}
          >
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="sr-only">{label}</span>
            {running ? elapsed : null}
          </span>
        ) : null
      }
    />
  );
}

export function LineagePillProvider(
  props: Omit<ComponentProps<typeof ThreadRelationshipIcon>, "status" | "showStatusDot">,
) {
  return <ThreadRelationshipIcon {...props} status={null} showStatusDot={false} />;
}

const LINEAGE_VIEWS = ["active", "all", "legacy"] as const;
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
      value={[view]}
      onValueChange={(values) => {
        const next = LINEAGE_VIEWS.find((candidate) => candidate === values[0]);
        if (next !== undefined) onChange(next);
      }}
    >
      <ToggleGroupItem value="active">
        <T>Active</T>
      </ToggleGroupItem>
      <ToggleGroupItem value="all">
        <T>All</T>
      </ToggleGroupItem>
      <ToggleGroupItem value="legacy">
        <T>Legacy</T>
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
      <div className={cn(node.contextOnly && "opacity-65")}>{render(node)}</div>
      {node.children.length > 0 ? (
        <ul className="m-0 list-none p-0 pt-1">
          <LineagePillBranches nodes={node.children} render={render} depth={depth + 1} />
        </ul>
      ) : null}
    </li>
  ));
}
