import { useId, useState } from "react";
import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import type { Reading } from "../../workspaceObservations";
import { Button } from "../ui/button";
import { hour, type Period } from "./forecast";

const date = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const stamp = (time: number) => date.format(time) + " · " + clock.format(time);
const percentage = (n: number) => Number(n.toFixed(2)) + "%";

function nearest(points: Reading[], time: number) {
  let lo = 0,
    hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo && time - points[lo - 1]!.time < points[lo]!.time - time ? lo - 1 : lo;
}

// Skip repeated points on a plateau. Never connect an offline gap or draw
// between an assumed 100% start and the first actual measurement.
function segments(points: Reading[], start: number, span: number) {
  const x = (t: number) => (((t - start) / span) * 1000).toFixed(2);
  const gap = Math.min(3 * hour, Math.max(hour, span / 48));
  const result: { line: string; area: string; single?: Reading }[] = [];
  let first = 0;
  let line = "";
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!,
      next = points[i + 1];
    const end = !next || next.time - p.time > gap;
    if (i === first || end || p.left !== points[i - 1]!.left || p.left !== next.left)
      line += (i === first ? "M" : "L") + x(p.time) + " " + (100 - p.left).toFixed(3);
    if (end) {
      result.push({
        line,
        area: line + " V100 H" + x(points[first]!.time) + " Z",
        ...(first === i ? { single: p } : {}),
      });
      line = "";
      first = i + 1;
    }
  }
  return result;
}

