import { useId } from "react";
import {
  ActivityIcon,
  Clock3Icon,
  LayersIcon,
  UsersIcon,
  TimerIcon,
  TriangleAlertIcon,
  ChartNoAxesCombinedIcon,
  HourglassIcon,
  ChevronRightIcon,
} from "lucide-react";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import * as Schema from "effect/Schema";

import {
  collectLimitAccounts,
  collectHttpQuotaSources,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
} from "@t3tools/shared/usageLimits";
import { PROVIDER_DISPLAY_NAMES, type ServerProviderUsageWindow } from "@t3tools/contracts";
import { useEffect, useState } from "react";
import { useGT } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { environmentPresentations } from "../../state/presentation";
import { record, useSamples, type Reading } from "../../workspaceObservations";
import { forecast } from "./forecast";

type Sources = Parameters<typeof collectLimitAccounts>[0];
function identity(a: LimitAccount) {
  return JSON.stringify([a.driver, a.key, a.email, a.limits.credentialFingerprint]);
}
function limits(sources: Sources, accounts = collectLimitAccounts(sources)) {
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
      return { name, key, window: w, label: w.label, sample };
    });
  }
  return [
    ...accounts.flatMap((a) =>
      readings(
        [
          ...new Set([
            a.displayName ?? PROVIDER_DISPLAY_NAMES[a.driver] ?? a.driver,
            a.email ?? a.sourceLabel ?? a.environments.map((e) => e.label).join(", "),
          ]),
        ]
          .filter(Boolean)
          .join(" · "),
        identity(a),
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
type Report = { now: number } & ReturnType<typeof limits>[number] & ReturnType<typeof forecast>;
function Trend({ report }: { report: Report }) {
  const gt = useGT();
  const id = useId();
  const {
    recent,
    rate,
    sample: { time, reset, left },
    empty,
    risk,
  } = report;
  if (rate === null) return null;
  const first = recent[0]!.time;
  const span = time - first;
  const horizon = Math.min(reset ?? Infinity, empty ?? Infinity, time + Math.max(span, 3600000));
  const remaining = Math.max(0, left - (rate * (horizon - time)) / 3600000);
  const high = Math.min(100, recent[0]!.left + 3);
  const low = Math.max(0, remaining - 3);
  const y = (n: number) => 6 + (48 * (high - n)) / (high - low);
  const path = recent
    .map((r, i) => (i ? "L" : "M") + ((r.time - first) * 146) / span + " " + y(r.left))
    .join(" ");
  const clock = (t: number) =>
    new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return (
    <div className="space-y-1">
      <div className="flex items-stretch gap-2 text-3xs text-muted-foreground">
        <div className="flex flex-col justify-between tabular-nums">
          <span>{Math.ceil(high)}%</span>
          <span>{Math.floor(low)}%</span>
        </div>
        <svg
          viewBox="0 0 300 60"
          aria-hidden="true"
          preserveAspectRatio="none"
          className="h-16 min-w-0 flex-1 text-info-foreground"
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".32" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <path
            d="M0 6H300M0 30H300M0 54H300"
            stroke="currentColor"
            opacity=".14"
            strokeDasharray="3 3"
          />
          <path d={path + " L146 60H0Z"} fill={"url(#" + id + ")"} />
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
          <path d="M146 0V60" stroke="currentColor" opacity=".45" />
          <line
            x1="146"
            y1={y(left)}
            x2="300"
            y2={y(remaining)}
            className={risk ? "text-warning-foreground" : "text-success-foreground"}
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray="5 3"
            vectorEffect="non-scaling-stroke"
          />
          <circle cx="146" cy={y(left)} r="3" fill="currentColor" />
        </svg>
      </div>
      <div className="ms-8 flex justify-between text-3xs tabular-nums text-muted-foreground">
        <span>{clock(first)}</span>
        <span>{clock(time)}</span>
        <span>{gt`Est. ${{ time: clock(horizon) }}`}</span>
      </div>
    </div>
  );
}

function Gauge({ left, muted = false }: { left: number; muted?: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-muted-foreground/15">
      <div
        className={
          muted
            ? "h-full bg-muted-foreground"
            : left < 15
              ? "h-full bg-destructive"
              : left < 35
                ? "h-full bg-warning-foreground"
                : "h-full bg-success-foreground"
        }
        style={{ width: left + "%" }}
      />
    </div>
  );
}
function PooledReading({ members, left }: { members: Report[]; left: number }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const gt = useGT();
  const selected =
    members.find((r) => r.sample.series === chosen) ??
    members.filter((r) => r.risk).sort((a, b) => a.empty! - b.empty!)[0] ??
    members.find((r) => r.rate !== null) ??
    members[0]!;
  return (
    <>
      <Gauge left={left} muted={members.some((r) => r.stale)} />
      <div className="space-y-0.5">
        {members.map((m) => {
          const active = m === selected;
          return (
            <button
              key={m.sample.series}
              type="button"
              aria-pressed={active}
              onClick={() => setChosen(m.sample.series)}
              className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_26%_3rem] items-center gap-1.5 rounded-md px-2 py-1.5 text-start text-xs hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
            >
              {m.stale ? (
                <Clock3Icon className="size-3.5" aria-label={gt`Reading out of date`} />
              ) : m.risk ? (
                <TriangleAlertIcon
                  aria-label={gt`Limit at risk`}
                  className="size-3.5 text-warning-foreground"
                />
              ) : (
                <ChevronRightIcon className={active ? "size-3.5" : "size-3.5 opacity-30"} />
              )}
              <span className="truncate">{m.name}</span>
              <Gauge left={m.sample.left} muted={m.stale} />
              <span className="text-end tabular-nums">{decimal(m.sample.left)}%</span>
            </button>
          );
        })}
      </div>
      <AccountReading report={selected} pooled />
    </>
  );
}
function AccountReading({ report, pooled = false }: { report: Report; pooled?: boolean }) {
  const gt = useGT();
  const {
    sample: { left, reset, time },
    stale,
    rate,
    typical,
    low,
    sustainable,
    headroom,
    risk,
    empty,
  } = report;
  const now = report.now;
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
  const Icon = risk ? TriangleAlertIcon : rate === null ? HourglassIcon : ActivityIcon;
  return (
    <div className="min-w-0 space-y-2.5">
      {!pooled && <Gauge left={left} muted={stale} />}
      <div
        className={
          "flex items-center gap-1.5 text-sm font-medium " + (risk ? "text-warning-foreground" : "")
        }
      >
        <Icon className="size-4 shrink-0" />
        {message}
      </div>
      <Trend report={report} />
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground">
        {rate === null && !stale && left > 0 && (
          <div>{gt`Needs three readings over at least five minutes.`}</div>
        )}
        {rate !== null && (
          <div className="flex flex-wrap gap-x-2">
            <span>{gt`Recent ${{ rate: decimal(rate) }}%/h`}</span>
            {low && rate > 0 && <span>{gt`Low confidence`}</span>}
            {typical !== null && <span>{gt`7-day pace ${{ pace: decimal(typical) }}%/h`}</span>}
          </div>
        )}
        {sustainable !== null && (
          <div>{gt`Sustainable until reset · ${{ pace: decimal(sustainable) }}%/h`}</div>
        )}
        {risk && reset && (
          <div>{gt`Possible wait · ${{ wait: duration(reset - Math.max(now, empty!)) }}`}</div>
        )}
        <div className="flex items-center gap-1.5">
          <Clock3Icon className="size-3" />
          {reset ? gt`Resets ${{ when: stamp(reset) }}` : gt`Reset unknown`}
        </div>
        <div className="text-2xs">{gt`Checked ${{ when: stamp(time) }}`}</div>
      </div>
    </div>
  );
}

export function QuotaForecast({ sources }: { sources: Sources }) {
  const gt = useGT();
  const { rows, error } = useSamples("limit");
  const [grouped, setGrouped] = useLocalStorage("t3code:forecast-grouped", true, Schema.Boolean);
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
  const accounts = collectLimitAccounts(sources);
  const reports = limits(sources, accounts).map((w) => ({
    ...w,
    now,
    ...forecast(w.sample, history.get(w.sample.series) ?? [], now),
  }));
  const bySeries = new Map(reports.map((r) => [r.sample.series, r]));

  const pools = grouped
    ? collectLimitPools(accounts, now)
    : accounts.flatMap((a) => collectLimitPools([a], now));
  const cards: {
    title: string;
    driver: LimitAccount["driver"] | undefined;
    count: number;
    windows: { label: string; left: number; members: Report[] }[];
  }[] = pools.map((pool) => {
    const title = PROVIDER_DISPLAY_NAMES[pool.driver] ?? String(pool.driver);
    const windows = displayLimitWindows(pool)
      .map((w) => {
        const members = w.members.flatMap((m) => {
          const r = bySeries.get(JSON.stringify([identity(m.account), m.window.id]));
          if (!r) return [];
          bySeries.delete(r.sample.series);
          return m.window.usedPercent === 100 && r.sample.left > 0
            ? [
                {
                  ...r,
                  sample: {
                    ...r.sample,
                    left: 0,
                    reset: m.window.resetsAt ? Date.parse(m.window.resetsAt) : null,
                  },
                  rate: null,
                  sustainable: null,
                  risk: true,
                  empty: now,
                },
              ]
            : [r];
        });
        return { label: w.label, left: w.remainingPercent, members };
      })
      .filter((w) => w.members.length);
    return { title, driver: pool.driver, windows, count: pool.accounts.length };
  });
  for (const r of bySeries.values())
    if (!accounts.some((a) => identity(a) === r.key))
      cards.push({
        title: r.name,
        driver: undefined,
        windows: [{ label: r.label, left: r.sample.left, members: [r] }],
        count: 1,
      });
  const first = cards
    .flatMap((c) => c.windows.flatMap((w) => w.members))
    .filter((r) => r.risk && !r.stale)
    .sort((a, b) => a.empty! - b.empty!)[0];
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <ChartNoAxesCombinedIcon className="size-4 text-primary" />
          {gt`Subscription forecast`}
        </h2>
        <ToggleGroup
          variant="segmented"
          aria-label={gt`Group limits by`}
          value={[grouped ? "provider" : "account"]}
          onValueChange={(v) => {
            if (v[0]) setGrouped(v[0] === "provider");
          }}
        >
          <Toggle value="provider">
            <LayersIcon />
            {gt`Providers`}
          </Toggle>
          <Toggle value="account">
            <UsersIcon />
            {gt`Accounts`}
          </Toggle>
        </ToggleGroup>
      </div>
      {error && <p className="text-sm text-destructive">{gt`Local history is unavailable.`}</p>}
      {!reports.length && (
        <p className="text-sm text-muted-foreground">{gt`No subscription limits reported for these providers.`}</p>
      )}
      <div className="grid gap-3 @3xl:grid-cols-2">
        {cards.map(({ title, driver, count, windows }) => {
          const one = windows[0]?.members[0];
          if (!one) return null;
          return (
            <article
              key={one.sample.series}
              className={
                "min-w-0 overflow-hidden rounded-xl border bg-card/40 " +
                (windows.length > 1 || cards.length === 1 ? "@3xl:col-span-2" : "")
              }
            >
              <header className="flex items-center gap-2.5 border-b bg-muted/30 px-4 py-3">
                {driver ? (
                  <ProviderInstanceIcon
                    driverKind={driver}
                    displayName={title}
                    showBadge={false}
                    iconClassName="size-5"
                  />
                ) : (
                  <LayersIcon className="size-5" />
                )}
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold">{title}</h3>
                  {count === 1 && one.name !== title && (
                    <div className="truncate text-xs text-muted-foreground">{one.name}</div>
                  )}
                </div>
                {count > 1 && (
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">{gt`${{ count }} accounts`}</span>
                )}
                {first && windows.some((w) => w.members.includes(first)) && (
                  <span className="ms-auto flex items-center gap-1 text-xs text-warning-foreground">
                    <TimerIcon className="size-3.5" />
                    {gt`First projected limit`}
                  </span>
                )}
              </header>
              <div className={"grid gap-4 p-4 " + (windows.length > 1 ? "@3xl:grid-cols-2" : "")}>
                {windows.map(({ label, left, members }) => {
                  const multi = members.length > 1;
                  const lead = members[0]!;
                  return (
                    <div key={members[0]!.sample.series} className="min-w-0 space-y-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-medium">{label}</span>
                        <span className="text-xs text-muted-foreground">
                          <strong className="text-xl font-semibold text-foreground tabular-nums">
                            {decimal(left)}%
                          </strong>{" "}
                          {gt`left`}
                        </span>
                      </div>
                      {multi ? (
                        <PooledReading members={members} left={left} />
                      ) : (
                        <AccountReading report={lead} />
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>
      {cards.some((c) => c.count > 1) && (
        <p className="text-xs text-muted-foreground">{gt`Combined limits use plan capacity when known and equal weights otherwise. Each account resets separately.`}</p>
      )}
      {reports.some((r) => r.rate !== null) && (
        <p className="text-xs text-muted-foreground">{gt`Solid lines show reported quota. Dashed lines project recent usage until the next hour, reset or exhaustion.`}</p>
      )}
    </section>
  );
}
