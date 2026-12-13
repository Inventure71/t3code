import type { Reading } from "../../workspaceObservations";

const hour = 3600000;
export function forecast(current: Reading, history: readonly Reading[], now: number) {
  const points = [
    ...history.filter(
      (p) =>
        p.series === current.series &&
        p.time < current.time &&
        p.time >= current.time - 7 * 24 * hour,
    ),
    current,
  ].sort((a, b) => a.time - b.time);
  let start = 0,
    elapsed = 0,
    spent = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const dt = b.time - a.time;
    if (a.reset !== b.reset || b.left > a.left || dt > hour || dt <= 0) {
      start = i;
      continue;
    }
    elapsed += dt;
    spent += a.left - b.left;
  }
  const recent = points.slice(start).filter((p) => current.time - p.time <= hour / 2);
  const first = recent[0]!;
  const span = current.time - first.time;
  const stale =
    current.time < now - hour / 4 ||
    current.time > now + 60000 ||
    !!(current.reset && current.reset <= now);
  const rate =
    stale || span < hour / 12 || recent.length < 3
      ? null
      : ((first.left - current.left) * hour) / span;
  const typical = elapsed >= hour * 2 ? (spent * hour) / elapsed : null;
  const empty = stale
    ? null
    : current.left === 0
      ? now
      : rate
        ? current.time + (current.left * hour) / rate
        : null;
  const reset = current.reset;
  const sustainable = reset && reset > now && !stale ? (current.left * hour) / (reset - now) : null;
  const risk = empty !== null && (!reset || empty < reset);
  const headroom =
    rate && reset && !risk
      ? Math.max(0, current.left - (rate * (reset - current.time)) / hour)
      : null;
  return {
    recent,
    rate,
    typical,
    empty,
    sustainable,
    risk,
    headroom,
    stale,
    low: span < hour / 4 || recent.length < 5 || first.left - current.left < 2,
  };
}
