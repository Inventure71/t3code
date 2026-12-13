import type { EnvironmentId, UsageProviderKind } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { formatUsd, formatTokens, formatPercent } from "@t3tools/shared/usageFormat";
import { isModelCostUnknown } from "@t3tools/shared/usageMerge";
import { parseThreadKey, threadKey, projectKey } from "@t3tools/client-runtime/state/entities";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";
import { useSamples, type Charge } from "../../workspaceObservations";
import { buildThreadRouteParams } from "../../threadRoutes";
import { environmentThreadShells } from "../../state/threads";
import { useProjects } from "../../state/entities";
import { mergeAnsweredUsage, type UsageView } from "../../state/usage";
import { QuotaForecast } from "./QuotaForecast";
import { useLimitSources } from "./UsageLimits";
import { PROVIDER_PRESENTATION } from "./usageProviders";
import { Button } from "../ui/button";
import { Select, SelectTrigger, SelectValue, SelectItem, SelectPopup } from "../ui/select";

type Shown = NonNullable<UsageView["shown"]>;
type Entry = { name: string; cost: number; tokens?: number; thread?: string; unknown?: boolean };
type Group = "provider" | "model" | "device" | "project" | "thread" | "agent";
type Props = {
  ids: ReadonlySet<EnvironmentId> | null;
  hidden: ReadonlySet<UsageProviderKind>;
  shown: UsageView["shown"];
  partial: boolean;
};

function allocate(shown: Shown, turns: Charge[], hidden: Props["hidden"]) {
  const { window, environments } = shown;
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: window.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const start = window.sinceTime ? Date.parse(window.sinceTime) : -Infinity;
  const end = window.untilTime ? Date.parse(window.untilTime) : Infinity;
  const cells = new Map<string, Charge[]>();
  for (const t of turns) {
    if (t.time < start || t.time >= end || hidden.has(t.provider)) continue;
    const date = day.format(t.time);
    if (date < window.sinceDay || date > window.untilDay) continue;
    const key = JSON.stringify([parseThreadKey(t.thread).environmentId, t.provider, t.model, date]);
    const list = cells.get(key) ?? [];
    list.push(t);
    cells.set(key, list);
  }
  const totals = new Map<string, number>();
  for (const env of environments) {
    for (const b of env.summary?.buckets ?? []) {
      if (b.costSource === "unpriced" || b.costUsd <= 0) continue;
      const list = cells.get(JSON.stringify([env.environmentId, b.provider, b.model, b.day]));
      if (!list) continue;
      const hour = b.hourStart ? Date.parse(b.hourStart) : null;
      const matching =
        hour === null ? list : list.filter((t) => t.time >= hour && t.time < hour + 3600000);
      const {
        uncachedInputTokens: i,
        cachedInputTokens: r,
        cacheCreationTokens: w,
        outputTokens: o,
      } = b.totals;
      const c = b.categoryCostUsd;
      const fraction = (n: number, d: number) => (d ? n / d : 0);
      const costs = matching.map((t) =>
        c
          ? fraction(t.input, i) * c.input +
            fraction(t.read, r) * c.cacheRead +
            fraction(t.write, w) * c.cacheWrite +
            fraction(t.output, o) * c.output
          : b.costUsd * fraction(t.input + t.read + t.write + t.output, i + r + w + o),
      );
      const scale = Math.min(1, b.costUsd / (costs.reduce((sum, n) => sum + n, 0) || 1));
      matching.forEach((t, index) =>
        totals.set(t.thread, (totals.get(t.thread) ?? 0) + costs[index]! * scale),
      );
    }
  }
  return totals;
}

