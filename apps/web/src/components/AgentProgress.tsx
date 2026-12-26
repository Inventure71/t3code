import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { CheckIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useAgentPlan } from "../state/customAgents";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
export function AgentProgress({
  threadRef,
  children,
  showCount = false,
}: {
  threadRef: ScopedThreadRef | null;
  children: ReactNode;
  showCount?: boolean | undefined;
}) {
  const gt = useGT();
  const result = useAgentPlan(threadRef);
  if (!result) return children;
  const { plan, previous } = result;
  const total = plan.steps.length;
  const done = plan.steps.filter((step) => step.status === "completed").length;
  const label = previous
    ? gt`Previous run · Tasks ${{ done }}/${{ total }}`
    : gt`Tasks ${{ done }}/${{ total }}`;
  return (
    <SharedTooltipTrigger
      label={
        <span className="flex max-w-72 flex-col gap-1 py-0.5">
          <span className="font-medium tabular-nums">{label}</span>
          {plan.steps.map((step) => {
            const Icon =
              step.status === "completed"
                ? CheckIcon
                : step.status === "running"
                  ? CircleDotIcon
                  : CircleIcon;
            return (
              <span key={step.id} className="flex items-start gap-1.5 text-left">
                <Icon
                  aria-hidden
                  className={
                    step.status === "completed"
                      ? "mt-0.5 size-3 shrink-0 text-success-foreground"
                      : step.status === "running"
                        ? "mt-0.5 size-3 shrink-0 text-info-foreground"
                        : "mt-0.5 size-3 shrink-0 opacity-50"
                  }
                />
                <span className="min-w-0 wrap-anywhere">{step.text}</span>
              </span>
            );
          })}
        </span>
      }
      render={
        <span
          className="inline-flex shrink-0 items-center gap-1 tabular-nums"
          role="img"
          aria-label={label}
          data-agent-progress={done + "/" + total}
        />
      }
    >
      <svg
        aria-hidden
        viewBox="0 0 16 16"
        className="size-3.5 -rotate-90"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
      >
        <circle
          cx="8"
          cy="8"
          r="6.5"
          opacity=".28"
          strokeDasharray={previous ? "2 2" : undefined}
        />
        {done > 0 && (
          <circle
            cx="8"
            cy="8"
            r="6.5"
            pathLength="1"
            strokeDasharray={done / total + " 1"}
            strokeLinecap="round"
          />
        )}
      </svg>
      {showCount ? done + "/" + total : null}
    </SharedTooltipTrigger>
  );
}
