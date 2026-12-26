import { MAX_GRID_COLUMNS, type RippleGrid } from "../grid";
import { createString, type RippleString } from "../sim/string";
import { smooth } from "../sim/util";
import { createOpenSpans, createStrandHand } from "./strands";
import type { Simulation } from "./types";

const TAU = 2 * Math.PI;

interface Curtain {
  strand: RippleString;
  rest: Float32Array;
  /** Brightening travelling left and right along the arc. */
  east: Float32Array;
  west: Float32Array;
  spans: ReturnType<typeof createOpenSpans>;
  base: number;
  reach: number;
  strength: number;
}

function createCurtain(base: number, reach: number, strength: number): Curtain {
  return {
    strand: createString(),
    rest: new Float32Array(MAX_GRID_COLUMNS),
    east: new Float32Array(MAX_GRID_COLUMNS),
    west: new Float32Array(MAX_GRID_COLUMNS),
    spans: createOpenSpans(),
    base,
    reach,
    strength,
  };
}

/** Moves a brightness profile `cells` columns along, keeping it smooth. */
function travel(values: Float32Array, columns: number, cells: number, keep: number) {
  if (cells > 0) {
    for (let c = columns - 1; c >= 0; c--) {
      const from = c - cells;
      const low = Math.floor(from);
      const t = from - low;
      const a = low >= 0 ? values[low]! : 0;
      const b = low + 1 >= 0 && low + 1 < columns ? values[low + 1]! : 0;
      values[c] = (a + (b - a) * t) * keep;
    }
  } else {
    for (let c = 0; c < columns; c++) {
      const from = c - cells;
      const low = Math.floor(from);
      const t = from - low;
      const a = low < columns ? values[low]! : 0;
      const b = low + 1 < columns ? values[low + 1]! : 0;
      values[c] = (a + (b - a) * t) * keep;
    }
  }
}

/**
 * Two auroral curtains folding across the sky. Each arc is a string that
 * drapes over cards and can be pulled; its rays fall from the arc and stop at
 * the first card below, lighting that card's top edge. Clicks and typing send
 * a brightening wave racing along the nearest arc.
 */