function Breakdown({
  shown,
  hidden,
  partial,
}: {
  shown: Shown;
  hidden: Props["hidden"];
  partial: boolean;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [group, setGroup] = useState<Group>("model");
  const [includeChildren, setIncludeChildren] = useState(false);
  const [more, setMore] = useState(false);
  const { merged, environments } = shown;
  const names = {
    model: gt`Model`,
    provider: gt`Provider`,
    device: gt`Device`,
    project: gt`Project`,
    thread: gt`Thread`,
    agent: gt`Agent`,
  };
  const { rows, error } = useSamples(
    "turn",
    group === "project" || group === "thread" || group === "agent",
  );
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const projects = useProjects();
  const observed = group === "project" || group === "thread" || group === "agent";
  const duplicate = merged.duplicateSources.length > 0 || merged.contractMismatches.length > 0;
  const entries: Entry[] = [];
  if (group === "model")
    for (const m of merged.models)
      entries.push({
        name: PROVIDER_PRESENTATION[m.provider].label + " · " + m.model,
        cost: m.costUsd,
        tokens: m.totalTokens,
        unknown: isModelCostUnknown(m),
      });
  if (group === "provider")
    for (const p of merged.providers)
      entries.push({
        name: PROVIDER_PRESENTATION[p.provider].label,
        cost: p.costUsd,
        tokens: p.totalTokens,
        unknown: merged.models.filter((m) => m.provider === p.provider).every(isModelCostUnknown),
      });
  if (group === "device" && !duplicate)
    for (const e of environments) {
      if (!e.summary) continue;
      const m = mergeAnsweredUsage([e], (b) => !hidden.has(b.provider));
      entries.push({
        name: e.label,
        cost: m.costUsd,
        tokens: m.totalTokens,
        unknown: m.costQuality.unpricedShare === 1,
      });
    }
  if (observed && !duplicate) {
    const index = new Map(
      shells.map((s) => [threadKey({ environmentId: s.environmentId, threadId: s.id }), s]),
    );
    const titles = new Map(
      projects.map((p) => [
        projectKey({ environmentId: p.environmentId, projectId: p.id }),
        p.title,
      ]),
    );
    const totals = new Map<string, Entry>();
    for (const [key, cost] of allocate(shown, rows, hidden)) {
      let id = key;
      let shell = index.get(id);
      if (!shell || cost <= 0) continue;
      const visited = new Set<string>();
      if (group === "thread" && includeChildren)
        while (shell) {
          visited.add(id);
          const parent =
            shell.delegatedFrom ??
            (shell.lineage.relationshipToParent === "subagent" && shell.lineage.parentThreadId
              ? { environmentId: shell.environmentId, threadId: shell.lineage.parentThreadId }
              : null);
          if (!parent || visited.has(threadKey(parent)) || !index.has(threadKey(parent))) break;
          id = threadKey(parent);
          shell = index.get(id)!;
        }
      const project = projectKey(shell);
      const name = titles.get(project) ?? gt`Unknown project`;
      const agent = shell.delegatedFrom || shell.lineage.relationshipToParent === "subagent";
      const bucket = group === "project" ? project : group === "agent" && !agent ? "lead" : id;
      const entry =
        totals.get(bucket) ??
        (group === "project"
          ? { name, cost: 0 }
          : bucket === "lead"
            ? { name: gt`Main threads`, cost: 0 }
            : { name: name + " · " + shell.title, thread: id, cost: 0 });
      entry.cost += cost;
      totals.set(bucket, entry);
    }
    entries.push(...totals.values());
    const rest = merged.costUsd - entries.reduce((sum, e) => sum + e.cost, 0);
    if (rest > 0.001) entries.push({ name: gt`Unattributed`, cost: rest });
  }
  const sorted = entries.toSorted((a, b) => b.cost - a.cost);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="me-auto text-sm font-medium">
          {gt`Estimated cost`} ·{" "}
          {merged.costQuality.unpricedShare === 1 ? gt`Unpriced` : formatUsd(merged.costUsd)}
        </h2>
        {group === "thread" && (
          <Button
            size="sm"
            variant="outline"
            aria-pressed={includeChildren}
            onClick={() => setIncludeChildren(!includeChildren)}
          >
            {includeChildren ? gt`Including subagents` : gt`Direct only`}
          </Button>
        )}
        <Select
          value={group}
          onValueChange={(v) => {
            if (v) {
              setGroup(v);
              setMore(false);
            }
          }}
        >
          <SelectTrigger
            className="w-auto min-w-32"
            size="compact"
            aria-label={gt`Break down costs by`}
          >
            <SelectValue>{names[group]}</SelectValue>
          </SelectTrigger>
          <SelectPopup>
            {Object.entries(names).map(([v, name]) => (
              <SelectItem key={v} value={v}>
                {name}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
      </div>
      <div className="text-xs text-muted-foreground">
        {gt`${{ tokens: formatTokens(merged.totalTokens) }} tokens · ${{ cached: formatTokens(merged.cachedInputTokens) }} cached · ${{ savings: formatUsd(merged.costQuality.cacheSavingsUsd) }} saved`}
        {partial && " · " + gt`Partial data`}
        {merged.costQuality.unpricedShare > 0 &&
          " · " + gt`${{ share: formatPercent(merged.costQuality.unpricedShare) }} unpriced`}
      </div>
      {duplicate && (observed || group === "device") ? (
        <p className="text-sm">{gt`Select a single compatible device to avoid counting shared sources twice.`}</p>
      ) : (
        observed && (
          <p className="text-xs text-muted-foreground">
            {error
              ? gt`Local history is unavailable.`
              : gt`Approximate shares from observed turns matched by device, provider, model and period. Uses category rates when available, otherwise average token cost.`}
          </p>
        )
      )}
      <div className="divide-y">
        {sorted.slice(0, more ? undefined : 10).map((e) => {
          const share = merged.costUsd ? e.cost / merged.costUsd : 0;
          return (
            <div key={e.thread ?? e.name} className="space-y-1.5 py-2 text-sm">
              <div className="flex items-center gap-2">
                <div className="me-auto min-w-0 truncate">
                  {e.thread ? (
                    <button
                      type="button"
                      className="hover:underline"
                      onClick={() =>
                        void navigate({
                          to: "/$environmentId/$threadId",
                          params: buildThreadRouteParams(parseThreadKey(e.thread!)),
                        })
                      }
                    >
                      {e.name}
                    </button>
                  ) : (
                    e.name
                  )}
                </div>
                {e.tokens !== undefined && (
                  <span className="text-xs text-muted-foreground">{formatTokens(e.tokens)}</span>
                )}
                <span className="tabular-nums">{e.unknown ? gt`Unpriced` : formatUsd(e.cost)}</span>
                <span className="w-14 text-end text-xs text-muted-foreground">
                  {e.unknown ? "" : formatPercent(share)}
                </span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-muted">
                <div className="h-full bg-primary" style={{ width: 100 * share + "%" }} />
              </div>
            </div>
          );
        })}
      </div>
      {sorted.length > 10 && (
        <Button size="sm" variant="ghost" onClick={() => setMore(!more)}>
          {more ? gt`Show less` : gt`Show all`}
        </Button>
      )}
    </section>
  );
}
export function UsageForecast({ ids, hidden, shown, partial }: Props) {
  const gt = useGT();
  const sources = useLimitSources(ids, hidden);
  return (
    <div className="@container space-y-7">
      <QuotaForecast sources={sources} />
      {shown?.environments.some((e) => e.summary) ? (
        <Breakdown shown={shown} hidden={hidden} partial={partial} />
      ) : (
        <p className="text-sm text-muted-foreground">
          {shown?.environments.find((e) => e.error)?.error ?? gt`Waiting for cost data`}
        </p>
      )}
    </div>
  );
}
