import { MAX_GRID_CELLS, MAX_GRID_COLUMNS, type RippleGrid } from "../grid";
import { smooth } from "../sim/util";
import { createWaves } from "../sim/waves";
import type { Simulation } from "./types";
import { createSurfaceFoam, wake } from "./water";

const SPEED = 150;
const PERIOD = 3.4;
const SET_SECONDS = 13;
const MAX_ROWS = 128;

/**
 * A beach from above. Sets of waves enter from the left, slow and steepen in
 * the shallows, break into foam, run up the sand and drain back. Cards in the
 * water reflect the waves and throw white water from the face they are struck on.
 */
export function createShore(_grid: RippleGrid): Simulation {
  const waves = createWaves();
  const surf = createSurfaceFoam();
  const foam = new Float32Array(MAX_GRID_CELLS);
  const depth = new Float32Array(MAX_GRID_COLUMNS);
  const runup = new Float32Array(MAX_ROWS);
  const mark = new Float32Array(MAX_ROWS);
  let depthGrid: RippleGrid | undefined;
  let now = 0,
    surge = 0;
  let width = 1;
  let height = 1;

  const shoreline = (y: number) =>
    width *
    (0.8 + surge + 0.03 * Math.sin((y / height) * 8 + 0.44) + 0.015 * Math.cos((y / height) * 17));

  function incoming(x: number, y: number) {
    if (x > 0.3 * width) return 0;
    const omega = (2 * Math.PI) / PERIOD;
    const k = omega / SPEED;
    const travel = now - x / SPEED;
    const set = Math.max(0, Math.sin((2 * Math.PI * travel) / SET_SECONDS));
    const envelope = 0.3 + 0.95 * set * set;
    return (1 + surge * 6) * envelope * Math.sin(k * (0.97 * x + 0.24 * y) - omega * now);
  }

  return {
    prepareSurfaces: waves.syncSurfaces,
    step(frame) {
      const { dt, grid, surfaces, time } = frame;
      now = time + frame.travel * 0.91;
      surge = 0.092 * frame.special + 0.04 * frame.scroll;
      width = grid.width;
      height = grid.height;
      const { columns, rows, cellWidth, cellHeight } = grid;
      if (depthGrid !== grid) {
        depthGrid = grid;
        for (let column = 0; column < columns; column++) {
          const x = (column + 0.5) * cellWidth;
          depth[column] = Math.max(0.07, Math.min(1, (0.8 * width - x) / (0.5 * width)));
        }
      }
      wake(waves, frame, 2.2);
      waves.step(dt, grid, surfaces, {
        speed: SPEED,
        depth,
        damping: 0.04,
        margin: 5,
        incoming,
      });
      surf.step(waves, grid, surfaces, dt, 2.4, 1.2, 1.3);

      const h = waves.height;
      const v = waves.velocity;
      const fade = Math.exp(-dt / 1.7);
      const sand = Math.exp(-6 * dt);
      for (let row = 0; row < rows; row++) {
        const xs = shoreline((row + 0.5) * cellHeight);
        const edge = Math.floor(xs / cellWidth);
        for (let column = 0, i = row * columns; column < columns; column++, i++) {
          let value = foam[i]! * fade;
          const x = (column + 0.5) * cellWidth;
          if (column >= edge) {
            h[i] = h[i]! * sand;
            v[i] = v[i]! * sand;
          } else if (x > xs - 150) {
            // Shoaling crests outgrow the water under them and spill over.
            const limit = 0.5 + 0.9 * ((xs - x) / 150);
            const over = h[i]! - limit;
            if (over > 0) {
              value += 6 * over * dt;
              v[i] = v[i]! * 0.9;
            }
          }
          foam[i] = Math.min(1.3, value);
        }
        const wash = edge > 1 ? h[row * columns + edge - 2]! : 0;
        runup[row] = Math.max(runup[row]! - 38 * dt, 34 * Math.max(0, wash));
        mark[row] = Math.max(mark[row]! - 4 * dt, runup[row]!);
      }
    },
    paint(target, { grid }) {
      const { columns, rows, cellWidth, cellHeight } = grid;
      const h = waves.height;
      const cardFoam = surf.foam;
      for (let row = 0, i = 0; row < rows; row++) {
        const xs = shoreline((row + 0.5) * cellHeight);
        const reach = xs + runup[row]!;
        for (let column = 0; column < columns; column++, i++) {
          const x = (column + 0.5) * cellWidth;
          if (x < xs) {
            const value = h[i]!;
            const left = column > 0 ? h[i - 1]! : value;
            const right = column + 1 < columns ? h[i + 1]! : value;
            const shallow = smooth(xs - 200, xs, x);
            target[i] =
              0.075 +
              0.06 * shallow +
              0.14 * smooth(-1, 1, value) +
              0.42 * smooth(0.35, 1.4, value) +
              0.22 * smooth(0.1, 0.45, left - right) +
              0.6 * Math.min(1, foam[i]! + cardFoam[i]!) +
              (0.22 + 0.4 * smooth(0, 6, runup[row]!)) * Math.exp(-(((xs - x) / 12) ** 2));
          } else if (x < reach) {
            const front = Math.exp(-(((reach - x) / 9) ** 2));
            target[i] = 0.2 + 0.5 * front + 0.1 * Math.sin(row * 1.7 + column * 0.9);
          } else {
            const grain = Math.sin(column * 12.9898 + row * 78.233) * 43758.5453;
            const speck = grain - Math.floor(grain);
            const wet = smooth(xs + mark[row]! + 26, xs + mark[row]!, x);
            target[i] = 0.07 + 0.09 * speck + 0.08 * wet;
          }
        }
      }
    },
    click(x, y, { grid }) {
      waves.push(grid, x, y, 32, 144);
      waves.splash(grid, x, y, 20, -1.7);
    },
    type(x, y, strength, { grid }) {
      waves.splash(grid, x, y, 9, 1 + 1.3 * strength);
    },
  };
}
