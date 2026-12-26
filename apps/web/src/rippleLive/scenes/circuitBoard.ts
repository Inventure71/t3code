import type { RippleGrid } from "../grid";
import { clamp, createRandom, stamp } from "../sim/util";
import type { Simulation } from "./types";

export function createCircuitBoard(grid: RippleGrid): Simulation {
  const { columns, rows, cellWidth, cellHeight } = grid;
  const random = createRandom(884);
  const traces = new Float32Array(columns * rows);
  const charge = new Float32Array(columns * rows);
  const count = Math.max(4, Math.floor(rows / 2.5));
  const signals = Array.from({ length: count }, (_, i) => ({
    random: createRandom(3420 + i),
    origin: Math.floor(((i + 0.5) * rows) / count),
    row: 0,
    column: 0,
    direction: i % 2 === 0 ? 1 : -1,
    slope: 0,
    run: 0,
    progress: 0,
    speed: 8 + random() * 11,
  }));
  function reset(signal: (typeof signals)[number], initial: boolean) {
    signal.row = signal.origin;
    signal.column = initial
      ? Math.floor(signal.random() * columns)
      : signal.direction === 1
        ? 0
        : columns - 1;
    signal.run = 5 + Math.floor(signal.random() * 13);
    signal.slope = 0;
  }
  for (const signal of signals) reset(signal, true);

  let mask: import("../sim/surfaces").Surfaces | undefined;
  function pulse(x: number, y: number, energy: number, reach: number) {
    if (!mask?.any) stamp(charge, grid, x, y, reach, energy);
    else
      for (let j = 0; j < charge.length; j++) {
        const px = ((j % columns) + 0.5) * cellWidth,
          py = (Math.floor(j / columns) + 0.5) * cellHeight;
        const a = 1 - ((x - px) ** 2 + (y - py) ** 2) / (reach * reach);
        if (a > 0 && mask.visible(x, y, px, py)) charge[j] = charge[j]! + a * a * energy;
      }
    stamp(traces, grid, x, y, 4, 0.86 * Math.min(1, energy));
  }
  return {
    prepareSurfaces(_, surfaces) {
      mask = surfaces;
    },
    step({ dt, pointer, surfaces, scroll, special, age }) {
      const fade = Math.exp(-dt * 0.18);
      const discharge = Math.exp(-dt * 2.7);
      if (special > 0) {
        const scan = columns * ((age * 0.41) % 1);
        for (let i = 0; i < charge.length; i++)
          if (Math.abs((i % columns) - scan) < 2)
            charge[i] = Math.max(charge[i]!, special * (0.61 + traces[i]!));
      }
      const mask = surfaces.solid;
      for (let i = 0; i < traces.length; i++) {
        if (mask[i]) {
          traces[i] = 0;
          charge[i] = 0;
        } else {
          traces[i] = Math.min(1, traces[i]! * fade);
          charge[i] = Math.min(1.25, charge[i]! * discharge);
        }
      }
      if (pointer.present)
        pulse(pointer.x, pointer.y, dt * (pointer.pressed ? 14 : 4), pointer.pressed ? 112 : 70);
      for (const signal of signals) {
        const at = signal.row * columns + signal.column;
        signal.progress +=
          dt *
          signal.speed *
          Math.max(0.2, 1 + scroll * 0.7 * signal.direction + special * 0.7) *
          (1 + 1.6 * charge[at]!);
        while (signal.progress >= 1) {
          signal.progress--;
          const i = signal.row * columns + signal.column;
          const c = signal.column + signal.direction;
          if (c < 0 || c >= columns) {
            reset(signal, false);
            continue;
          }
          if (mask[i]) {
            const p = surfaces.nearestOpen(
              (signal.column + 0.5) * cellWidth,
              (signal.row + 0.5) * cellHeight,
            );
            if (!p) break;
            signal.row = Math.floor(p.y / cellHeight);
            signal.column = Math.floor(p.x / cellWidth);
            signal.run = 0;
            continue;
          }
          if (--signal.run <= 0) {
            if (signal.slope) signal.slope = 0;
            else if (signal.row < 3) signal.slope = 1;
            else if (signal.row >= rows - 3) signal.slope = -1;
            else if (Math.abs(signal.origin - signal.row) > 5)
              signal.slope = Math.sign(signal.origin - signal.row);
            else signal.slope = signal.random() < 0.5 ? -1 : 1;
            signal.run = signal.slope
              ? 3 + Math.floor(signal.random() * 5)
              : 6 + Math.floor(signal.random() * 15);
            traces[i] = 0.86;
          }
          const r = clamp(signal.row + signal.slope, 0, rows - 1);
          // A trace meeting a card turns vertically along its face until it clears the corner.
          if (mask[r * columns + c] || mask[signal.row * columns + c]) {
            if (!signal.slope || mask[r * columns + signal.column] || r === signal.row) {
              let up = signal.row;
              let down = signal.row;
              while (up >= 0 && mask[up * columns + c]) up--;
              while (down < rows && mask[down * columns + c]) down++;
              if (up < 0 && down >= rows) {
                signal.direction *= -1;
                signal.run = 0;
                continue;
              }
              signal.slope =
                down >= rows || (up >= 0 && signal.row - up < down - signal.row) ? -1 : 1;
            }
            const next = signal.row + signal.slope;
            if (next < 0 || next >= rows || mask[next * columns + signal.column]) {
              signal.direction *= -1;
              signal.slope = 0;
              signal.run = 4;
            } else {
              signal.row = next;
              signal.run = 3;
            }
          } else {
            signal.column = c;
            signal.row = r;
          }
          const next = signal.row * columns + signal.column;
          traces[next] = Math.max(traces[next]!, 0.49);
          charge[next] = Math.max(charge[next]!, charge[i]! * 0.94);
        }
      }
    },
    paint(target) {
      for (let i = 0; i < traces.length; i++) {
        const trace = traces[i]!;
        target[i] = 0.055 + trace * (0.78 + 0.77 * charge[i]!) + 0.145 * charge[i]!;
      }
      for (const signal of signals) {
        const i = signal.row * columns + signal.column;
        const x = (signal.column + 0.5) * cellWidth;
        const y = (signal.row + 0.5) * cellHeight;
        stamp(target, grid, x, y, 17, 0.25 + charge[i]! * 0.24);
        target[i] = target[i]! + 0.43;
      }
    },
    click(x, y) {
      pulse(x, y, 1.8, 154);
    },
    type(x, y, strength) {
      pulse(x, y, 0.4 + strength, 67);
    },
  };
}
