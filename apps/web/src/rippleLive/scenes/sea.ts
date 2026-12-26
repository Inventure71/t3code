import type { RippleGrid } from "../grid";
import { smooth } from "../sim/util";
import { createWaves } from "../sim/waves";
import type { Simulation } from "./types";
import { createSurfaceFoam, wake } from "./water";

const SPEED = 118;
const TRAINS = [
  { amplitude: 1.05, period: 2.9, angle: 0.3, sway: 0.2, rate: 0.031 },
  { amplitude: 0.36, period: 1.9, angle: -0.5, sway: 0.18, rate: 0.047 },
  { amplitude: 0.16, period: 1.2, angle: 1.05, sway: 0.3, rate: 0.071 },
];

/**
 * Open water seen from above. Swell trains enter from the edges, cross each
 * other, reflect from cards with a line of white water on the struck face and
 * leave calmer water in their lee that diffraction slowly refills.
 */
export function createSea(_grid: RippleGrid): Simulation {
  const waves = createWaves();
  const surf = createSurfaceFoam();
  const trains = TRAINS.map((train) => ({
    ...train,
    kx: 0,
    ky: 0,
    omega: 0,
    phase: 0,
  }));
  let now = 0,
    cross = 0;

  function incoming(x: number, y: number) {
    let height = 0;
    for (const train of trains) {
      height += train.amplitude * Math.sin(train.kx * x + train.ky * y - train.phase);
    }
    return height + cross * 1.76 * Math.sin(0.033 * x - 0.049 * y - now * 4);
  }

  return {
    prepareSurfaces: waves.syncSurfaces,
    step(frame) {
      const { dt, grid, surfaces, time } = frame;
      now = time;
      cross = frame.special;
      for (const train of trains) {
        const angle =
          train.angle +
          frame.scroll * 0.17 +
          train.sway * Math.sin(now * train.rate + train.period);
        const omega = (2 * Math.PI) / train.period;
        const k = omega / SPEED;
        train.kx = k * Math.cos(angle);
        train.ky = k * Math.sin(angle);
        train.phase = omega * now;
      }
      wake(waves, frame, 2.4);
      waves.step(dt, grid, surfaces, {
        speed: SPEED,
        damping: 0.05,
        margin: 7,
        incoming,
      });
      surf.step(waves, grid, surfaces, dt, 2.6, 1.1, 1.25);
    },
    paint(target, { grid }) {
      const { columns, rows } = grid;
      const height = waves.height;
      const foam = surf.foam;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          const h = height[i]!;
          const left = column > 0 ? height[i - 1]! : h;
          const right = column + 1 < columns ? height[i + 1]! : h;
          const up = row > 0 ? height[i - columns]! : h;
          const down = row + 1 < rows ? height[i + columns]! : h;
          const light = 0.55 * (left - right) + 0.8 * (up - down);
          target[i] =
            0.07 +
            0.16 * smooth(-1.1, 1.1, h) +
            0.5 * smooth(0.35, 1.45, h) +
            0.3 * smooth(0.1, 0.45, light) +
            0.5 * Math.min(1, foam[i]!);
        }
      }
    },
    click(x, y, { grid }) {
      waves.splash(grid, x, y, 17, 3.4);
    },
    type(x, y, strength, { grid }) {
      waves.splash(grid, x, y, 9, 1.2 + 1.4 * strength);
    },
  };
}
