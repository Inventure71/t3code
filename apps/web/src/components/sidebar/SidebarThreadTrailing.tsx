import type { MouseEvent, PointerEvent, ReactNode } from "react";
import { cn } from "~/lib/utils";
import { Kbd } from "../ui/kbd";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function JumpHintBadge(props: { label: string }) {
  return (
    <Kbd aria-hidden data-jump-hint>
      {props.label}
    </Kbd>
  );
}

// The hint stacks over the slot's hidden contents, so the slot keeps their width and the row
// does not shift under the pointer when the hint is narrower (⌘N on macOS).
const JUMP_HINT_SLOT_CLASS_NAME =
  "grid justify-items-end [&>*]:col-start-1 [&>*]:row-start-1 [&>:not([data-jump-hint])]:invisible";

const ROW_ACTION_CLASS_NAME =
  "inline-flex h-full cursor-pointer items-center justify-center gap-1 rounded-md bg-transparent px-1.5 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export function SidebarThreadAction(props: {
  label: string;
  tooltip?: ReactNode;
  children: ReactNode;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  unavailableReason?: string;
  onPointerDown?: ((event: PointerEvent<HTMLButtonElement>) => void) | undefined;
}) {
  return (
    <SharedTooltipTrigger
      side="right"
      render={
        <button
          type="button"
          aria-label={props.label}
          aria-disabled={props.unavailableReason ? true : undefined}
          aria-description={props.unavailableReason}
          className={cn(
            ROW_ACTION_CLASS_NAME,
            props.unavailableReason && "cursor-default opacity-55",
          )}
          onClick={(event) => {
            if (props.unavailableReason) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            props.onClick?.(event);
          }}
          onPointerDown={(event) => {
            event.stopPropagation();
            props.onPointerDown?.(event);
          }}
        />
      }
      label={props.unavailableReason ?? props.tooltip ?? props.label}
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}

export function SidebarThreadTrailing(props: {
  status?: ReactNode;
  leadingStatus?: ReactNode;
  actions?: ReactNode;
  menuOpen?: boolean;
  keepStatus?: boolean;
  reserveSpace?: boolean;
  alignActionsWithStatus?: boolean | undefined;
  jumpHint?: string | null;
  className?: string;
}) {
  if (props.status == null && props.actions == null && props.jumpHint == null) return null;
  return (
    <span
      className={cn(
        "group/sidebar-status-slot relative flex shrink-0 items-stretch justify-end gap-1 text-xs",
        props.reserveSpace && "min-w-8",
        props.alignActionsWithStatus && "-me-1 min-w-6",
        props.jumpHint && JUMP_HINT_SLOT_CLASS_NAME,
        props.className,
      )}
    >
      {props.status == null ? null : (
        <span
          data-sidebar-pill-resting-icon={props.alignActionsWithStatus || undefined}
          className={cn(
            "inline-flex items-center self-center justify-self-end text-secondary-label tabular-nums",
            props.alignActionsWithStatus && "shrink-0",
            props.actions != null &&
              !props.keepStatus &&
              "pointer-events-none transition-opacity group-any-hover/sidebar-row:absolute group-any-hover/sidebar-row:end-0 group-any-hover/sidebar-row:opacity-0 group-has-[:focus-visible]/sidebar-status-slot:absolute group-has-[:focus-visible]/sidebar-status-slot:end-0 group-has-[:focus-visible]/sidebar-status-slot:opacity-0",
            props.menuOpen && !props.keepStatus && "absolute end-0 opacity-0",
          )}
        >
          {props.leadingStatus}
          {props.alignActionsWithStatus ? (
            <span className="flex w-6 shrink-0 justify-center">{props.status}</span>
          ) : (
            props.status
          )}
        </span>
      )}
      {props.actions == null ? null : (
        <span
          className={cn(
            "pointer-events-none absolute inset-y-0 end-0 flex items-stretch opacity-0 transition-opacity group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:static group-any-hover/sidebar-row:opacity-100 has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:static has-[:focus-visible]:opacity-100",
            props.alignActionsWithStatus &&
              "[&>button]:size-6 [&>button]:shrink-0 [&>button]:justify-center [&>button]:px-0 [&>button>svg]:size-3.5",
            props.menuOpen && "pointer-events-auto static opacity-100",
          )}
        >
          {props.actions}
        </span>
      )}
      {props.jumpHint ? <JumpHintBadge label={props.jumpHint} /> : null}
    </span>
  );
}
