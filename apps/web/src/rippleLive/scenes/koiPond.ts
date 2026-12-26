import type { RippleGrid } from "../grid";
import { clamp, smooth, stamp } from "../sim/util";
import { createWaves } from "../sim/waves";
import type { SceneFrame, Simulation } from "./types";
import { wake } from "./water";

interface Koi {
  x: number;
  y: number;
  heading: number;
  phase: number;
  size: number;
  speed: number;
  turn: number;
}

function paintFish(field: Float32Array, grid: RippleGrid, fish: Koi, index: number) {
  const { x, y, heading, phase, size } = fish;
  const { columns, rows, cellWidth, cellHeight } = grid;
  const dx = Math.cos(heading);
  const dy = Math.sin(heading);
  const middleX = x - dx * size * 0.16;
  const middleY = y - dy * size * 0.16;
  const reach = 0.62 * size;
  const right = Math.min(columns, Math.ceil((middleX + reach) / cellWidth));
  const bottom = Math.min(rows, Math.ceil((middleY + reach) / cellHeight));
  const left = Math.max(0, Math.floor((middleX - reach) / cellWidth));
  const spread = 0.13 + 0.025 * Math.sin(phase);
  for (let row = Math.max(0, Math.floor((middleY - reach) / cellHeight)); row < bottom; row++) {
    const ry = ((row + 0.5) * cellHeight - y) / size;
    for (let column = left; column < right; column++) {
      const rx = ((column + 0.5) * cellWidth - x) / size;
      const t = 0.34 - rx * dx - ry * dy;
      if (t <= 0 || t >= 1) continue;
      // A bend travels back from the shoulders and widens into a forked tail.
      const bend = t * t * (0.135 * Math.sin(phase - 5.4 * t) + 0.055 * fish.turn);
      const side = ry * dx - rx * dy - bend;
      const offset = Math.abs(side);
      if (offset > 0.25) continue;
      const belly = Math.sqrt(Math.max(0, 1 - ((t - 0.39) / 0.4) ** 2));
      const radius = (0.184 - t * 0.163) * belly + 0.023;
      const body = smooth(radius + 0.018, radius - 0.025, offset) * smooth(0.82, 0.74, t);
      const spots = Math.sin(21 * t + index * 4 + side * 8) + 0.55 * Math.cos(32 * side - 10 * t);
      const scales = (0.52 + 0.42 * smooth(-0.15, 0.3, spots)) * (1 - (0.35 * offset) / radius);
      const fin = 1 - ((t - 0.27 - offset * 0.85) / 0.075) ** 2 - ((offset - spread) / 0.105) ** 2;
      const fan =
        smooth(0.64, 0.83, t) *
        smooth(0.05, 0, offset - 0.033 - (t - 0.73) * 0.58) *
        smooth(1.03, 0.94, t + 0.155 * smooth(0.09, 0, offset));
      const i = row * columns + column;
      field[i] = field[i]! + Math.max(body * scales, 0.6 * fin, 0.81 * fan);
    }
  }
}