export function createAurora(_grid: RippleGrid): Simulation {
  const curtains = [createCurtain(0.27, 0.24, 1), createCurtain(0.55, 0.17, 0.62)];
  const hand = createStrandHand();
  let curl = 0;
  let fold = 0;

  function brighten(grid: RippleGrid, x: number, y: number, amount: number) {
    const column = Math.max(0, Math.min(grid.columns - 1, Math.floor(x / grid.cellWidth)));
    let nearest = curtains[0]!;
    for (const curtain of curtains) {
      if (Math.abs(curtain.strand.y[column]! - y) < Math.abs(nearest.strand.y[column]! - y))
        nearest = curtain;
    }
    for (let c = column - 3; c <= column + 3; c++) {
      if (c < 0 || c >= grid.columns) continue;
      const shape = amount * Math.exp(-(((c - column) / 2) ** 2));
      nearest.east[c] = nearest.east[c]! + shape;
      nearest.west[c] = nearest.west[c]! + shape;
    }
    nearest.strand.pluck(grid, x, 40, y < nearest.strand.y[column]! ? 90 : -90);
  }

  return {
    step(frame) {
      const { grid, dt, time, surfaces } = frame;
      const { columns, height, width } = grid;
      const t = TAU * (0.17 + time / 20);
      curl =
        frame.scroll * 1.7 +
        0.81 * Math.sin(t * 0.77) +
        0.28 * Math.sin((TAU * time) / (20 * Math.SQRT2));
      fold = 0.91 * Math.cos(t * 0.93);
      const [front, back] = curtains;
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5) / columns;
        front!.rest[column] =
          height *
          (front!.base +
            0.12 * frame.special * Math.cos(23 * x - time * 3) +
            0.11 * Math.sin(x * 8 + curl) +
            0.045 * Math.cos(x * 17 + fold - time * 0.35));
        back!.rest[column] =
          height *
          (back!.base +
            0.1 * Math.sin(x * 7.8 - fold) -
            0.04 * x +
            0.03 * Math.sin(x * 13 + time * 0.28));
      }
      hand.apply(
        frame,
        curtains.map(({ strand }) => strand),
      );
      const cells = (90 * dt) / grid.cellWidth;
      const keep = Math.exp(-dt / 2.4);
      for (const curtain of curtains) {
        curtain.strand.step(dt, grid, surfaces, curtain.rest, {
          speed: 260,
          stiffness: 1.6,
          damping: 0.8,
        });
        curtain.spans.measure(grid, surfaces, curtain.strand.y);
        travel(curtain.east, columns, cells, keep);
        travel(curtain.west, columns, -cells, keep);
        if (surfaces.any)
          for (let j = 0; j < columns; j++) {
            if (surfaces.isSolid((j + 0.5) * grid.cellWidth, curtain.strand.y[j]!))
              curtain.east[j] = curtain.west[j] = 0;
          }
      }
      // Slow pulsations drift along the arcs on their own.
      const pulse = Math.sin(time * 0.37) * Math.sin(time * 0.23 + 1);
      if (pulse > 0.93)
        brighten(grid, width * (0.5 + 0.4 * Math.sin(time * 0.71)), height * 0.27, 0.06);
    },
    paint(target, { grid, time, special }) {
      const { columns, rows, cellHeight, height } = grid;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          const star = Math.sin(column * 91.7 + row * 47.3) * 43758.5453;
          const speck = star - Math.floor(star);
          target[i] = 0.045 + (speck > 0.985 ? 0.18 + 0.1 * Math.sin(time * 1.7 + column) : 0);
        }
      }
      for (const curtain of curtains) {
        const { strand, spans, east, west, reach, strength } = curtain;
        for (let column = 0; column < columns; column++) {
          const x = (column + 0.5) / columns;
          const arc = strand.y[column]!;
          const top = spans.top[column]!;
          const bottom = spans.bottom[column]!;
          const glow =
            1 +
            special * (1.15 + 0.81 * Math.sin(column * 0.46 - time * 4)) +
            2.2 * (east[column]! + west[column]!);
          const lift = 0.15 * strand.touching[column]!;
          const presence = Math.exp(-(((x - 0.54) / 0.6) ** 2));
          // Rays bunch and spread along the arc; evenly spaced rays read as a comb
          // wherever an arc lies flat along a card.
          const bunching =
            x * 101 +
            1.8 * Math.sin(x * 9.3 + 0.13 * time) +
            0.9 * Math.sin(x * 23.7 - 0.21 * time);
          const flare = 0.7 + 0.3 * Math.sin(x * 31 + 0.3 * time);
          for (let row = 0, i = column; row < rows; row++, i += columns) {
            const y = (row + 0.5) * cellHeight;
            if (y < top || y > bottom) continue;
            const d = (y - arc) / height;
            if (d < -0.06 || d > reach + 0.05) continue;
            const rays =
              0.41 +
              0.59 *
                flare *
                (0.5 + 0.5 * Math.cos(bunching - 11 * (y / height) + 4 * (arc / height) + curl)) **
                  2;
            const rim = 0.64 * Math.exp(-((d / 0.035) ** 2));
            const fall =
              0.5 *
              Math.exp(-(((d - reach * 0.4) / (reach * 0.55)) ** 2)) *
              smooth(-0.015, 0.05, d);
            let value = (rim + fall) * rays * presence * strength * glow;
            // Light falling onto a card collects along its top edge.
            if (bottom - y < cellHeight * 1.2 && d > 0)
              value += 0.5 * fall * presence * strength * glow + lift;
            target[i] = target[i]! + value;
          }
        }
      }
    },
    click(x, y, { grid }) {
      brighten(grid, x, y, 0.9);
    },
    type(x, y, strength, { grid }) {
      brighten(grid, x, y, 0.3 * strength);
    },
  };
}
