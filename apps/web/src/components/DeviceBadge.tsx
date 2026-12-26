import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import * as Atom from "effect/reactivity/Atom";
import { useEffect, type ReactNode } from "react";
import { environmentCatalog } from "../connection/catalog";
import { isCustomDesktopFrontend } from "../customDesktopFrontend";
import {
  deviceIconColor,
  rememberDeviceIdentities,
  useDeviceIdentity,
  type DeviceColor,
} from "../deviceIdentity";
import { textDirection } from "~/textDirection";
import { cn } from "../lib/utils";
import { environmentSummaries } from "../state/presentation";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export const DEVICE_COLOR_CLASSES: Record<DeviceColor, string> = {
  neutral: "text-icon-muted",
  red: "text-red-700 dark:text-red-400",
  teal: "text-teal-700 dark:text-teal-400",
  violet: "text-violet-700 dark:text-violet-400",
  amber: "text-amber-700 dark:text-amber-400",
  blue: "text-blue-700 dark:text-blue-400",
  pink: "text-pink-700 dark:text-pink-400",
  green: "text-green-700 dark:text-green-400",
  orange: "text-orange-700 dark:text-orange-400",
  cyan: "text-cyan-700 dark:text-cyan-400",
  fuchsia: "text-fuchsia-700 dark:text-fuchsia-400",
};

const deviceLabelAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) =>
    environmentId === null
      ? undefined
      : get(environmentCatalog.catalogValueAtom).entries.get(environmentId)?.target.label,
  ),
);
const deviceMachineAtom = Atom.family((environmentId: EnvironmentId | null) =>
  Atom.make((get) =>
    environmentId === null
      ? undefined
      : get(environmentSummaries.machineByIdAtom).get(environmentId),
  ),
);

function DeviceIdentityRegistration() {
  const devices = useAtomValue(environmentSummaries.identitiesAtom);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep browser storage in sync with newly catalogued environments.
  useEffect(() => {
    rememberDeviceIdentities(devices);
  }, [devices]);
  return null;
}

export function DeviceIdentitySync() {
  return isCustomDesktopFrontend ? <DeviceIdentityRegistration /> : null;
}

export function useDeviceBadgePresentation(
  environmentId: EnvironmentId | null,
  fallbackLabel?: string,
) {
  const id = isCustomDesktopFrontend ? environmentId : null;
  const label = useAtomValue(deviceLabelAtom(id));
  const machine = useAtomValue(deviceMachineAtom(id));
  const nickname = useDeviceIdentity((state) =>
    id !== null && state.useNicknames && Object.hasOwn(state.assignments, id)
      ? state.assignments[id]?.nickname
      : undefined,
  );
  const color = useDeviceIdentity((state) =>
    id !== null ? deviceIconColor(state.colors, id) : "neutral",
  );
  return { label: label?.trim() || fallbackLabel, machine, nickname, color };
}

export function DeviceBadge({
  environmentId,
  fallbackLabel,
  expanded,
  fallbackMachine,
  className,
  iconClassName,
  renderLabel,
  showTooltip = true,
}: {
  environmentId: EnvironmentId | null;
  fallbackLabel?: string | undefined;
  expanded?: boolean | undefined;
  fallbackMachine?: EnvironmentMachineKind | undefined;
  className?: string | undefined;
  iconClassName?: string | undefined;
  renderLabel?: ((children: ReactNode) => ReactNode) | undefined;
  showTooltip?: boolean | undefined;
}) {
  const { label, machine, nickname, color } = useDeviceBadgePresentation(
    environmentId,
    fallbackLabel,
  );
  if (!label) return null;
  const labelContent = (
    <span className="inline-flex min-w-0 items-center gap-1">
      {expanded || !nickname ? (
        <span className="truncate" dir={textDirection(label)}>
          {label}
        </span>
      ) : (
        <span className="sr-only">{label}</span>
      )}
      {nickname ? (
        <span aria-hidden={!expanded} className="shrink-0">
          {nickname}
        </span>
      ) : null}
    </span>
  );
  const content = (
    <>
      <EnvironmentMachineIcon
        aria-hidden
        kind={machine ?? fallbackMachine ?? "server"}
        className={cn("size-3.5 shrink-0", DEVICE_COLOR_CLASSES[color], iconClassName)}
      />
      {renderLabel ? renderLabel(labelContent) : labelContent}
    </>
  );
  const triggerClassName = cn(
    "inline-flex min-w-0 items-center gap-1",
    nickname && !expanded && "min-w-max shrink-0",
    className,
  );
  return showTooltip ? (
    <SharedTooltipTrigger render={<span className={triggerClassName} />} label={label}>
      {content}
    </SharedTooltipTrigger>
  ) : (
    <span className={triggerClassName}>{content}</span>
  );
}
