import type { RippleGrid } from "../grid";
import { createRandom, noise, smooth, stamp, stroke } from "../sim/util";
import type { Simulation } from "./types";

export function createMeteorShower(grid: RippleGrid): Simulation {
  const { width, height, columns, rows } = grid;
  const random = createRandom(9014);
  const stars = Array.from({ length: Math.ceil((width * height) / 1700) }, () => ({
    x: width * random(),
    y: height * random(),
    phase: 6.28 * random(),
    depth: random(),
  }));
  const dust = new Float32Array(columns * rows);
  const trails = new Float32Array(columns * rows);
  for (let row = 0, i = 0; row < rows; row++) {
    for (let c = 0; c < columns; c++, i++) {
      const ridge = 1.08 - (0.98 * c) / columns + 0.22 * (noise(c * 0.035, row * 0.05) - 0.5);
      dust[i] = 0.045 + smooth(0.34, 0, Math.abs(row / rows - ridge)) * (0.075 + 0.14 * random());
    }
  }
  const capacity = 104;
  const position = new Float32Array(2 * capacity);
  const velocity = new Float32Array(2 * capacity);
  const life = new Float32Array(capacity);
  const power = new Float32Array(capacity);
  let next = 0;
  let meteor = 0;
  let delay = 0;
  let tick = 0;

  function launch(x: number, y: number, vx: number, vy: number, seconds: number, light: number) {
    const i = light === 1 ? meteor : 8 + next;
    if (light === 1) meteor = (meteor + 1) % 8;
    else next = (next + 1) % (life.length - 8);
    position[i * 2] = x;
    position[i * 2 + 1] = y;
    velocity[i * 2] = vx;
    velocity[i * 2 + 1] = vy;
    life[i] = seconds;
    power[i] = light;
  }
  function burst(x: number, y: number, amount: number, speed: number, nx = 0, ny = 0) {
    for (let i = 0; i < amount; i++) {
      const a = (i + 0.31) * 2.4;
      const pace = speed * (0.65 + 0.35 * Math.cos(3.1 * i));
      launch(x, y, (Math.cos(a) + nx) * pace, (Math.sin(a) + ny) * pace, 0.6 + 0.025 * i, 0.61);
    }
  }
  return {
    step({ dt, pointer, surfaces, scroll, special }) {
      delay -= dt * (1 + 6 * special);
      if (delay <= 0) {
        const speed = special * 110 + 207 + 160 * random();
        const x = width * (0.22 + random() * 0.77);
        const y = random() * height * 0.53;
        const source = surfaces.nearestOpen(x, y);
        if (source)
          launch(source.x, source.y, -speed, speed * (0.46 + 0.25 * random()), 1.2 + random(), 1);
        delay += 0.41 + 0.42 * random();
      }
      tick -= dt;
      if (
        pointer.present &&
        tick <= 0 &&
        (pointer.pressed || Math.hypot(pointer.vx, pointer.vy) > 60)
      ) {
        launch(pointer.x, pointer.y, 0.3 * pointer.vx - 40, 0.3 * pointer.vy + 24, 0.6, 0.68);
        tick = pointer.pressed ? 0.065 : 0.17;
      }
      for (const star of stars) {
        star.x = (star.x + width - dt * (2 + star.depth * 5)) % width;
        if (pointer.present) {
          const d = Math.hypot(pointer.x - star.x, pointer.y - star.y);
          const pull = smooth(125, 12, d) * dt;
          star.x += (star.x - pointer.x) * pull;
          star.y += (star.y - pointer.y) * pull;
        }
        star.y = (star.y + height) % height;
      }
      const decay = Math.exp(-dt * 2.2);
      for (let i = 0; i < trails.length; i++)
        trails[i] = surfaces.solid[i] ? 0 : trails[i]! * decay;
      for (let i = 0; i < life.length; i++) {
        if (life[i]! <= 0) continue;
        const k = i * 2;
        const x = position[k]!;
        const y = position[k + 1]!;
        life[i] = life[i]! - dt;
        if (power[i]! < 1) velocity[k + 1] = velocity[k + 1]! + dt * 54;
        velocity[k] = velocity[k]! + dt * scroll * 322;
        position[k] = x + velocity[k]! * dt;
        position[k + 1] = y + velocity[k + 1]! * dt;
        const hit = surfaces.collide(position, velocity, i, 3, 0.35, 0.87, dt);
        if (hit && power[i] === 1) {
          burst(position[k]!, position[k + 1]!, 7, 72, hit.nx, hit.ny);
          life[i] = 0;
        }
        if (!surfaces.isSolid(x, y))
          stroke(
            trails,
            grid,
            x,
            y,
            position[k]!,
            position[k + 1]!,
            power[i]! * smooth(0, 0.42, life[i]!),
          );
      }
    },
    paint(target, { time }) {
      for (let i = 0; i < dust.length; i++) target[i] = dust[i]! + Math.min(0.88, trails[i]!);
      for (const star of stars) {
        const glow = star.depth * (0.6 + 0.3 * Math.sin(time * 1.8 + star.phase));
        stamp(target, grid, star.x, star.y, 2, glow);
        if (glow > 0.7) stamp(target, grid, star.x, star.y, 18, glow * 0.24);
      }
      for (let i = 0; i < life.length; i++) {
        if (life[i]! <= 0) continue;
        const light = power[i]! * smooth(0, 0.34, life[i]!);
        stamp(target, grid, position[2 * i]!, position[2 * i + 1]!, 3, 1.3 * light);
        stamp(target, grid, position[2 * i]!, position[2 * i + 1]!, 19, 0.29 * light);
      }
    },
    click(x, y) {
      burst(x, y, 16, 152);
    },
    type(x, y, strength) {
      burst(x, y, 4, 36 + strength * 42, 0, -0.95);
    },
  };
}
