import type { RippleGrid } from "../grid";
import { clamp, createRandom, smooth, stamp, stroke } from "../sim/util";
import type { Simulation } from "./types";

export function createFireworks(grid: RippleGrid): Simulation {
  const { columns, rows, width, height, cellWidth } = grid;
  const random = createRandom(4509);
  const schedule = createRandom(384);
  const city = new Float32Array(columns * rows);
  const trails = new Float32Array(city.length);
  const horizon = Math.floor(rows * 0.83);
  let tower = 0;
  let end = 0;
  for (let c = 0; c < columns; c++) {
    if (c === end) {
      end += 2 + Math.floor(4 * random());
      tower = Math.floor(horizon * (0.7 + 0.26 * random()));
    }
    for (let r = 0; r <= horizon; r++) {
      const sky = 0.032 + 0.29 * (r / rows) ** 2 + (random() < 0.025 ? random() * 0.45 : 0);
      const windowLight = c < end - 1 && r > tower && random() < 0.21 ? random() * 0.54 : 0;
      city[r * columns + c] = r < tower ? sky : 0.02 + windowLight;
    }
  }
  const capacity = 360;
  const points = new Float32Array(2 * capacity);
  const speed = new Float32Array(2 * capacity);
  const life = new Float32Array(capacity);
  const light = new Float32Array(capacity);
  const shimmer = new Float32Array(capacity);
  let next = 0;
  let delay = 0.06;
  let launch = 0;
  let dragDelay = 0;

  function burst(x: number, y: number, count: number, radius: number, lift: number, draw = random) {
    const phase = draw() * Math.PI;
    for (let j = 0; j < count; j++) {
      const a = phase + 2.4 * j;
      const v = radius * (j % 3 === 0 ? 0.46 : 0.89 + 0.18 * draw());
      points[2 * next] = x;
      points[2 * next + 1] = y;
      speed[2 * next] = v * Math.cos(a);
      speed[2 * next + 1] = v * Math.sin(a) - lift;
      life[next] = (count < 12 ? 0.62 : 1.24) * (0.83 + draw() * 0.6);
      light[next] = 0.71 + draw() * 0.4;
      shimmer[next] = j;
      next = (next + 1) % capacity;
    }
  }

  return {
    step({ dt, surfaces, pointer, scroll, special }) {
      delay -= dt * (1 + 3.6 * special);
      if (delay < 0) {
        const u = (0.23 + launch * 0.56) % 1;
        const x = width * (0.12 + 0.76 * u);
        const y = height * (0.19 + schedule() * 0.28);
        const source = surfaces.nearestOpen(x, y);
        const size = Math.min(height * 0.57, width * 0.44) * (0.83 + 0.43 * schedule());
        if (source)
          burst(
            source.x,
            source.y,
            launch % 2 ? 40 : 54,
            size * (1 + 0.24 * special),
            size * 0.23,
            schedule,
          );
        delay += launch++ % 3 === 0 ? 0.54 : 1.01;
      }
      dragDelay -= dt;
      if (
        pointer.present &&
        dragDelay <= 0 &&
        (pointer.pressed || Math.hypot(pointer.vx, pointer.vy) > 85)
      ) {
        burst(pointer.x, pointer.y, pointer.pressed ? 7 : 3, 69, 17);
        dragDelay = 0.11;
      }
      const decay = Math.exp(-dt * 3.25);
      const drag = Math.exp(-dt * 1.86);
      for (let i = 0; i < trails.length; i++)
        trails[i] = surfaces.solid[i] ? 0 : trails[i]! * decay;
      for (let i = 0; i < capacity; i++) {
        if (life[i]! <= 0) continue;
        const k = i * 2;
        const x = points[k]!;
        const y = points[k + 1]!;
        life[i] = life[i]! - dt;
        speed[k] = speed[k]! * drag + scroll * 325 * dt;
        speed[k + 1] = speed[k + 1]! * drag + 120 * dt;
        points[k] = x + speed[k]! * dt;
        points[k + 1] = y + speed[k + 1]! * dt;
        const hit = surfaces.collide(points, speed, i, 3, 0.42, 0.86, dt);
        if (hit && hit.impact > 25) stamp(trails, grid, points[k]!, points[k + 1]!, 19, 0.56);
        if (!surfaces.isSolid(x, y)) {
          stroke(
            trails,
            grid,
            x,
            y,
            points[k]!,
            points[k + 1]!,
            0.68 * light[i]! * smooth(0, 0.48, life[i]!),
          );
        }
      }
    },
    paint(field, { time }) {
      for (let i = 0; i < field.length; i++) field[i] = city[i]! + Math.min(0.8, trails[i]!);
      for (let i = 0; i < capacity; i++) {
        if (life[i]! <= 0) continue;
        const glow =
          light[i]! * smooth(0, 0.62, life[i]!) * (0.91 + 0.23 * Math.sin(14 * time + shimmer[i]!));
        stamp(field, grid, points[2 * i]!, points[2 * i + 1]!, 3, glow);
        stamp(field, grid, points[2 * i]!, points[2 * i + 1]!, 17, 0.18 * glow);
      }
      // Compress the skyline and moving light into bands on the water.
      for (let r = horizon + 1; r < rows; r++) {
        const from = Math.max(0, horizon - 4 * (r - horizon));
        const wave = 2.2 * Math.sin(4 * r + 2.2 * time);
        for (let c = 0; c < columns; c++) {
          const u = clamp(c + wave + Math.sin(0.6 * c + time), 0, columns - 1);
          const j = from * columns + Math.floor(u);
          const strength = 0.28 + 0.17 * Math.cos(0.19 * c * cellWidth + time + 3 * r);
          const light = field[j]! + field[j + (u < columns - 1 ? 1 : 0)]!;
          field[r * columns + c] = Math.max(field[r * columns + c]!, 0.056 + light * strength);
        }
      }
    },
    click(x, y) {
      burst(x, y, 65, Math.min(375, height * 0.61), 72);
    },
    type(x, y, strength) {
      burst(x, y, 7, 42 + 62 * strength, 68);
    },
  };
}