export function createKoiPond(grid: RippleGrid): Simulation {
  const { width, height } = grid;
  const size = clamp(Math.min(width, height) * 0.46, 112, 186);
  function spawn(x: number, y: number, heading: number, scale: number, phase: number): Koi {
    return {
      x: x * width,
      y: y * height,
      heading,
      phase,
      size: size * scale,
      speed: 30,
      turn: 0,
    };
  }
  const fish = [
    spawn(0.23, 0.27, 0.05, 1.08, 0),
    spawn(0.17, 0.54, -0.27, 0.77, 1.7),
    spawn(0.74, 0.73, 3.5, 1.07, 3.4),
    spawn(0.85, 0.45, 3.24, 0.82, 5.1),
  ];
  if (width > 750) fish.push(spawn(0.38, 0.84, 5.3, 0.82, 6.8), spawn(0.68, 0.18, 2.4, 0.74, 8.5));
  const waves = createWaves();
  let bait: { x: number; y: number; until: number } | undefined;

  function swim(koi: Koi, index: number, frame: SceneFrame) {
    const { dt, time, pointer, surfaces } = frame;
    const { x, y, heading, size } = koi;
    const food = pointer.pressed && pointer.present ? pointer : bait;
    let desired = heading + 0.44 * Math.sin(time * 0.74 + index * 9);
    let speed = 26 + 7 * Math.cos(index + time * 0.65);
    desired += frame.scroll * 1.9;
    speed += 45 * frame.special;
    if (frame.special > 0 && !food) {
      const theta = frame.age * 1.56 + index * 0.5;
      const bearing = Math.atan2(
        height * (0.5 + 0.23 * Math.sin(theta)) - y,
        width * (0.5 + 0.17 * Math.cos(theta)) - x,
      );
      desired +=
        frame.special * Math.atan2(Math.sin(bearing - desired), Math.cos(bearing - desired));
    }
    if (food && surfaces.visible(x, y, food.x, food.y)) {
      const range = Math.hypot(food.x - x, food.y - y);
      desired = Math.atan2(food.y - y, food.x - x) + 1.45 * smooth(110, 24, range);
      speed += 38 * smooth(18, 165, range);
    } else if (pointer.present && Math.hypot(pointer.x - x, pointer.y - y) < 95) {
      desired = Math.atan2(y - pointer.y, x - pointer.x);
      speed += 32;
    }
    let best = -Infinity;
    let turn = 0;
    for (let n = -4; n <= 4; n++) {
      const angle = heading + n * 0.43;
      const reach = size * 0.49;
      const px = x + Math.cos(angle) * reach;
      const py = y + Math.sin(angle) * reach;
      const room = Math.min(
        px,
        width - px,
        py,
        height - py,
        surfaces.distanceAt(px, py),
        surfaces.distanceAt((x + px) * 0.5, (y + py) * 0.5),
      );
      let score =
        Math.cos(angle - desired) + 0.4 * Math.cos(angle - heading) - 3.5 * smooth(32, -12, room);
      for (const other of fish) {
        if (other !== koi)
          score -= 2 * smooth(size * 0.65, 0, Math.hypot(px - other.x, py - other.y));
      }
      if (score > best) {
        best = score;
        turn = n * 0.43;
      }
    }
    koi.turn += (turn - koi.turn) * Math.min(1, dt * 6);
    koi.heading += clamp(koi.turn * 2.2, -2.25, 2.25) * dt;
    koi.speed += (speed - koi.speed) * dt * 3;
    koi.phase += dt * (2.5 + koi.speed * 0.042);
    const bearing = koi.heading + 0.12 * Math.sin(koi.phase);
    const nx = clamp(x + Math.cos(bearing) * koi.speed * dt, 0.5, width - 0.5);
    const ny = clamp(y + Math.sin(bearing) * koi.speed * dt, 0.5, height - 0.5);
    if (!surfaces.isSolid(nx, ny)) {
      koi.x = nx;
      koi.y = ny;
    } else {
      const open = surfaces.nearestOpen(nx, ny);
      if (open) {
        koi.x = open.x;
        koi.y = open.y;
      }
    }
    const tail = heading - 0.18 * Math.sin(koi.phase - 5.4);
    waves.push(
      grid,
      x - Math.cos(tail) * size * 0.62,
      y - Math.sin(tail) * size * 0.62,
      16,
      dt * 18 * Math.sin(koi.phase),
    );
  }
  return {
    prepareSurfaces: waves.syncSurfaces,
    step(frame) {
      if (bait && frame.time >= bait.until) bait = undefined;
      for (let i = 0; i < fish.length; i++) swim(fish[i]!, i, frame);
      wake(waves, frame, 1.4);
      waves.step(frame.dt, grid, frame.surfaces, {
        speed: 97,
        margin: 4,
        damping: 0.92,
      });
    },
    paint(target, { time, special, age }) {
      if (special)
        for (let j = 0; j < 20; j++) {
          const a = age * 1.56 + j * 2.39;
          stamp(
            target,
            grid,
            width * (0.5 + 0.17 * Math.cos(a)),
            height * (0.5 + 0.23 * Math.sin(a)),
            8,
            special * 0.9,
          );
        }
      const { columns, rows } = grid;
      const h = waves.height;
      for (let i = 0; i < rows * columns; i++) {
        const slope =
          Math.abs(h[i]! - h[i + (i % columns === columns - 1 ? 0 : 1)]!) +
          Math.abs(h[i]! - h[i + (i < columns ? 0 : -columns)]!);
        target[i] = 0.055 + 0.5 * smooth(0.018, 0.3, slope);
      }
      for (let i = 0; i < fish.length; i++) paintFish(target, grid, fish[i]!, i);
      if (bait) stamp(target, grid, bait.x, bait.y, 8, Math.min(1, bait.until - time));
    },
    click(x, y, { time }) {
      bait = { x, y, until: time + 5 };
      waves.splash(grid, x, y, 18, 3);
    },
    type(x, y, strength) {
      waves.splash(grid, x, y, 12, 1.9 * strength);
    },
  };
}
