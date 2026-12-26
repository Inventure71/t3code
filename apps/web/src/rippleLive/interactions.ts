import type { RippleSceneId } from "../rippleRotation";
import { clamp, createRandom, stamp, stroke } from "./sim/util";
import type { SceneFrame } from "./scenes/types";

// Small, local material released by a stroke or keystroke. Large responses
// (refraction, swarms, etc.) belong to each scene's own simulation.
type Material =
  | "foam"
  | "spark"
  | "grain"
  | "snow"
  | "ion"
  | "coil"
  | "ink"
  | "wire"
  | "bloom"
  | "steam";
type Gesture = [material: Material, spread: number, gravity: number, spin: number];
const gestures: Record<RippleSceneId, Gesture> = {
  leviathan: ["foam", 74, -56, 0.8],
  caustics: ["coil", 53, -14, 3.8],
  "hanging-falls": ["foam", 136, 308, 0],
  sea: ["foam", 89, 90, 0.1],
  shore: ["foam", 117, 18, -0.5],
  breakwater: ["foam", 152, 360, 0],
  rain: ["grain", 94, 238, 0],
  "bioluminescent-tide": ["spark", 59, -10, 2.4],
  "koi-pond": ["grain", 38, 54, 0.25],
  "moon-jellies": ["foam", 50, -110, 1.3],
  murmuration: ["ink", 125, -40, 1.4],
  frost: ["snow", 74, 47, 0.25],
  aurora: ["ion", 56, -116, 0.4],
  clouds: ["steam", 54, -32, 0.8],
  embers: ["spark", 107, -153, 0.6],
  dunes: ["grain", 110, 200, -0.56],
  "night-garden": ["bloom", 53, -22, 1.6],
  "meteor-shower": ["spark", 158, 96, 0.17],
  snowfall: ["snow", 64, 91, 1.36],
  fireworks: ["spark", 139, 94, -0.41],
  "chladni-plate": ["grain", 95, 0, 2.1],
  "echo-mapping": ["ion", 98, 0, 0],
  tesseract: ["wire", 90, 0, 0],
  "infinite-city": ["wire", 85, -105, 0],
  "elastic-universe": ["coil", 98, 0, -3.3],
  line: ["ion", 92, 0, 0.6],
  "magnetic-dust": ["coil", 118, 0, 4.2],
  "lava-lamp": ["steam", 41, -89, -1.7],
  "circuit-board": ["wire", 126, 0, 0],
  "event-horizon": ["coil", 137, 12, -4.7],
  "the-scream": ["ink", 98, -10, -1.4],
  "composition-viii": ["bloom", 79, 0, 2.6],
  "midnight-express": ["steam", 64, -87, -0.4],
  "starry-night": ["coil", 75, -10, -3.2],
  "great-wave": ["foam", 112, 190, 0.24],
  rhone: ["ink", 60, 22, 0],
  "orbital-loom": ["coil", 78, 0, 5.1],
  "paper-gates": ["wire", 74, 69, 0],
  "silk-peaks": ["steam", 69, -12, 0.55],
  "golden-eclipse": ["ion", 128, -11, 0.83],
};

export function createBrush(id: RippleSceneId) {
  const [kind, speed, gravity, spin] = gestures[id],
    random = createRandom(43 + Math.round(speed * 7 + gravity));
  const N = 100,
    pos = new Float32Array(2 * N),
    vel = new Float32Array(2 * N),
    life = new Float32Array(N);
  let head = 0,
    carry = 0;
  function release(x: number, y: number, n: number, power: number, dx = 0, dy = 0) {
    for (let k = 0; k < n; k++) {
      const j = head++ % N,
        i = 2 * j;
      const a =
        kind === "wire"
          ? (Math.floor(random() * 4) * Math.PI) / 2
          : kind === "snow"
            ? (Math.floor(random() * 6) * Math.PI) / 3
            : kind === "bloom"
              ? k * 2.39996
              : random() * Math.PI * 2;
      const v = speed * (0.5 + random() * 0.72) * power;
      pos[i] = x;
      pos[i + 1] = y;
      vel[i] = Math.cos(a) * v + dx;
      vel[i + 1] = (gravity > 70 ? -Math.abs(Math.sin(a)) : Math.sin(a)) * v + dy;
      life[j] = (0.38 + 0.55 * random()) * (kind === "steam" ? 1.4 : 1);
    }
  }
  return {
    click(x: number, y: number) {
      // Leave the impact to the scene when its own simulation already ejects
      // material. Duplicate bursts would obscure the different behaviours.
      if (
        [
          "hanging-falls",
          "fireworks",
          "embers",
          "meteor-shower",
          "dunes",
          "rain",
          "snowfall",
          "moon-jellies",
          "bioluminescent-tide",
          "breakwater",
          "event-horizon",
        ].includes(id)
      )
        return;
      release(x, y, kind === "grain" ? 16 : kind === "wire" ? 7 : 5, 0.94);
    },
    type(x: number, y: number, s: number) {
      release(x, y, Math.ceil(2 + s * 5), 0.38 + 0.4 * s, 0, -32);
    },
    step({ pointer: p, dt, scroll, surfaces }: SceneFrame) {
      if (p.present) {
        const v = Math.min(1, Math.hypot(p.vx, p.vy) / 540);
        carry += dt * (2 + v * 22 + (p.pressed ? 21 : 0));
        if (carry >= 1) {
          release(
            p.x,
            p.y,
            Math.floor(carry),
            0.22 + 0.42 * v,
            clamp(p.vx * 0.12, -90, 90),
            clamp(p.vy * 0.12, -90, 90),
          );
          carry %= 1;
        }
      }
      const turn = spin * dt,
        c = Math.cos(turn),
        s = Math.sin(turn),
        drag = Math.exp(-dt * (kind === "grain" ? 3.1 : 1.55));
      for (let j = 0; j < N; j++) {
        if (life[j]! <= 0) continue;
        life[j] = life[j]! - dt;
        const i = 2 * j,
          x = vel[i]!,
          y = vel[i + 1]!;
        vel[i] =
          (x * c - y * s) * drag + dt * (kind === "snow" ? 21 * Math.sin(j + life[j]! * 11) : 0);
        vel[i + 1] = (y * c + x * s) * drag + dt * (gravity - scroll * 112);
        pos[i] = pos[i]! + dt * vel[i]!;
        pos[i + 1] = pos[i + 1]! + dt * vel[i + 1]!;
        if (surfaces.any) surfaces.collide(pos, vel, j, 4, kind === "foam" ? 0.55 : 0.25, 0.89, dt);
      }
    },
    paint(target: Float32Array, { grid }: SceneFrame) {
      for (let j = 0; j < N; j++) {
        if (life[j]! <= 0) continue;
        const x = pos[2 * j]!,
          y = pos[2 * j + 1]!,
          a = Math.min(0.74, life[j]! * 1.52);
        if (kind === "ion" || kind === "wire" || kind === "ink" || kind === "spark") {
          const l = kind === "ink" ? 0.16 : 0.09;
          stroke(target, grid, x, y, x - l * vel[2 * j]!, y - l * vel[2 * j + 1]!, a * 0.7);
        } else if (kind === "steam") stamp(target, grid, x, y, 23, a * 0.26);
        else stamp(target, grid, x, y, kind === "foam" ? 11 : 9, a);
      }
    },
  };
}
