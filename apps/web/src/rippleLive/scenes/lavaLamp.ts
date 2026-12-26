import type { RippleGrid } from "../grid";
import { clamp, smooth } from "../sim/util";
import type { Simulation } from "./types";

export function createLavaLamp(grid: RippleGrid): Simulation {
  const { width, height, columns, rows, cellWidth, cellHeight } = grid;
  const unit = Math.min(width * 0.21, height * 0.2, Math.sqrt(width * height) * 0.119);
  const count = clamp(Math.round(5 + (3 * width) / height), 6, 14);
  const capacity = count + 12;
  const position = new Float32Array(capacity * 2);
  const velocity = new Float32Array(capacity * 2);
  const heat = new Float32Array(capacity);
  const radius = new Float32Array(capacity);
  const life = new Float32Array(capacity);
  let next = count;
  for (let i = 0; i < count; i++) {
    position[2 * i] = ((i + 0.5) * width) / count;
    position[2 * i + 1] = ((0.16 + 0.618 * i) % 1) * height;
    heat[i] = i % 2 ? -1 : 1;
    radius[i] = unit * (0.7 + 0.405 * Math.cos(i * 2.4 + 0.7));
  }

  function drop(x: number, y: number, size: number) {
    position[next * 2] = x;
    position[next * 2 + 1] = y;
    velocity[next * 2] = 15 * Math.sin(next * 12.8);
    velocity[next * 2 + 1] = -48;
    radius[next] = size;
    heat[next] = 1;
    life[next] = 4;
    next = next + 1 === capacity ? count : next + 1;
  }

  // Overlapping compact kernels form a single surface, including the necks between drops.
  function lobe(field: Float32Array, x: number, y: number, w: number, h: number, weight: number) {
    const left = Math.max(0, Math.floor((x - w) / cellWidth));
    const right = Math.min(columns, Math.ceil((x + w) / cellWidth));
    const bottom = Math.min(rows, Math.ceil((y + h) / cellHeight));
    for (let row = Math.max(0, Math.floor((y - h) / cellHeight)); row < bottom; row++) {
      const strip = 1 - (((row + 0.5) * cellHeight - y) / h) ** 2;
      for (let col = left; col < right; col++) {
        const d = strip - (((col + 0.5) * cellWidth - x) / w) ** 2;
        const index = row * columns + col;
        if (d > 0) field[index] = field[index]! + weight * d * d;
      }
    }
  }

  return {
    step({ time, dt, surfaces, pointer, special, scroll }) {
      for (let i = 0; i < capacity; i++) {
        if (i >= count) {
          if (life[i]! <= 0) continue;
          life[i] = life[i]! - dt;
        }
        const k = 2 * i;
        const x = position[k]!;
        const y = position[k + 1]!;
        const r = radius[i]!;
        const phase = i * 4.1 + time * 0.58;
        const depth = y / height;
        const lane = ((i + 0.5) * width) / count;
        let vx = Math.sin(phase) * unit * 0.31 + (i < count ? (lane - x) * 0.22 : 0);
        let vy =
          unit * (0.86 * scroll - 1.6 * special * Math.exp(-32 * (x / width - 0.5) ** 2)) -
          heat[i]! * (0.43 * unit + 15 - 0.19 * r);
        if (pointer.present) {
          const dx = pointer.x - x;
          const dy = pointer.y - y;
          const grip = smooth(2.6 * unit, 0, Math.hypot(dx, dy));
          const pull = pointer.pressed ? 3.8 : -0.65;
          vx += grip * (pull * dx + clamp(pointer.vx, -300, 300) * 0.42);
          vy += grip * (pull * dy + clamp(pointer.vy, -300, 300) * 0.42);
        }
        velocity[k] = velocity[k]! + (vx - velocity[k]!) * dt * 3;
        velocity[k + 1] = velocity[k + 1]! + (vy - velocity[k + 1]!) * dt * 3;
        position[k] = clamp(x + dt * velocity[k]!, 0, width);
        position[k + 1] = clamp(y + dt * velocity[k + 1]!, 0, height);
        const hit = surfaces.collide(position, velocity, i, 0.38 * r, 0.05, 0.96, dt);
        if (hit && Math.abs(hit.ny) > 0.55) {
          const end = surfaces.nearerEnd(
            position[k]!,
            position[k + 1]! - hit.ny * (0.38 * r + cellHeight),
          );
          velocity[k] = velocity[k]! + Math.sign(end) * dt * unit * 4.6;
          heat[i] = clamp(heat[i]! - hit.ny * dt * 0.94, -1, 1);
          if (Math.abs(heat[i]!) < 0.08) heat[i] = -Math.sign(hit.ny) * 0.72;
        }
        if (depth < 0.095) heat[i] = Math.max(-1, heat[i]! - dt * 1.3);
        if (depth > 0.9) heat[i] = Math.min(1, heat[i]! + dt * 1.45);
      }
    },
    paint(field, { time, surfaces }) {
      for (let col = 0; col < columns; col++) {
        const u = (col + 0.5) / columns;
        const wave = Math.sin(14 * u + time * 0.63) + 0.5 * Math.sin(27 * u - time);
        const bottom = unit * (1.12 + 0.36 * wave);
        const top = unit * (0.64 - 0.33 * wave);
        for (let row = 0; row < rows; row++) {
          const y = (row + 0.5) * cellHeight;
          field[row * columns + col] = Math.max(0, 1 - y / top, 1 - (height - y) / bottom) ** 2;
        }
      }
      for (let i = 0; i < capacity; i++) {
        const size = radius[i]! * (i < count ? 1 : smooth(0, 1.5, life[i]!));
        if (size < 1) continue;
        const x = position[2 * i]!;
        const y = position[2 * i + 1]!;
        const stretch = 1.11 + 0.15 * Math.sin(time * 1.31 + i * 1.7);
        const bend = Math.sin(time * 0.86 + 3.25 * i);
        lobe(field, x, y, (1.34 * size) / stretch, 1.26 * size * stretch, 1.1);
        lobe(field, x + 0.26 * size * bend, y + size * heat[i]!, 0.67 * size, size, 0.69);
      }
      for (let row = 0, i = 0; row < rows; row++) {
        const warmth = (0.11 * row) / rows;
        let left = 0;
        for (let col = 0; col < columns; col++, i++) {
          const mass = field[i]!;
          const slope = (col ? mass - left : 0) + (row + 1 < rows ? field[i + columns]! - mass : 0);
          left = mass;
          if (surfaces.solid[i]) continue;
          if (!mass) {
            field[i] = 0.035;
            continue;
          }
          const v = surfaces.any
            ? mass * (0.38 + 0.62 * smooth(0, 16, surfaces.distance[i]!))
            : mass;
          const skin = smooth(0.13, 0.36, v);
          const rim = smooth(0.17, 0.31, v) * smooth(0.59, 0.31, v);
          field[i] =
            0.035 +
            0.21 * smooth(0, 0.3, v) +
            skin * (0.21 + warmth + 0.25 * smooth(0.5, 1.19, v) + clamp(slope, -0.13, 0.15)) +
            rim * (0.3 + clamp(0.95 * slope, -0.07, 0.25));
        }
      }
    },
    click(x, y) {
      drop(x, y, unit * 0.65);
    },
    type(x, y, strength) {
      drop(x, y, 10 + strength * 12);
    },
  };
}
