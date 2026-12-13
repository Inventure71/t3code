import { collectLimitAccounts, collectHttpQuotaSources } from "@t3tools/shared/usageLimits";
import { PROVIDER_DISPLAY_NAMES, type ServerProviderUsageWindow } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { environmentPresentations } from "../../state/presentation";
import { record, useSamples, type Reading } from "../../workspaceObservations";
import { forecast } from "./forecast";

type Sources = Parameters<typeof collectLimitAccounts>[0];
function limits(sources: Sources) {
  function readings(
    name: string,
    key: string,
    checked: string,
    windows: readonly ServerProviderUsageWindow[],
  ) {
    const time = Date.parse(checked);
    return windows.map((w) => {
      const series = JSON.stringify([key, w.id]);
      const sample: Reading = {
        kind: "limit",
        id: JSON.stringify(["limit", series, time]),
        series,
        time,
        left: 100 - w.usedPercent,
        reset: w.resetsAt ? Date.parse(w.resetsAt) : null,
      };
      return { name, label: w.label, sample };
    });
  }
  return [
    ...collectLimitAccounts(sources).flatMap((a) =>
      readings(
        [
          ...new Set([
            a.displayName ?? PROVIDER_DISPLAY_NAMES[a.driver] ?? a.driver,
            a.email ?? a.sourceLabel ?? a.environments.map((e) => e.label).join(", "),
          ]),
        ]
          .filter(Boolean)
          .join(" · "),
        JSON.stringify([a.driver, a.key, a.email, a.limits.credentialFingerprint]),
        a.limits.checkedAt,
        a.limits.windows,
      ),
    ),
    ...collectHttpQuotaSources(sources).flatMap(
      (s) =>
        s.quotaAccounts?.flatMap((a) =>
          readings(
            s.label + " · " + a.label,
            JSON.stringify([s.key, a.id]),
            s.checkedAt,
            a.windows,
          ),
        ) ?? [],
    ),
  ];
}

export function LimitObserver() {
  const sources = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const [last] = useState(() => new Map<string, number>());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- persist only fresh provider reports, never synthesize readings from wall-clock ticks
  useEffect(() => {
    const samples = limits(sources)
      .map((l) => l.sample)
      .filter((s) => {
        if ((last.get(s.series) ?? 0) >= s.time) return false;
        last.set(s.series, s.time);
        return true;
      });
    record(samples);
  }, [sources, last]);
  return null;
}
const stamp = (time: number) =>
  new Date(time).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
const decimal = (n: number) => Number(n.toFixed(2));
function duration(ms: number) {
  const minutes = Math.max(1, Math.round(ms / 60000));
  return minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}
export function QuotaForecast({ sources }: { sources: Sources }) {
  const gt = useGT();
  const { rows, error } = useSamples("limit");
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- invalidate old projections even if the provider stops reporting
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const history = new Map<string, Reading[]>();
  for (const row of rows) {
    const a = history.get(row.series) ?? [];
    a.push(row);
    history.set(row.series, a);
  }
  const windows = limits(sources)
    .map((w) => ({ ...w, ...forecast(w.sample, history.get(w.sample.series) ?? [], now) }))
    .sort((a, b) => (a.risk ? a.empty! : Infinity) - (b.risk ? b.empty! : Infinity));
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium">{gt`Subscription forecast`}</h2>
      {error && <p className="text-sm text-destructive">{gt`Local history is unavailable.`}</p>}
      {!windows.length && (
        <p className="text-sm text-muted-foreground">{gt`No subscription limits reported for these providers.`}</p>
      )}
      <div className={windows.length === 1 ? "grid gap-3" : "grid gap-3 @2xl:grid-cols-2"}>
        {windows.map(
          (
            {
              name,
              label,
              sample,
              recent,
              stale,
              rate,
              typical,
              sustainable,
              empty,
              risk,
              headroom,
              low,
            },
            index,
          ) => {
            const { left, reset, time, series } = sample;
            const message = stale
              ? gt`Reading out of date`
              : left === 0
                ? gt`Limit reached`
                : rate === null
                  ? gt`Learning your pace`
                  : rate === 0
                    ? gt`No recent change`
                    : risk
                      ? empty! <= now
                        ? gt`May be exhausted`
                        : gt`About ${{ remaining: duration(empty! - now) }} left`
                      : gt`${{ left: Math.round(headroom ?? 0) }}% left at reset`;
            const start = recent[0]!.time;
            const span = Math.max(1, time - start);
            const end = Math.min(time + span, reset ?? Infinity, empty ?? Infinity);
            const y = (n: number) => 3 + (100 - n) * 0.45;
            return (
              <div key={series} className="space-y-2 rounded-xl border p-4">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate">{name}</span>
                  <span className="shrink-0">{label}</span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <strong className={risk ? "text-warning-foreground" : "text-foreground"}>
                    {message}
                  </strong>
                  <span className="text-sm tabular-nums">{gt`${{ remaining: decimal(left) }}% left`}</span>
                </div>
                {rate !== null && (
                  <svg
                    viewBox="0 0 300 52"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                    className="h-12 w-full text-primary"
                  >
                    <path d="M0 48H300 M150 2V48" stroke="currentColor" opacity=".22" />
                    <polyline
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      points={recent
                        .map((r) => [((r.time - start) * 150) / span, y(r.left)].join(","))
                        .join(" ")}
                    />
                    <line
                      x1="150"
                      y1={y(left)}
                      x2={150 + (150 * (end - time)) / span}
                      y2={y(left - (rate * (end - time)) / 3600000)}
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeDasharray="4 3"
                    />
                  </svg>
                )}
                <div className="space-y-1 text-xs text-muted-foreground">
                  {risk && index === 0 && (
                    <div className="text-warning-foreground">{gt`First projected limit`}</div>
                  )}
                  {rate === null && !stale && left > 0 && (
                    <div>{gt`Needs three readings over at least five minutes.`}</div>
                  )}
                  {rate !== null && (
                    <div>
                      {gt`Recent ${{ rate: decimal(rate) }}%/h`}
                      {low && rate > 0 ? " · " + gt`Low confidence` : ""}
                      {typical !== null
                        ? " · " + gt`7-day pace ${{ pace: decimal(typical) }}%/h`
                        : ""}
                    </div>
                  )}
                  {sustainable !== null && (
                    <div>{gt`Sustainable until reset · ${{ pace: decimal(sustainable) }}%/h`}</div>
                  )}
                  {risk && reset && (
                    <div>{gt`Possible wait · ${{ wait: duration(reset - Math.max(now, empty!)) }}`}</div>
                  )}
                  <div>
                    {reset ? gt`Resets ${{ when: stamp(reset) }}` : gt`Reset unknown`} ·{" "}
                    {gt`Checked ${{ when: stamp(time) }}`}
                  </div>
                </div>
              </div>
            );
          },
        )}
      </div>
      {windows.some((w) => w.rate !== null) && (
        <p className="text-xs text-muted-foreground">{gt`The dashed line projects the last 30 minutes of reported quota use. Each window is independent. Cost estimates below use separate data.`}</p>
      )}
    </section>
  );
}
