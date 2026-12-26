import type { RippleGrid } from "../grid";
import { createFlow, type FlowEdges } from "../sim/flow";
import { createRandom, noise, smooth, stamp } from "../sim/util";
import type { Simulation } from "./types";

const EDGES: FlowEdges = {
  left: "open",
  right: "open",
  top: "wall",
  bottom: "wall",
};
const PLANKTON = 620;
/** Shear, in 1/s, that starts to make plankton glow. */
const THRESHOLD = 0.85;

/**
 * Dark water full of plankton that light up when the water around them is
 * disturbed, as real dinoflagellates do. The current flows around cards, so
 * plankton swept against a card face and into the eddies behind it flash,
 * while a drag through the water leaves a glowing wake the current carries off.
 */
export function createBioluminescentTide(_grid: RippleGrid): Simulation {
  const flow = createFlow();
  const random = createRandom(3301);
  const position = new Float32Array(PLANKTON * 2);
  const velocity = new Float32Array(PLANKTON * 2);
  const glow = new Float32Array(PLANKTON);
  let seeded: RippleGrid | undefined;
  let nextEddy = 0;

  function swirl(x: number, y: number, radius: number, strength: number) {
    const { u, v, solid } = flow;
    const hx = flow.cellWidth;
    const hy = flow.cellHeight;
    for (let row = 0, i = 0; row < flow.rows; row++) {
      const dy = (row + 0.5) * hy - y;
      for (let column = 0; column < flow.columns; column++, i++) {
        if (solid[i]) continue;
        const dx = (column + 0.5) * hx - x;
        const reach = 1 - (dx * dx + dy * dy) / (radius * radius);
        if (reach <= 0) continue;
        u[i] = u[i]! - (strength * reach * dy) / radius;
        v[i] = v[i]! + (strength * reach * dx) / radius;
      }
    }
  }

  let boundary: import("../sim/surfaces").Surfaces | undefined;
  function excite(x: number, y: number, radius: number, amount: number) {
    for (let i = 0; i < PLANKTON; i++) {
      const dx = position[i * 2]! - x;
      const dy = position[i * 2 + 1]! - y;
      const reach = 1 - Math.hypot(dx, dy) / radius;
      if (reach > 0 && (!boundary?.any || boundary.visible(x, y, x + dx, y + dy)))
        glow[i] = Math.min(1.3, glow[i]! + amount * reach);
    }
  }

  return {
    prepareSurfaces(grid, surfaces) {
      flow.resize(grid);
      flow.syncSurfaces(surfaces);
      boundary = surfaces;
    },
    step(frame) {
      const { grid, dt, time, surfaces, pointer } = frame;
      const { width, height } = grid;
      flow.resize(grid);
      if (seeded !== grid) {
        seeded = grid;
        for (let i = 0; i < PLANKTON; i++) {
          position[i * 2] = width * random();
          position[i * 2 + 1] = height * random();
          glow[i] = 0;
        }
      }
      const { u, v } = flow;
      const pull = Math.min(1, 0.5 * dt);
      for (let row = 0, i = 0; row < flow.rows; row++) {
        const y = ((row + 0.5) * flow.cellHeight) / height;
        const along =
          frame.scroll * 224 * Math.cos(y * 4) +
          24 +
          15 * Math.sin(2 * Math.PI * y * 1.3 + 0.2 * time);
        for (let column = 0; column < flow.columns; column++, i++) {
          if (flow.solid[i]) continue;
          const x = ((column + 0.5) * flow.cellWidth) / width;
          const meander = 9 * Math.sin(x * 5.5 - 0.31 * time + y * 2);
          u[i] = u[i]! + (along - u[i]!) * pull;
          v[i] = v[i]! + (meander - v[i]!) * pull;
        }
      }
      if (time >= nextEddy || nextEddy - time > 10) {
        nextEddy = time + 3.5 + 4 * random();
        swirl(
          width * (0.1 + 0.8 * random()),
          height * (0.15 + 0.7 * random()),
          60 + 50 * random(),
          (random() < 0.5 ? -1 : 1) * (55 + 40 * random()),
        );
      }
      if (pointer.present) {
        const strength = pointer.pressed ? 1 : 0.55;
        flow.impulse(
          pointer.x,
          pointer.y,
          40,
          pointer.vx * strength * dt * 7,
          pointer.vy * strength * dt * 7,
        );
      }
      flow.advance(dt, surfaces, EDGES, 0.7);

      const keep = Math.exp(-dt / 1.25);
      const probe = 14;
      for (let i = 0; i < PLANKTON; i++) {
        let x = position[i * 2]!;
        let y = position[i * 2 + 1]!;
        const here = flow.sample(x, y);
        const vx = here.x;
        const vy = here.y;
        velocity[i * 2] = vx;
        velocity[i * 2 + 1] = vy;
        // Probe toward open water: a probe inside a card reads still water and
        // would fake a shear that lights every plankton along the face.
        const sx = surfaces.distanceAt(x + probe, y) > 0 ? probe : -probe;
        const sy = surfaces.distanceAt(x, y + probe) > 0 ? probe : -probe;
        const right = flow.sample(x + sx, y);
        const rx = right.x;
        const ry = right.y;
        const below = flow.sample(x, y + sy);
        const shear =
          Math.abs((below.x - vx) / sy + (ry - vy) / sx) +
          0.5 * Math.abs((rx - vx) / sx - (below.y - vy) / sy);
        let value = glow[i]! * keep;
        if (shear > THRESHOLD) value = Math.min(1.3, value + (shear - THRESHOLD) * 2.4 * dt);
        x += vx * dt + 6 * (random() - 0.5) * dt;
        y += vy * dt + 6 * (random() - 0.5) * dt;
        position[i * 2] = x;
        position[i * 2 + 1] = y;
        const contact = surfaces.collide(position, velocity, i, 3, 0, 1, dt);
        if (contact && contact.impact > 12) value = Math.min(1.3, value + contact.impact * 0.012);
        glow[i] = value;
        x = position[i * 2]!;
        y = position[i * 2 + 1]!;
        if (x > width + 4 || x < -4) {
          // Never wrap a local disturbance into another body of water.
          const wrap = surfaces.connected(0, grid.columns - 1);
          position[i * 2] = wrap ? (x > width ? 0 : width) : x > width ? width - 9 : 9;
          position[i * 2 + 1] = height * ((((i * 0.618034 + time * 0.059) % 1) + 1) % 1);
          glow[i] = 0;
        }
        if (y < 0 || y > height) position[i * 2 + 1] = Math.max(1, Math.min(height - 1, y));
      }
    },
    paint(target, { grid, time, special, age }) {
      const { columns, rows } = grid;
      for (let row = 0, i = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, i++) {
          target[i] =
            0.045 + 0.035 * smooth(0.45, 0.85, noise(column * 0.06 - time * 0.12, row * 0.11));
        }
      }
      for (let i = 0; i < PLANKTON; i++) {
        const light =
          glow[i]! +
          special *
            Math.exp(
              -(
                (position[i * 2]! / grid.width -
                  0.5 +
                  0.5 * Math.cos(age * 0.78) +
                  0.13 * Math.sin(time * 2 + position[i * 2 + 1]! * 0.025)) **
                2
              ) * 33,
            );
        const x = position[i * 2]!;
        const y = position[i * 2 + 1]!;
        stamp(target, grid, x, y, 2, 0.055 + 0.85 * light);
        if (light > 0.25) stamp(target, grid, x, y, 11, 0.16 * light);
      }
    },
    click(x, y) {
      flow.puff(x, y, 70, 170);
      excite(x, y, 80, 1.1);
    },
    type(x, y, strength) {
      flow.puff(x, y, 34, 70 * strength);
      excite(x, y, 40, 0.8 * strength);
    },
  };
}
