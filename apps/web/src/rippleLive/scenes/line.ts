import { MAX_GRID_COLUMNS, type RippleGrid } from "../grid";
import { createString } from "../sim/string";
import { smooth } from "../sim/util";
import { createWaves } from "../sim/waves";
import { createStrandHand } from "./strands";
import type { Simulation } from "./types";

const TAU = 2 * Math.PI;
/** Columns either side searched for the nearest part of the ribbon. */
const SPAN = 14;

/**
 * One calm ribbon drifting across the window, with a second strand that
 * occasionally peels away. The ribbon is a real string: it drapes over cards,
 * can be grabbed and plucked, and is shaken by the round ripples clicks send
 * across the field, which themselves reflect off cards.
 */
export function createLine(_grid: RippleGrid): Simulation {
  const ribbon = createString();
  const rest = new Float32Array(MAX_GRID_COLUMNS);
  const envelope = new Float32Array(MAX_GRID_COLUMNS);
  const hand = createStrandHand();
  const inverseLengths = new Float32Array(MAX_GRID_COLUMNS);
  const ripples = createWaves();
  let envelopeGrid: RippleGrid | undefined;
  let drift = 0;
  /** Click ripples only run until they have died away. */
  let ripplingUntil = -Infinity;
  let phase = 0;

  return {
    prepareSurfaces: ripples.syncSurfaces,
    step(frame) {
      const { grid, dt, time, surfaces } = frame;
      const { columns, rows, cellHeight, height } = grid;
      if (envelopeGrid !== grid) {
        envelopeGrid = grid;
        for (let column = 0; column < columns; column++) {
          const x = (column + 0.5) / columns;
          envelope[column] = 0.44 + 0.56 * Math.exp(-5 * (x - 0.54) ** 2);
        }
      }
      const t = TAU * (0.17 + time / 20);
      drift = Math.sin((TAU * time) / (20 * Math.SQRT2));
      phase = 0.67 * Math.sin(t * 0.7) + 0.24 * Math.sin(1.43 * t + 0.7) + 0.17 * drift;
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5) / columns;
        rest[column] =
          height *
          (0.49 +
            0.15 * frame.scroll * Math.sin(x * 5) +
            frame.special * 0.185 * Math.sin(x * 17 - frame.age * 3) +
            0.225 * Math.sin(x * 4.15 + phase) -
            0.23 * x);
      }
      hand.apply(frame, [ribbon]);
      const rippling = time < ripplingUntil;
      if (rippling) {
        ripples.step(dt, grid, surfaces, {
          speed: 150,
          damping: 0.9,
          margin: 3,
        });
        // Ripples passing under the ribbon lift and drop it.
        for (let column = 0; column < columns; column++) {
          const row = Math.floor(ribbon.y[column]! / cellHeight);
          if (row < 0 || row >= rows) continue;
          ribbon.force[column] =
            ribbon.force[column]! - 260 * ripples.velocity[row * columns + column]!;
        }
      } else if (ripplingUntil > -Infinity) {
        ripples.clear();
        ripplingUntil = -Infinity;
      }
      ribbon.step(dt, grid, surfaces, rest, {
        speed: 330,
        stiffness: 2.4,
        damping: 1.1,
        margin: 10,
      });
    },
    paint(target, { grid, surfaces, time, special, age }) {
      const { columns, rows, cellWidth, cellHeight, height } = grid;
      const separation = smooth(0.12, 0.95, drift);
      const field = ripples.height;
      const rippling = time < ripplingUntil;
      const solid = surfaces.solid;
      const blocked = surfaces.any;
      const width = 0.157 * height;
      const reach = 3 * width;
      for (let c = 0; c + 1 < columns; c++) {
        const dy = ribbon.y[c + 1]! - ribbon.y[c]!;
        inverseLengths[c] = 1 / (cellWidth * cellWidth + dy * dy);
      }
      for (let column = 0; column < columns; column++) {
        const x = (column + 0.5) / columns;
        const px = (column + 0.5) * cellWidth;
        const curl = x * 12 - phase * 1.4;
        const vein = x * 3 + phase;
        const center = ribbon.y[column]!;
        const second =
          center + height * separation * (0.085 + 0.13 * Math.exp(-(((x - 0.64) / 0.27) ** 2)));
        const secondStrength = separation * 0.29 * Math.exp(-(((x - 0.66) / 0.45) ** 2));
        // Where the ribbon bends steeply round a card, neighbouring columns
        // hold the nearest part of it, so measure to the curve, not straight down.
        let low = center;
        let high = center;
        // How much a nearby bend matters here. It fades with column distance, so
        // the curve distance blends in gradually instead of leaving vertical bands.
        let steep = 0;
        for (let c = Math.max(0, column - SPAN); c <= Math.min(columns - 1, column + SPAN); c++) {
          if (!surfaces.connected(column, c)) continue;
          const y = ribbon.y[c]!;
          low = Math.min(low, y);
          high = Math.max(high, y);
          const bend = smooth(1.5 * cellHeight, 3.5 * cellHeight, Math.abs(y - center));
          steep = Math.max(steep, bend * (1 - Math.abs(c - column) / (SPAN + 1)));
        }
        const before = column > 0 ? ribbon.y[column - 1]! : center;
        const after = column + 1 < columns ? ribbon.y[column + 1]! : center;
        const slope = (after - before) / (2 * cellWidth);
        const slant = 1 / Math.sqrt(1 + slope * slope);
        const first = Math.max(0, Math.floor((low - reach) / cellHeight));
        const last = Math.min(rows, Math.ceil((high + reach) / cellHeight));
        for (let row = 0, i = column; row < rows; row++, i += columns) {
          const y = (row + 0.5) * cellHeight;
          let value = 0.04;
          if (blocked && solid[i]) continue;
          if (row >= first && row < last) {
            let signed = (y - center) * slant;
            if (steep > 0) {
              const straight = signed;
              let nearest = Infinity;
              for (
                let c = Math.max(0, column - SPAN);
                c < Math.min(columns - 1, column + SPAN);
                c++
              ) {
                if (!surfaces.connected(column, c) || !surfaces.connected(column, c + 1)) continue;
                const ax = (c + 0.5) * cellWidth - px;
                const ay = ribbon.y[c]! - y;
                const dy = ribbon.y[c + 1]! - ribbon.y[c]!;
                const t = Math.max(
                  0,
                  Math.min(1, -(ax * cellWidth + ay * dy) * inverseLengths[c]!),
                );
                const ex = ax + t * cellWidth;
                const ey = ay + t * dy;
                const squared = ex * ex + ey * ey;
                if (squared < nearest) {
                  nearest = squared;
                  signed = ey <= 0 ? squared : -squared;
                }
              }
              signed =
                nearest === Infinity ? straight : Math.sign(signed) * Math.sqrt(Math.abs(signed));
              signed = straight + (signed - straight) * steep;
            }
            const offset = signed / height + 0.065 * Math.sin(curl + (y / height) * 7);
            const fold = Math.exp(-((offset / 0.157) ** 2)) * envelope[column]!;
            const grain = 0.64 + 0.36 * Math.cos(offset * 28 + vein);
            value +=
              fold * (0.24 + 0.55 * grain) +
              secondStrength * Math.exp(-(((y - second) / height / 0.072) ** 2));
            // Ribbon pressed against a card gathers into a faint seam along the face.
            if (
              blocked &&
              !solid[i] &&
              ((row > 0 && solid[i - columns]) || (row + 1 < rows && solid[i + columns]))
            ) {
              value += (0.08 + 0.22 * ribbon.touching[column]!) * fold;
            }
          }
          if (special > 0) {
            // A travelling harmonic splits into two narrow voices, meeting at nodes.
            const separation =
              height * special * (0.12 + 0.05 * Math.sin(3 * age)) * Math.sin(17 * x - 2 * age);
            const lobe = (y - center) / height;
            const beam = (Math.abs(lobe) - Math.abs(separation / height)) / 0.038;
            if (Math.abs(beam) < 3 && surfaces.visible(px, center, px, y))
              value +=
                special * (0.52 + 0.22 * Math.cos(x * 16 + age * 2)) * Math.exp(-beam * beam);
          }
          if (rippling) {
            const left = column > 0 ? field[i - 1]! : field[i]!;
            const right = column + 1 < columns ? field[i + 1]! : field[i]!;
            const up = row > 0 ? field[i - columns]! : field[i]!;
            const down = row + 1 < rows ? field[i + columns]! : field[i]!;
            value += 0.5 * smooth(0.04, 0.4, Math.hypot(right - left, down - up));
          }
          target[i] = value;
        }
      }
    },
    click(x, y, { grid, time }) {
      ripplingUntil = time + 6;
      ripples.splash(grid, x, y, 16, 3);
    },
    type(x, y, strength, { grid, time }) {
      ripplingUntil = time + 6;
      ripples.splash(grid, x, y, 8, 0.8 + strength);
    },
  };
}