function Plot({ period, rate }: { period: Period; rate: number | null }) {
  const gt = useGT();
  const id = useId();
  const { points, start, end } = period;
  const span = end - start;
  const last = points.at(-1)!;
  const [picked, setPicked] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const x = (time: number) => 100 * Math.min(1, Math.max(0, (time - start) / span));
  const horizon =
    rate && rate > 0 ? Math.min(end, last.time + (last.left * hour) / rate) : last.time;
  const remaining = rate
    ? Math.max(0, last.left - ((horizon - last.time) * rate) / hour)
    : last.left;
  // Scrubbing past the last measurement inspects the dashed line. Keep
  // estimates out of the series and label them even for screen readers.
  const projected = horizon > last.time && picked !== null && picked > last.time;
  const index = projected
    ? points.length
    : picked === null
      ? points.length - 1
      : nearest(points, picked);
  const time = projected ? Math.min(horizon, picked) : points[index]!.time;
  const left = projected
    ? Math.max(0, last.left - ((time - last.time) * rate!) / hour)
    : points[index]!.left;
  const label = projected ? gt`Est. ${{ time: stamp(time) }}` : stamp(time);
  const series = segments(points, start, span);
  const axis = span > 36 * hour ? date : clock;
  return (
    <div
      className="space-y-2"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setPinned(false);
          setPicked(null);
        }
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs tabular-nums text-muted-foreground">
        <span>{label}</span>
        <span className="font-medium text-foreground">{gt`${{ remaining: percentage(left) }} left`}</span>
      </div>
      <div className="flex gap-2" dir="ltr">
        <div className="flex h-32 flex-col justify-between text-end text-3xs tabular-nums text-muted-foreground">
          <span>100%</span>
          <span>50%</span>
          <span>0%</span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="relative my-1.5 h-[7.25rem] cursor-crosshair touch-pan-y rounded-sm text-info-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            role="slider"
            aria-label={gt`Quota history`}
            aria-valuemin={1}
            aria-valuemax={points.length + Number(horizon > last.time)}
            aria-valuenow={index + 1}
            aria-valuetext={label + " · " + percentage(left)}
            tabIndex={0}
            onPointerMove={(event) => {
              if (pinned && !event.buttons) return;
              const bounds = event.currentTarget.getBoundingClientRect();
              setPicked(start + (span * (event.clientX - bounds.left)) / bounds.width);
            }}
            onPointerDown={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              const bounds = event.currentTarget.getBoundingClientRect();
              setPicked(start + (span * (event.clientX - bounds.left)) / bounds.width);
              setPinned(true);
            }}
            onPointerLeave={() => {
              if (!pinned) setPicked(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" && picked !== null) {
                event.stopPropagation();
                event.preventDefault();
                setPicked(null);
                setPinned(false);
                return;
              }
              const next =
                event.key === "ArrowLeft"
                  ? index - 1
                  : event.key === "ArrowRight"
                    ? index + 1
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? points.length
                        : null;
              if (next === null) return;
              event.preventDefault();
              event.stopPropagation();
              setPinned(true);
              setPicked(next >= points.length ? horizon : points[Math.max(0, next)]!.time);
            }}
          >
            <svg
              viewBox="0 0 1000 100"
              className="absolute inset-0 size-full overflow-visible"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".22" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
                </linearGradient>
              </defs>
              <path
                d="M0 0H1000M0 25H1000M0 50H1000M0 75H1000M0 100H1000"
                stroke="currentColor"
                className="text-muted-foreground"
                opacity=".22"
                vectorEffect="non-scaling-stroke"
              />
              {period.anchored && !period.rolling && (
                <path
                  d="M0 0L1000 100"
                  stroke="currentColor"
                  className="text-muted-foreground"
                  strokeDasharray="2 5"
                  vectorEffect="non-scaling-stroke"
                  opacity=".75"
                />
              )}
              {series.map((segment) => (
                <g key={segment.line}>
                  <path d={segment.area} fill={"url(#" + id + ")"} />
                  <path
                    d={segment.line}
                    fill="none"
                    stroke="currentColor"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}
              {horizon > last.time && (
                <line
                  x1={x(last.time) * 10}
                  y1={100 - last.left}
                  x2={x(horizon) * 10}
                  y2={100 - remaining}
                  className={horizon < end ? "text-warning-foreground" : "text-success-foreground"}
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            {series.map(
              ({ single }) =>
                single && (
                  <span
                    key={single.time}
                    className="absolute size-1.5 -translate-1/2 rounded-full bg-current"
                    style={{ left: x(single.time) + "%", top: 100 - single.left + "%" }}
                  />
                ),
            )}
            <div
              className={
                "pointer-events-none absolute inset-y-0 w-px bg-current/45 " +
                (projected
                  ? horizon < end
                    ? "text-warning-foreground"
                    : "text-success-foreground"
                  : "")
              }
              style={{ left: x(time) + "%" }}
            >
              <span
                className="absolute size-2 -translate-1/2 rounded-full bg-current ring-2 ring-background"
                style={{ top: 100 - left + "%" }}
              />
            </div>
          </div>
          <div className="flex justify-between gap-1 text-3xs tabular-nums text-muted-foreground">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <span key={f} className={f === 0.25 || f === 0.75 ? "hidden @md:block" : ""}>
                {axis.format(start + span * f)}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="w-4 border-t-2 border-info-foreground" />
          {gt`Recorded`}
        </span>
        {period.anchored && !period.rolling && (
          <span className="flex items-center gap-1">
            <span className="w-4 border-t border-dotted" />
            {gt`Even pace`}
          </span>
        )}
        {horizon > last.time && (
          <span className="flex items-center gap-1">
            <span
              className={
                "w-4 border-t-2 border-dashed " +
                (horizon < end ? "border-warning-foreground" : "border-success-foreground")
              }
            />
            {gt`Projection`}
          </span>
        )}
        {pinned && (
          <Button
            variant="ghost"
            size="micro"
            className="ms-auto"
            onClick={() => {
              setPicked(null);
              setPinned(false);
            }}
          >{gt`Latest`}</Button>
        )}
      </div>
    </div>
  );
}

export function QuotaChart({
  periods,
  rate,
  archive = false,
  initialIndex = 0,
}: {
  periods: Period[];
  rate: number | null;
  archive?: boolean;
  initialIndex?: number;
}) {
  const gt = useGT();
  const [chosen, setChosen] = useState<string | null>(() =>
    initialIndex ? (periods[initialIndex]?.points.at(-1)?.id ?? null) : null,
  );
  const index =
    chosen === null
      ? 0
      : Math.max(
          0,
          periods.findIndex((p) => p.points.some((r) => r.id === chosen)),
        );
  const period = periods[index]!;
  const select = (i: number) => {
    setChosen(i === 0 ? null : periods[i]!.points.at(-1)!.id);
    setZoom(false);
  };
  const first = period.points[0]!;
  const last = period.points.at(-1)!;
  const [zoom, setZoom] = useState(false);
  const canZoom =
    period.end - period.start > 24 * hour && last.time > first.time && last.time > period.start;
  const visible =
    zoom && canZoom
      ? {
          ...period,
          anchored: false,
          start: Math.max(period.start, last.time - 24 * hour),
          end: last.time,
          points: period.points.filter((p) => p.time >= last.time - 24 * hour),
        }
      : period;
  const sameMinute = new Map<number, number>();
  for (const p of periods) {
    const minute = Math.floor(p.end / 60000);
    sameMinute.set(minute, (sameMinute.get(minute) ?? 0) + 1);
  }
  const range = (p: Period) =>
    p.rolling || !p.anchored
      ? p.points.length === 1
        ? stamp(p.points[0]!.time)
        : stamp(p.points[0]!.time) + " – " + stamp(p.points.at(-1)!.time)
      : date.format(p.start) +
        " – " +
        ((sameMinute.get(Math.floor(p.end / 60000)) ?? 0) > 1
          ? date.format(p.end) + " · " + new Date(p.end).toLocaleTimeString()
          : stamp(p.end));
  return (
    <div className="@container min-w-0 space-y-3 rounded-lg border border-border/70 bg-background/35 p-3">
      <div className="flex flex-wrap items-center gap-1">
        <div className="flex min-w-0 flex-1 items-center gap-0.5">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Previous period`}
            disabled={index >= periods.length - 1}
            onClick={() => select(index + 1)}
          >
            <ChevronLeftIcon />
          </Button>
          <select
            className="min-w-0 flex-1 cursor-pointer truncate rounded bg-transparent py-1 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-label={gt`Quota period`}
            aria-description={stamp(period.start) + " – " + stamp(period.end)}
            value={index}
            onChange={(event) => select(Number(event.target.value))}
          >
            {periods.map((p, i) => (
              <option key={p.points.at(-1)!.id} value={i} className="bg-background text-foreground">
                {!archive && i === 0 ? gt`Current · ${{ range: range(p) }}` : range(p)}
              </option>
            ))}
          </select>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Next period`}
            disabled={!index}
            onClick={() => select(index - 1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
        {canZoom && (
          <Button
            size="micro"
            variant={zoom ? "secondary" : "ghost"}
            aria-pressed={zoom}
            onClick={() => setZoom(!zoom)}
          >
            {zoom ? gt`Full period` : gt`24h`}
          </Button>
        )}
      </div>
      <Plot
        key={String(chosen) + String(zoom)}
        period={visible}
        rate={!archive && index === 0 ? rate : null}
      />
      {(archive || index > 0 || first.time - period.start > hour) && (
        <div className="text-2xs text-muted-foreground">
          {gt`First reading ${{ when: stamp(first.time) }} · ${{ remaining: percentage(first.left) }} left`}
        </div>
      )}
    </div>
  );
}
