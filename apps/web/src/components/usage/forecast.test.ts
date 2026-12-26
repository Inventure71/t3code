import { expect, it } from "vite-plus/test";
import { forecast } from "./forecast";
const minute = 60000;
const now = 360 * minute;
function sample(before: number, left: number, reset: number | null = now + 120 * minute) {
  return {
    kind: "limit" as const,
    id: String(before),
    time: now - before * minute,
    series: "account-a",
    left,
    reset,
  };
}
it("projects depletion only from distinct, recent readings for one window", () => {
  const current = sample(0, 20);
  const before = sample(30, 30);
  const history = [before, sample(15, 25)];
  expect(forecast(current, [...history, current], now)).toMatchObject({
    rate: 20,
    risk: true,
    empty: now + 60 * minute,
    sustainable: 10,
  });
  for (const invalid of [
    [before, current],
    [before, { ...sample(15, 25), series: "b" }],
    [before, sample(15, 10)],
    [before, sample(15, 25, null)],
    [sample(2, 30), sample(1, 25)],
  ]) {
    expect(forecast(current, invalid, now).empty).toBeNull();
  }
  expect(forecast(current, history, now + 16 * minute)).toMatchObject({ empty: null, stale: true });
});
it("keeps unchanged, exhausted and sustainable windows separate", () => {
  expect(forecast(sample(0, 0), [], now)).toMatchObject({ risk: true, empty: now });
  expect(forecast(sample(0, 60), [sample(20, 60), sample(10, 60)], now)).toMatchObject({
    rate: 0,
    empty: null,
    risk: false,
  });
  expect(forecast(sample(0, 60), [sample(30, 70), sample(15, 65)], now)).toMatchObject({
    headroom: 20,
    risk: false,
  });
});
it("keeps rounded reset times together without mixing overlapping quota windows", () => {
  const reset = now + 120 * minute;
  const report = forecast(
    sample(0, 38),
    [sample(30, 39, reset - 1000), sample(20, 38, reset + 500), sample(10, 55, reset - 270000)],
    now,
  );
  expect(report.recent.map((p) => p.left)).toEqual([39, 38, 38]);
  expect(report.rate).toBe(2);
  expect(
    forecast(sample(0, 38), [sample(30, 56, reset - 270000), sample(10, 55, reset - 270000)], now)
      .rate,
  ).toBeNull();
});

it("uses the weekly average from one report, even when the last half-hour is flat", () => {
  const duration = 7 * 24 * 60 * minute;
  const current = { ...sample(0, 60, now + duration / 2), duration };
  for (const history of [[], [sample(10, 60, current.reset), sample(20, 60, current.reset)]]) {
    const report = forecast(current, history, now);
    expect(report.basis).toBe("period");
    expect(report.headroom).toBeCloseTo(20);
    expect(report.periods[0]).toMatchObject({ start: now - duration / 2, end: now + duration / 2 });
  }
  expect(forecast(current, [], now + 16 * minute)).toMatchObject({ rate: null, stale: true });
  expect(forecast({ ...current, reset: now + duration - minute }, [], now).rate).toBeNull();
});

it("keeps older cycles, moving full allowances and overlapping resets distinct", () => {
  const duration = 10080 * minute;
  const current = { ...sample(0, 100, now + duration), duration };
  const periods = forecast(
    current,
    [
      sample(5, 100, now + duration - 5 * minute),
      sample(25, 11, now + minute),
      sample(45, 28, now + minute + 1000),
      sample(35, 52, now + 5 * minute),
      sample(11000, 22, now - duration),
      { ...sample(11100, 33, now - duration), series: "other" },
    ],
    now,
  ).periods;
  expect(periods.map((p) => p.points.map((r) => r.left))).toEqual([
    [100, 100],
    [28, 11],
    [52],
    [22],
  ]);
  for (const period of periods) {
    expect(period.start).toBeLessThanOrEqual(period.points[0]!.time);
    expect(period.end).toBeGreaterThanOrEqual(period.points.at(-1)!.time);
  }
  expect(periods[0]!.rolling).toBe(true);
});

it("never guesses a reset time or projects stale quota after a rollover", () => {
  const reading = sample(0, 54, null);
  expect(forecast(reading, [], now)).toMatchObject({
    rate: null,
    headroom: null,
    periods: [{ points: [reading] }],
  });
  expect(forecast(sample(0, 10, now), [], now)).toMatchObject({
    stale: true,
    rate: null,
    risk: false,
  });
});
