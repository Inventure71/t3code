import type { Reading } from "../../workspaceObservations";

export const hour = 3600000;
const tolerance = 2000;
export type Period = {
  start: number;
  end: number;
  reset: number | null;
  points: Reading[];
  rolling: boolean;
  anchored: boolean;
};

// An unused allowance may report "now + window" on every probe. Those are
// observations of one idle state, not hundreds of separate reset periods.
function moving(p: Reading, length: number | undefined) {
  return (
    !!length && p.left === 100 && p.reset !== null && Math.abs(p.reset - p.time - length) <= 60000
  );
}

export function quotaPeriods(current: Reading, history: readonly Reading[]): Period[] {
  const groups: Period[] = [];
  const byReset = new Map<number, Period>();
  const points = history
    .filter(
      (p) =>
        p.series === current.series &&
        p.time < current.time &&
        Number.isFinite(p.time) &&
        Number.isFinite(p.left) &&
        p.left >= 0 &&
        p.left <= 100 &&
        (p.reset === null || (Number.isFinite(p.reset) && p.reset > p.time)),
    )
    .sort((a, b) => b.time - a.time);
  let previous: Period | undefined;
  for (const p of [current, ...points]) {
    const length = p.duration ?? current.duration;
    const rolling = moving(p, length);
    const reset = p.reset;
    const anchored =
      !rolling && reset !== null && !!length && reset > p.time && reset - p.time <= length + 60000;
    let group: Period | undefined;
    if (reset !== null) {
      // Keep a fixed anchor. Two simultaneously reported accounts can have
      // very similar reset times even within a single provider slot.
      const bucket = Math.floor(reset / tolerance);
      for (const index of [bucket, bucket - 1, bucket + 1]) {
        const match = byReset.get(index);
        if (
          match &&
          Math.abs(match.reset! - reset) <= tolerance &&
          (!match.anchored || p.time >= match.start - 60000)
        ) {
          group = match;
          break;
        }
      }
    }
    if (
      !group &&
      previous &&
      ((rolling && previous.rolling) ||
        (reset === null &&
          previous.reset === null &&
          previous.points.at(-1)!.time - p.time < (length ?? 24 * hour)))
    ) {
      group = previous;
    }
    if (!group) {
      group = {
        start: anchored ? Math.min(p.time, reset! - length!) : p.time,
        end: !rolling && reset && reset > p.time ? reset : p.time,
        reset,
        points: [],
        rolling,
        anchored,
      };
      groups.push(group);
      if (reset !== null) byReset.set(Math.floor(reset / tolerance), group);
    }
    previous = group;
    if (group.points.at(-1)?.time === p.time) continue;
    group.start = Math.min(group.start, p.time);
    group.points.push(p);
  }
  for (const g of groups) {
    g.points.reverse();
    if (g.start === g.end) g.start -= hour;
  }
  return groups;
}

export function forecast(current: Reading, history: readonly Reading[], now: number) {
  const periods = quotaPeriods(current, history);
  const cycle = periods[0]!;
  // Compare the short-window pace with a week of observed activity. Gaps,
  // recoveries and time in other cycles must not count as consumption.
  let observed = 0,
    spent = 0;
  if ((current.duration ?? 0) < 24 * hour) {
    for (const period of periods) {
      for (let i = period.points.length - 1; i > 0; i--) {
        const a = period.points[i - 1]!,
          b = period.points[i]!;
        if (a.time < current.time - 168 * hour) break;
        const dt = b.time - a.time;
        if (dt > hour || b.left > a.left) continue;
        observed += dt;
        spent += a.left - b.left;
      }
    }
  }
  const typical = observed >= hour * 2 ? (spent * hour) / observed : null;
  const points = cycle.points;
  const lastUnknown =
    current.reset === null
      ? -Infinity
      : history.reduce(
          (latest, p) =>
            p.series === current.series && p.reset === null && p.time < current.time
              ? Math.max(latest, p.time)
              : latest,
          -Infinity,
        );
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    if (b.left > a.left || b.time - a.time > hour || a.time < lastUnknown) start = i;
  }
  const recent = points.slice(start).filter((p) => current.time - p.time <= hour / 2);
  const first = recent[0]!;
  const span = current.time - first.time;
  const reset = current.reset;
  const stale =
    current.time < now - hour / 4 || current.time > now + 60000 || (reset !== null && reset <= now);
  const recentRate =
    span >= hour / 12 && recent.length >= 3 ? ((first.left - current.left) * hour) / span : null;
  const elapsed = current.time - cycle.start;
  const periodRate =
    cycle.anchored && elapsed >= hour / 12 && !cycle.rolling
      ? ((100 - current.left) * hour) / elapsed
      : null;
  // A five-minute burst is a poor predictor of an entire week. A cumulative
  // percentage and a known start are enough even after the app was asleep.
  const preferPeriod =
    periodRate !== null &&
    (cycle.end - cycle.start >= 24 * hour || recentRate === null || recentRate === 0);
  const basis = preferPeriod ? "period" : "recent";
  const rate = stale ? null : preferPeriod ? periodRate : recentRate;
  const empty = stale
    ? null
    : current.left === 0
      ? now
      : rate
        ? current.time + (current.left * hour) / rate
        : null;
  const sustainable =
    reset && reset > now && !stale && !cycle.rolling ? (current.left * hour) / (reset - now) : null;
  const risk = empty !== null && (reset === null || empty < reset);
  const headroom =
    rate && reset && !risk
      ? Math.max(0, current.left - (rate * (reset - current.time)) / hour)
      : null;
  return {
    periods,
    recent,
    typical,
    basis,
    rate,
    empty,
    sustainable,
    risk,
    headroom,
    stale,
    low: preferPeriod
      ? elapsed < Math.min(6 * hour, (cycle.end - cycle.start) / 10) || current.left > 98
      : span < hour / 4 || recent.length < 5 || first.left - current.left < 2,
  };
}
