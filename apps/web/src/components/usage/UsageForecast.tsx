import * as Atom from "effect/reactivity/Atom";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { ForecastSpend } from "./ForecastSpend";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  BotIcon,
  FolderIcon,
  LaptopIcon,
  MessageSquareIcon,
  CircleHelpIcon,
  ChartPieIcon,
} from "lucide-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UsageProviderKind, UsageBucket } from "@t3tools/contracts/usage";
import { useAtomValue } from "@effect/atom-react";
import { formatUsd, formatTokens, formatPercent } from "@t3tools/shared/usageFormat";
import { isModelCostUnknown } from "@t3tools/shared/usageMerge";
import { parseThreadKey, threadKey, projectKey } from "@t3tools/client-runtime/state/entities";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { useState } from "react";
import { useTurnHistory, type Charge } from "../../workspaceObservations";
import { buildThreadRouteParams } from "../../threadRoutes";
import { environmentThreadShells } from "../../state/threads";
import { useProjects } from "../../state/entities";
import { mergeAnsweredUsage } from "@t3tools/client-runtime/state/usage-selection";
import type { UsageView } from "../../state/usage";
import { QuotaArchive } from "./QuotaArchive";
import { QuotaForecast } from "./QuotaForecast";
import { useLimitSources } from "./UsageLimits";
import { PROVIDER_PRESENTATION } from "./usageProviders";
import { Button } from "../ui/button";
import { Select, SelectTrigger, SelectValue, SelectItem, SelectPopup } from "../ui/select";

type Shown = NonNullable<UsageView["shown"]>;
type Entry = {
  provider?: UsageProviderKind;
  unmatched?: boolean;
  key?: string;
  name: string;
  cost: number;
  tokens?: number;
  thread?: string;
  unknown?: boolean;
};
type Group = "provider" | "model" | "device" | "project" | "thread" | "agent";
type Props = {
  ids: ReadonlySet<EnvironmentId> | null;
  hidden: ReadonlySet<UsageProviderKind>;
  shown: UsageView["shown"];
  partial: boolean;
};

