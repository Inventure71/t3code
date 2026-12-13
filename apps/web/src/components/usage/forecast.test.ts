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
