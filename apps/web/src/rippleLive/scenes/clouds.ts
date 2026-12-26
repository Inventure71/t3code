import { MAX_GRID_CELLS, type RippleGrid } from "../grid";
import { createFlow, type FlowEdges } from "../sim/flow";
import { noise, smooth } from "../sim/util";
import type { Simulation } from "./types";

const EDGES: FlowEdges = {
  left: "open",
  right: "open",
  top: "open",
  bottom: "open",
};

/**
 * Cloud banks carried by a real wind. The air has to go around cards, so
 * cloud piles up on a card's windward face, streams off its corners and curls
 * into the sheltered gap behind it before the wind closes it again.
 */
export function createClouds(_grid: RippleGrid): Simulation {
  const flow = createFlow();
  const cloud = new Float32Array(MAX_GRID_CELLS);
  let seeded: RippleGrid | undefined;

  /** Cloud cover the wind brings in at the upwind edge, as it was at `time`. */
  function bank(y: number, height: number, time: number) {
    const v = y / height;
    const upper = Math.exp(-(((v - 0.33 - 0.04 * Math.sin(time * 0.11)) / 0.15) ** 2));
    const lower = Math.exp(-(((v - 0.67 + 0.04 * Math.cos(time * 0.09)) / 0.13) ** 2));
    const gaps = smooth(0.32, 0.68, noise(time * 0.16, v * 3.1));
    const holes = smooth(0.25, 0.7, noise(time * 0.23 + 40, v * 6.3));
    return (
      Math.max(upper * (0.25 + 0.75 * gaps), lower * (0.15 + 0.85 * holes)) * (0.55 + 0.45 * holes)
    );
  }

  function wind(y: number, height: number, time: number) {
    const v = y / height;
    return (30 + 22 * (1 - v)) * (0.8 + 0.3 * Math.sin(time * 0.13 + v * 2));
  }

  return {
    prepareSurfaces(grid, surfaces) {
      flow.resize(grid);
      flow.syncSurfaces(surfaces);
    },
    step(frame) {
      const { grid, dt, time, surfaces } = frame;
      const { columns, rows, cellWidth, cellHeight, height } = grid;
      flow.resize(grid);
      if (seeded !== grid) {
        seeded = grid;
        for (let row = 0, i = 0; row < rows; row++) {
          for (let column = 0; column < columns; column++, i++) {
            const x = (column + 0.5) * cellWidth;
            const y = (row + 0.5) * cellHeight;
            cloud[i] = bank(y, height, time - x / wind(y, height, time));
          }
        }
      }
      const { u, v } = flow;
      const pull = Math.min(1, 0.7 * dt);
      for (let row = 0, i = 0; row < flow.rows; row++) {
        const y = (row + 0.5) * flow.cellHeight;
        const target = frame.scroll * 249 + wind(y, height, time);
        const lift = 6 * Math.sin(time * 0.17 + row * 0.4);
        for (let column = 0; column < flow.columns; column++, i++) {
          if (flow.solid[i]) continue;
          const dy = y / height - 0.47,
            dx = (column + 0.5) / flow.columns - 0.52;
          const spin = frame.special * dt * 1050 * Math.exp(-(dy * dy + dx * dx) * 7);
          u[i] = u[i]! + (target - u[i]!) * pull - dy * spin;
          v[i] = v[i]! + dx * spin;
          v[i] = v[i]! + (lift - v[i]!) * pull;
        }
      }
      const { pointer } = frame;
      if (pointer.present) {
        const strength = pointer.pressed ? 0.9 : 0.45;
        flow.impulse(
          pointer.x,
          pointer.y,
          46,
          pointer.vx * strength * dt * 6,
          pointer.vy * strength * dt * 6,
        );
      }
      if (frame.special > 0)
        flow.puff(grid.width * 0.52, height * 0.47, height * 0.29, dt * frame.special * 352);
      flow.advance(dt, surfaces, EDGES, 0.55);
      flow.carry(cloud, dt, surfaces);
      // Fresh cloud blows in from the upwind edge; elsewhere it slowly thins.
      const fade = Math.exp(-dt / 70);
      for (let row = 0, i = 0; row < rows; row++) {
        const y = (row + 0.5) * cellHeight;
        const incoming = bank(y, height, time);
        for (let column = 0; column < columns; column++, i++) {
          if (column < 2) cloud[i] = incoming;
          else cloud[i] = cloud[i]! * fade;
        }
      }
    },
    paint(target, { grid, special, age }) {
      const { columns, rows } = grid;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          let density = cloud[i]!;
          if (special > 0) {
            const dx = (((column + 0.5) / columns - 0.52) * grid.width) / grid.height,
              dy = (row + 0.5) / rows - 0.47;
            const r = Math.hypot(dx, dy),
              arm = 3 * Math.atan2(dy, dx) + r * 11 - age * 2.7;
            density =
              density * (1 - special * (1 - smooth(0.09, 0.32, r))) +
              special *
                (0.49 + 0.26 * Math.cos(arm)) *
                Math.exp(-(((r - 0.27 + 0.05 * Math.cos(arm)) / 0.13) ** 2));
          }
          target[i] = 0.06 + 0.2 * smooth(0.05, 0.45, density) + 0.5 * smooth(0.35, 0.95, density);
        }
      }
    },
    click(x, y, { grid, surfaces }) {
      flow.puff(x, y, 70, 260);
      const { columns, rows, cellWidth, cellHeight } = grid;
      // The puff clears a hole the wind fills back in.
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          const dx = (column + 0.5) * cellWidth - x;
          const dy = (row + 0.5) * cellHeight - y;
          const reach = 1 - (dx * dx + dy * dy) / (34 * 34);
          if (reach > 0 && surfaces.visible(x, y, x + dx, y + dy))
            cloud[i] = cloud[i]! * (1 - 0.85 * reach);
        }
      }
    },
    type(x, y, strength, { grid }) {
      flow.impulse(x, y - 10, 30, 0, -70 * strength);
      const { columns, rows, cellWidth, cellHeight } = grid;
      const column = Math.floor(x / cellWidth);
      const row = Math.floor((y - 14) / cellHeight);
      for (let r = row - 1; r <= row + 1; r++) {
        for (let c = column - 3; c <= column + 3; c++) {
          if (r < 0 || r >= rows || c < 0 || c >= columns) continue;
          const i = r * columns + c;
          cloud[i] = Math.min(1.2, cloud[i]! + 0.22 * strength);
        }
      }
    },
  };
}