const aliasesAtom = Atom.make(
  (get) =>
    new Map(
      [...get(environmentPresentations.presentationsAtom).keys()].map((id) => [
        id,
        get(serverEnvironment.settingsValueAtom(id))?.usageModelAliases,
      ]),
    ),
);
// Different source paths can report the same model and period. Allocate the observed tokens once.
function combineBuckets(buckets: readonly UsageBucket[]) {
  const cells = new Map<string, UsageBucket>();
  for (const b of buckets) {
    if (b.costSource === "unpriced") continue;
    const key = JSON.stringify([b.day, b.hourStart, b.provider, b.model]);
    const a = cells.get(key);
    if (!a) {
      cells.set(key, b);
      continue;
    }
    const x = a.categoryCostUsd,
      y = b.categoryCostUsd;
    const { categoryCostUsd: _, ...base } = a;
    cells.set(key, {
      ...base,
      costUsd: a.costUsd + b.costUsd,
      totals: {
        uncachedInputTokens: a.totals.uncachedInputTokens + b.totals.uncachedInputTokens,
        cachedInputTokens: a.totals.cachedInputTokens + b.totals.cachedInputTokens,
        cacheCreationTokens: a.totals.cacheCreationTokens + b.totals.cacheCreationTokens,
        outputTokens: a.totals.outputTokens + b.totals.outputTokens,
        reasoningTokens: a.totals.reasoningTokens + b.totals.reasoningTokens,
      },
      ...(x && y
        ? {
            categoryCostUsd: {
              input: x.input + y.input,
              output: x.output + y.output,
              cacheRead: x.cacheRead + y.cacheRead,
              cacheWrite: x.cacheWrite + y.cacheWrite,
            },
          }
        : {}),
    });
  }
  return cells.values();
}
function allocate(
  shown: Shown,
  turns: Charge[],
  hidden: Props["hidden"],
  aliases: ReadonlyMap<EnvironmentId, Readonly<Record<string, string>> | undefined>,
) {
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
    const env = parseThreadKey(t.thread).environmentId;
    const names = aliases.get(env);
    let model = t.model;
    if (names && Object.hasOwn(names, model)) {
      const seen = new Set<string>();
      while (Object.hasOwn(names, model)) {
        if (seen.has(model)) {
          model = t.model;
          break;
        }
        seen.add(model);
        model = names[model]!;
      }
    }
    const key = JSON.stringify([env, t.provider, model, date]);
    const list = cells.get(key) ?? [];
    list.push(t);
    cells.set(key, list);
  }
  const totals = new Map<string, number>();
  for (const env of environments) {
    for (const b of combineBuckets(env.summary?.buckets ?? [])) {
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
  const { rows, error } = useTurnHistory(
    group === "project" || group === "thread" || group === "agent",
  );
  const shells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const projects = useProjects();
  const observed = group === "project" || group === "thread" || group === "agent";
  const duplicate = merged.duplicateSources.length > 0 || merged.contractMismatches.length > 0;
  const aliases = useAtomValue(aliasesAtom);
  const entries: Entry[] = [];
  let missing = 0,
    unmatched = 0;
  const RowIcon =
    group === "device"
      ? LaptopIcon
      : group === "project"
        ? FolderIcon
        : group === "thread"
          ? MessageSquareIcon
          : BotIcon;
  if (group === "model")
    for (const m of merged.models)
      entries.push({
        name: m.model,
        provider: m.provider,
        key: JSON.stringify([m.provider, m.model]),
        cost: m.costUsd,
        tokens: m.totalTokens,
        unknown: isModelCostUnknown(m),
      });
  if (group === "provider")
    for (const p of merged.providers)
      entries.push({
        name: PROVIDER_PRESENTATION[p.provider].label,
        provider: p.provider,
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
        key: e.environmentId,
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
    for (const [key, cost] of allocate(shown, rows, hidden, aliases)) {
      let id = key;
      let shell = index.get(id);
      if (!shell) {
        missing += cost;
        continue;
      }
      if (cost <= 0) continue;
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
    for (const [key, e] of totals) entries.push({ ...e, key });
    const rest = merged.costUsd - entries.reduce((sum, e) => sum + e.cost, 0);
    unmatched = Math.max(0, rest);
    if (rest > 0.001) entries.push({ name: gt`Unattributed`, cost: rest, unmatched: true });
  }
  const sorted = entries.toSorted(
    (a, b) => Number(!!a.unmatched) - Number(!!b.unmatched) || b.cost - a.cost,
  );
  const covered = merged.costUsd ? Math.max(0, 1 - unmatched / merged.costUsd) : 0;
  return (
    <div className="space-y-5">
      <ForecastSpend shown={shown} />
      <section className="space-y-3 rounded-xl border bg-card/40 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="me-auto flex items-center gap-2 text-sm font-semibold">
            <ChartPieIcon className="size-4 text-primary" />
            {gt`Cost breakdown`}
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
          {gt`${{ cached: formatTokens(merged.cachedInputTokens) }} cached tokens`}
          {partial && " · " + gt`Partial data`}
          {merged.costQuality.unpricedShare > 0 &&
            " · " + gt`${{ share: formatPercent(merged.costQuality.unpricedShare) }} unpriced`}
        </div>
        {duplicate && (observed || group === "device") ? (
          <p className="text-sm">{gt`Select a single compatible device to avoid counting shared sources twice.`}</p>
        ) : (
          observed && (
            <div className="flex items-center gap-3 rounded-lg bg-muted/40 p-3 text-xs">
              <svg
                viewBox="0 0 42 42"
                className="size-11 shrink-0 -rotate-90 text-success-foreground"
                aria-hidden="true"
              >
                <circle
                  cx="21"
                  cy="21"
                  r="17"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="5"
                  className="text-muted-foreground/20"
                />
                <circle
                  cx="21"
                  cy="21"
                  r="17"
                  pathLength="100"
                  strokeDasharray={100 * covered + " 100"}
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
              </svg>
              <div className="space-y-1">
                <strong>{gt`${{ share: formatPercent(covered) }} matched to threads`}</strong>
                <p className="text-muted-foreground">
                  {error
                    ? gt`Local history is unavailable.`
                    : gt`Estimated from completed turns by device, model and time. External sessions and missing turn data can leave costs unmatched.`}
                </p>
                {unmatched > 0.001 && (
                  <p className="text-muted-foreground">
                    {gt`${{ amount: formatUsd(Math.max(0, unmatched - missing)) }} without matching usage`}
                    {missing > 0.001 &&
                      " · " + gt`${{ amount: formatUsd(missing) }} in unavailable threads`}
                  </p>
                )}
              </div>
            </div>
          )
        )}
        <div className="divide-y">
          {sorted.slice(0, more ? undefined : 10).map((e) => {
            const share = merged.costUsd ? e.cost / merged.costUsd : 0;
            return (
              <div key={e.key ?? e.thread ?? e.name} className="space-y-1.5 py-2 text-sm">
                <div className="flex items-center gap-2">
                  {e.provider ? (
                    <ProviderInstanceIcon
                      driverKind={PROVIDER_PRESENTATION[e.provider].driverKind}
                      displayName={PROVIDER_PRESENTATION[e.provider].label}
                      showBadge={false}
                      size="compact"
                    />
                  ) : e.unmatched ? (
                    <CircleHelpIcon className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <RowIcon className="size-4 shrink-0 text-primary" />
                  )}
                  <div className="me-auto min-w-0 truncate">
                    {e.thread ? (
                      <button
                        type="button"
                        className="max-w-full truncate hover:underline"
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
                  <span className="tabular-nums">
                    {e.unknown ? gt`Unpriced` : formatUsd(e.cost)}
                  </span>
                  <span className="w-14 text-end text-xs text-muted-foreground">
                    {e.unknown ? "" : formatPercent(share)}
                  </span>
                </div>
                <div className="ms-6 h-2 overflow-hidden rounded-full bg-muted-foreground/10">
                  <div
                    className={
                      e.unmatched
                        ? "h-full bg-muted-foreground/60"
                        : "h-full rounded-full bg-primary"
                    }
                    style={{ width: 100 * share + "%" }}
                  />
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
    </div>
  );
}
export function UsageForecast({ ids, hidden, shown, partial }: Props) {
  const gt = useGT();
  const sources = useLimitSources(ids, hidden);
  return (
    <div className="@container space-y-7">
      <QuotaForecast sources={sources} />
      {!hidden.has("codex") && <QuotaArchive ids={ids} />}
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
