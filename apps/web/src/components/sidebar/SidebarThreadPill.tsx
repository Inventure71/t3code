import type { EnvironmentMachineKind } from "@t3tools/contracts";
import type { ReactNode } from "react";
import { FolderGit2Icon, GitBranchIcon } from "lucide-react";
import { cn } from "~/lib/utils";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { SidebarProviderEntry } from "./SidebarThreadRow";

export const THREAD_PILL_PADDING = "var(--spacing) var(--sidebar-row-content-inset)";
export const THREAD_PILL_OUTLINE =
  "before:pointer-events-none before:absolute before:inset-0 before:rounded-md";

export function threadPillOutline(
  status: "default" | "running" | "waiting" | "done" | "urgent",
  dotted: boolean,
  grouped = false,
) {
  return cn(
    THREAD_PILL_OUTLINE,
    dotted ? "before:border-2 before:border-dotted" : "before:border before:border-solid",
    status === "urgent"
      ? "before:border-error-foreground"
      : status === "waiting"
        ? "before:border-foreground/85 dark:before:border-white/85"
        : status === "running"
          ? "before:border-info"
          : status === "done"
            ? "before:border-success"
            : grouped
              ? "before:border-thread-group/40"
              : "before:border-sidebar-border",
  );
}

export function ThreadPillConnector({ last, className }: { last: boolean; className: string }) {
  return (
    // Keep the joint in one opacity group so the rail and branch share pixels.
    <span
      aria-hidden
      className={cn("pointer-events-none absolute -top-px bottom-0 w-2", className)}
    >
      {last ? null : <span className="absolute inset-y-0 start-0 w-px bg-current" />}
      <span className="absolute start-0 top-0 h-[calc(--spacing(4.5)+1px)] w-full rounded-es border-s border-b border-current" />
    </span>
  );
}

export function SidebarPillProvider({ provider }: { provider: SidebarProviderEntry }) {
  return (
    <SharedTooltipTrigger
      render={<span role="img" aria-label={provider.displayName} />}
      label={provider.displayName}
    >
      <ProviderInstanceIcon
        driverKind={provider.driverKind}
        displayName={provider.displayName}
        accentColor={provider.accentColor}
        acpRegistryAgentId={provider.acpRegistryAgentId}
        acpRegistryIconUrl={provider.acpRegistryIconUrl}
        size="compact"
      />
    </SharedTooltipTrigger>
  );
}

export function SidebarThreadPill(props: {
  title: ReactNode;
  trailing: ReactNode;
  environmentLabel: string | null;
  environmentMachine: EnvironmentMachineKind;
  checkout?: { label: string; detail: string; kind: "worktree" | "checkout" } | null;
  pullRequest?: ReactNode;
  provider?: ReactNode;
  working?: ReactNode;
}) {
  const lineage = props.checkout !== undefined;
  const CheckoutIcon = props.checkout?.kind === "worktree" ? FolderGit2Icon : GitBranchIcon;
  const provider = props.provider ? (
    <span data-sidebar-pill-provider="" className="flex items-center">
      {props.provider}
    </span>
  ) : null;
  const device = props.environmentLabel ? (
    <SharedTooltipTrigger
      render={
        <span
          data-sidebar-pill-device=""
          className={lineage ? "flex shrink-0" : "flex min-w-0 items-center gap-1"}
          role={lineage ? "img" : undefined}
          aria-label={lineage ? props.environmentLabel : undefined}
        />
      }
      label={props.environmentLabel}
    >
      <EnvironmentMachineIcon
        aria-hidden
        kind={props.environmentMachine}
        className="size-3.5 shrink-0 text-icon-muted"
      />
      {lineage ? null : (
        <span className="overflow-hidden text-clip whitespace-nowrap">
          {props.environmentLabel}
        </span>
      )}
    </SharedTooltipTrigger>
  ) : null;
  const detailsIcon = lineage ? device : provider;
  return (
    <div
      data-sidebar-thread-pill=""
      className="min-w-0 gap-0.5"
      // Older sidebar themes flatten the first child of grouped rows.
      style={{ display: "grid", inlineSize: "100%" }}
    >
      <div data-sidebar-pill-title="" className="flex h-6 min-w-0 items-center gap-1.5">
        {props.title}
        {lineage && provider ? <span className="ms-auto shrink-0">{provider}</span> : null}
        {props.trailing}
      </div>
      <div
        data-sidebar-pill-details=""
        className="flex h-4 min-w-0 items-center gap-1.5 text-secondary-label text-xs"
      >
        {props.checkout ? (
          <SharedTooltipTrigger
            render={
              <span
                data-sidebar-pill-checkout=""
                aria-label={props.checkout.detail}
                className="@container/pill-checkout flex min-w-4 flex-1 items-center gap-1"
              />
            }
            label={props.checkout.detail}
          >
            <CheckoutIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
            <span className="min-w-0 truncate @max-[5.5rem]/pill-checkout:hidden">
              {props.checkout.label}
            </span>
          </SharedTooltipTrigger>
        ) : lineage ? null : (
          device
        )}
        {props.pullRequest ? (
          <span data-sidebar-pill-pr="" className="flex shrink-0 items-center">
            {props.pullRequest}
          </span>
        ) : null}
        {detailsIcon || props.working ? (
          <span className="ms-auto flex shrink-0 items-center gap-1.5">
            {detailsIcon}
            {props.working ? (
              <span data-sidebar-pill-working="" className="whitespace-nowrap [&_svg]:size-3.5">
                {props.working}
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}
