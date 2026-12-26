import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";
import * as Schema from "effect/Schema";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { dayMs, type Reading } from "../../workspaceObservations";
import { quotaPeriods, type Period } from "./forecast";
import { QuotaChart } from "./QuotaChart";

const snapshot = Schema.Array(Schema.Tuple([Schema.Number, Schema.Number, Schema.Number]));
function loadPeriods(data: unknown) {
  const now = Date.now();
  const cutoff = now - dayMs * 91;
  const rows: Reading[] = [];
  for (const [t, r, used] of Schema.decodeUnknownSync(snapshot)(data)) {
    if (t * 1000 < cutoff || r <= t || r - t > 604860 || used < 0 || used > 100) continue;
    rows.push({
      kind: "limit",
      series: "archive",
      id: t + "-" + r,
      time: t * 1000,
      reset: r * 1000,
      duration: 7 * dayMs,
      left: 100 - used,
    });
  }
  // No account identity in the local counters. Do not mix these with a
  // signed-in account or use any archived point for forward estimates.
  const latest = rows.pop();
  const periods = latest
    ? quotaPeriods(latest, rows)
        .filter((p) => p.anchored)
        .sort((a, b) => b.end - a.end)
    : [];
  return {
    periods,
    initialIndex: Math.max(
      0,
      periods.findIndex((p) => p.end <= now),
    ),
  };
}

export function QuotaArchive({ ids }: { ids: ReadonlySet<EnvironmentId> | null }) {
  const env = useAtomValue(localEnvironmentIdAtom);
  const enabled =
    !!env &&
    (!ids || ids.has(env)) &&
    document.querySelector<HTMLMetaElement>('meta[name="forecast-quota"]')?.content === env;
  const [archive, setArchive] = useState<{ periods: Period[]; initialIndex: number } | null>({
    periods: [],
    initialIndex: 0,
  });
  const gt = useGT();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- load the private desktop snapshot only for its local environment
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch("/forecast-quota.json", { signal: controller.signal })
      .then((r) => r.json())
      .then(loadPeriods)
      .then((rows) => {
        if (!controller.signal.aborted) setArchive(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setArchive(null);
      });
    return () => controller.abort();
  }, [enabled]);
  if (!enabled || archive?.periods.length === 0) return null;
  if (!archive)
    return <p className="text-sm text-destructive">{gt`Local history is unavailable.`}</p>;
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">{gt`Codex · Weekly archive`}</h3>
      <p className="text-xs text-muted-foreground">{gt`Local Codex reports omit account names. Each reset is shown separately and excluded from forecasts.`}</p>
      <QuotaChart
        periods={archive.periods}
        initialIndex={archive.initialIndex}
        rate={null}
        archive
      />
    </section>
  );
}
