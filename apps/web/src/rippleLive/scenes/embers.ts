import { MAX_GRID_COLUMNS, MAX_GRID_CELLS, type RippleGrid } from "../grid";
import { createFlow, type FlowEdges } from "../sim/flow";
import { createRandom, smooth, stamp } from "../sim/util";
import type { SceneFrame, Simulation } from "./types";

const EDGES: FlowEdges = {
  left: "wall",
  right: "wall",
  top: "open",
  bottom: "wall",
};
const MAX_SPARKS = 260;

/**
 * A smouldering bed whose heat drives real rising air. Sparks ride the plumes
 * with their own momentum: they strike the underside of a card, skate along it
 * to the edge and rise again past it, and the air above the card stays cooler.
 */
export function createEmbers(_grid: RippleGrid): Simulation {
  const flow = createFlow();
  const random = createRandom(7741);
  const fuel = new Float32Array(MAX_GRID_COLUMNS);
  const heat = new Float32Array(MAX_GRID_CELLS);
  const position = new Float32Array(MAX_SPARKS * 2);
  const velocity = new Float32Array(MAX_SPARKS * 2);
  const trail = new Float32Array(MAX_SPARKS * 2);
  const age = new Float32Array(MAX_SPARKS);
  const life = new Float32Array(MAX_SPARKS);
  const gesture = createRandom(8891);
  let count = 0;
  let spawnDebt = 0;

  function bed(x: number, time: number) {
    const shift = 0.16 * Math.sin(time * 0.22);
    return 0.12 + 0.23 * Math.cos(13 * x - shift * 3) ** 2 + 0.08 * Math.sin(29 * x + time * 0.6);
  }

  function gust(time: number) {
    return (0.5 + 0.5 * Math.sin(time * 0.43 + 0.72 * Math.sin(time * 0.18))) ** 2;
  }

  function spark(x: number, y: number, vx: number, vy: number, span: number) {
    if (count >= MAX_SPARKS) return;
    position[count * 2] = trail[count * 2] = x;
    position[count * 2 + 1] = trail[count * 2 + 1] = y;
    velocity[count * 2] = vx;
    velocity[count * 2 + 1] = vy;
    age[count] = 0;
    life[count] = span;
    count++;
  }

  function moveSparks({ dt, surfaces, grid }: SceneFrame) {
    for (let i = 0; i < count; i++) {
      age[i] = age[i]! + dt;
      const x = position[i * 2]!;
      const y = position[i * 2 + 1]!;
      trail[i * 2] = x;
      trail[i * 2 + 1] = y;
      const air = flow.sample(x, y);
      const follow = Math.min(1, 2.2 * dt);
      velocity[i * 2] =
        velocity[i * 2]! +
        (air.x - velocity[i * 2]!) * follow +
        21 * Math.sin(life[i]! * 314 + age[i]! * 25) * dt;
      velocity[i * 2 + 1] = velocity[i * 2 + 1]! + (air.y - 34 - velocity[i * 2 + 1]!) * follow;
      position[i * 2] = x + velocity[i * 2]! * dt;
      position[i * 2 + 1] = y + velocity[i * 2 + 1]! * dt;
      surfaces.collide(position, velocity, i, 3, 0.15, 0.94, dt);
      if (
        age[i]! > life[i]! ||
        position[i * 2 + 1]! < -6 ||
        position[i * 2]! < 0 ||
        position[i * 2]! > grid.width
      ) {
        count--;
        for (const array of [position, velocity, trail]) {
          array[i * 2] = array[count * 2]!;
          array[i * 2 + 1] = array[count * 2 + 1]!;
        }
        age[i] = age[count]!;
        life[i] = life[count]!;
        i--;
      }
    }
  }

  return {
    prepareSurfaces(grid, surfaces) {
      flow.resize(grid);
      flow.syncSurfaces(surfaces);
    },
    step(frame) {
      const { grid, dt, time, surfaces } = frame;
      const { columns, rows, cellWidth, cellHeight, width, height } = grid;
      flow.resize(grid);
      const rising = gust(time);
      for (let column = 0; column < columns; column++)
        fuel[column] = bed((column + 0.5) / columns, time);
      // The bed heats the air above it; hot air is buoyant.
      for (let row = 0, i = 0; row < rows; row++) {
        const y = (row + 0.5) * cellHeight;
        const depth = smooth(0.8, 0.97, y / height);
        for (let column = 0; column < columns; column++, i++) {
          if (depth > 0) heat[i] = Math.max(heat[i]!, depth * fuel[column]! * (1.2 + 1.3 * rising));
        }
      }
      const { u, v } = flow;
      const keepX = Math.exp(-0.4 * dt);
      const keepY = Math.exp(-0.25 * dt);
      for (let row = 0, i = 0; row < flow.rows; row++) {
        for (let column = 0; column < flow.columns; column++, i++) {
          if (flow.solid[i]) continue;
          const fine = row * 2 * columns + column * 2;
          const warm = heat[fine]! + (column * 2 + 1 < columns ? heat[fine + 1]! : 0);
          v[i] = v[i]! - (140 + 120 * frame.scroll + 203 * frame.special) * warm * dt;
          u[i] =
            u[i]! * keepX +
            dt *
              frame.special *
              (191 * Math.sin(row * 0.26 - time * 3) + 360 * (0.5 - column / flow.columns));
          v[i] = v[i]! * keepY;
        }
      }
      const { pointer } = frame;
      if (pointer.present) {
        const strength = pointer.pressed ? 1 : 0.5;
        flow.impulse(
          pointer.x,
          pointer.y,
          50,
          pointer.vx * strength * dt * 7,
          pointer.vy * strength * dt * 7,
        );
      }
      flow.advance(dt, surfaces, EDGES, 0.9);
      flow.carry(heat, dt, surfaces, Math.exp(-dt / 1.6));

      spawnDebt += dt * (5 + 38 * rising + 78 * frame.special);
      while (spawnDebt >= 1) {
        spawnDebt--;
        let x = width * random();
        for (let tries = 0; tries < 3 && bed(x / width, time) < 0.28; tries++) x = width * random();
        spark(
          x,
          height * (0.9 + 0.07 * random()),
          30 * (random() - 0.5),
          -(40 + 90 * random()),
          1.8 + 3.4 * random(),
        );
      }
      moveSparks(frame);
      void cellWidth;
    },
    paint(target, { grid, time }) {
      const { columns, rows, cellHeight, height } = grid;
      const rising = gust(time);
      for (let row = 0, i = 0; row < rows; row++) {
        const y = (row + 0.5) * cellHeight;
        const bank = Math.exp(-(((y / height - 0.95) / 0.07) ** 2));
        for (let column = 0; column < columns; column++, i++) {
          target[i] =
            0.055 +
            0.6 * bank * fuel[column]! * (0.85 + 0.3 * rising) +
            0.16 * smooth(0.04, 0.5, heat[i]!);
        }
      }
      for (let i = 0; i < count; i++) {
        const glow = smooth(0, 0.15, age[i]!) * (1 - smooth(0.55, 1, age[i]! / life[i]!));
        const flicker = 0.75 + 0.25 * Math.sin(time * 17 + life[i]! * 65);
        stamp(target, grid, position[i * 2]!, position[i * 2 + 1]!, 3, 1.05 * glow * flicker);
        stamp(target, grid, trail[i * 2]!, trail[i * 2 + 1]!, 3, 0.35 * glow);
      }
    },
    click(x, y) {
      flow.puff(x, y, 80, 240);
      for (let n = 0; n < 16; n++) {
        const angle = gesture() * 2 * Math.PI;
        const speed = 70 + 170 * gesture();
        spark(x, y, speed * Math.cos(angle), speed * Math.sin(angle) - 40, 1 + 1.8 * gesture());
      }
    },
    type(x, y, strength) {
      flow.impulse(x, y - 8, 26, 0, -50 * strength);
      const sparks = 1 + Math.round(5 * strength);
      for (let n = 0; n < sparks; n++) {
        spark(
          x + 24 * (gesture() - 0.5),
          y - 6,
          40 * (gesture() - 0.5),
          -(60 + 90 * gesture()),
          0.7 + 0.8 * gesture(),
        );
      }
    },
  };
}
