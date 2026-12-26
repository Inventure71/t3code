import { useState } from "react";
import type { UsageView } from "../../state/usage";
import {
  enumerateDays,
  enumerateHourStarts,
  formatDayShort,
  formatHourShort,
  formatUsd,
  formatTokens,
} from "@t3tools/shared/usageFormat";
import { useGT } from "gt-react";
import { ChartColumnIcon, CoinsIcon, DatabaseIcon, LayersIcon } from "lucide-react";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { PROVIDER_PRESENTATION } from "./usageProviders";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";

const tones = [
  "bg-primary",
  "bg-info-foreground",
  "bg-success-foreground",
  "bg-warning-foreground",
  "bg-foreground/60",
];
export function ForecastSpend({ shown }: { shown: NonNullable<UsageView["shown"]> }) {
  const gt = useGT();
  const [picked, setPicked] = useState<string | null>(null);
  const { window: w, merged: m } = shown;
  const hourly = w.sinceTime && w.untilTime;
  const slots = hourly
    ? enumerateHourStarts(w.sinceTime!, w.untilTime!)
    : enumerateDays(w.sinceDay, w.untilDay);
  const values = new Map<string, (typeof m.daily)[number] | (typeof m.hourly)[number]>();
  if (hourly) {
    for (const h of m.hourly) values.set(h.hourStart, h);
  } else for (const d of m.daily) values.set(d.day, d);
  const selected = picked && slots.includes(picked) ? values.get(picked) : undefined;
  const metrics = [
    [
      gt`Estimated cost`,
      m.costQuality.unpricedShare === 1 ? gt`Unpriced` : formatUsd(m.costUsd),
      CoinsIcon,
    ],
    [gt`Tokens`, formatTokens(m.totalTokens), LayersIcon],
    [gt`Cache savings`, formatUsd(m.costQuality.cacheSavingsUsd), DatabaseIcon],
  ] as const;
  const peak = Math.max(0, ...slots.map((s) => values.get(s)?.costUsd ?? 0));
  const providers = m.providers
    .filter((p) => p.costUsd > 0)
    .toSorted((a, b) => b.costUsd - a.costUsd);
  const label = (s: string) => (hourly ? formatHourShort(s, w.timeZone) : formatDayShort(s));
  return (
    <section className="space-y-4 rounded-xl border bg-card/40 p-4">
      <div className="grid grid-cols-3 divide-x">
        {metrics.map(([title, value, Icon]) => (
          <div key={title} className="min-w-0 px-3 first:ps-0">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Icon className="size-3.5 shrink-0 text-primary" />
              {title}
            </span>
            <div className="mt-1 text-base font-semibold tabular-nums @md:text-xl">{value}</div>
          </div>
        ))}
      </div>
      {peak > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <h3 className="me-auto flex items-center gap-1.5 font-medium">
              <ChartColumnIcon className="size-4" />
              {hourly ? gt`Hourly spend` : gt`Daily spend`}
            </h3>
            {providers.map(({ provider }, i) => (
              <span key={provider} className="flex items-center gap-1.5">
                <span className={"size-2 rounded-full " + tones[i % tones.length]} />
                <ProviderInstanceIcon
                  driverKind={PROVIDER_PRESENTATION[provider].driverKind}
                  displayName={PROVIDER_PRESENTATION[provider].label}
                  showBadge={false}
                  size="compact"
                />
                {PROVIDER_PRESENTATION[provider].label}
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <div className="flex h-28 flex-col justify-between text-3xs text-muted-foreground tabular-nums">
              <span>{formatUsd(peak)}</span>
              <span>{formatUsd(peak / 2)}</span>
              <span>{formatUsd(0)}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative flex h-28 border-y border-border/60">
                <span className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed" />
                {slots.map((s) => {
                  const cell = values.get(s);
                  const cost = cell?.costUsd ?? 0;
                  return (
                    <SharedTooltipTrigger
                      key={s}
                      label={
                        <span className="block space-y-1 tabular-nums">
                          <strong>
                            {label(s)} · {formatUsd(cost)}
                          </strong>
                          {providers.map(({ provider }) => {
                            const amount = cell?.byProvider.get(provider)?.costUsd;
                            return amount ? (
                              <span key={provider} className="block">
                                {PROVIDER_PRESENTATION[provider].label} · {formatUsd(amount)}
                              </span>
                            ) : null;
                          })}
                        </span>
                      }
                      render={
                        <button
                          type="button"
                          aria-pressed={picked === s}
                          onClick={() => setPicked(picked === s ? null : s)}
                          className="relative flex min-w-0 flex-1 cursor-pointer flex-col-reverse items-center hover:bg-muted-foreground/10 aria-pressed:bg-primary/15 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          aria-label={label(s) + " " + formatUsd(cost)}
                        />
                      }
                    >
                      {providers.map(({ provider }, i) => {
                        const amount = cell?.byProvider.get(provider)?.costUsd;
                        return amount ? (
                          <span
                            key={provider}
                            className={"w-4/5 max-w-12 rounded-xs " + tones[i % tones.length]}
                            style={{ height: (amount / peak) * 100 + "%" }}
                          />
                        ) : null;
                      })}
                    </SharedTooltipTrigger>
                  );
                })}
              </div>
              <div className="mt-1.5 flex justify-between text-3xs text-muted-foreground">
                {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                  <span key={f}>{label(slots[Math.round(f * (slots.length - 1))]!)}</span>
                ))}
              </div>
            </div>
          </div>
          {picked && slots.includes(picked) && (
            <div
              className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-muted-foreground"
              aria-live="polite"
            >
              <strong className="text-foreground">
                {label(picked)} · {formatUsd(selected?.costUsd ?? 0)}
              </strong>
              {providers.map(({ provider }) => {
                const amount = selected?.byProvider.get(provider)?.costUsd;
                return amount ? (
                  <span key={provider}>
                    {PROVIDER_PRESENTATION[provider].label} · {formatUsd(amount)}
                  </span>
                ) : null;
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
