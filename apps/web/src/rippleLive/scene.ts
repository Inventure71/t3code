import type { RippleSceneId } from "../rippleRotation";
import { MAX_GRID_CELLS, type RippleGrid } from "./grid";
import { createAurora } from "./scenes/aurora";
import { createBioluminescentTide } from "./scenes/bioluminescentTide";
import { createBreakwater } from "./scenes/breakwater";
import { createCircuitBoard } from "./scenes/circuitBoard";
import { createClouds } from "./scenes/clouds";
import { createDunes } from "./scenes/dunes";
import { createEmbers } from "./scenes/embers";
import { createEventHorizon } from "./scenes/eventHorizon";
import { createFireworks } from "./scenes/fireworks";
import { createKoiPond } from "./scenes/koiPond";
import { createLavaLamp } from "./scenes/lavaLamp";
import { createLine } from "./scenes/line";
import { createMagneticDust } from "./scenes/magneticDust";
import { createMeteorShower } from "./scenes/meteorShower";
import { createMoonJellies } from "./scenes/moonJellies";
import { createNightGarden } from "./scenes/nightGarden";
import { createRain } from "./scenes/rain";
import { createSea } from "./scenes/sea";
import { createShore } from "./scenes/shore";
import { createSnowfall } from "./scenes/snowfall";
import type { RipplePointer, SceneFrame, Simulation, SimulationFactory } from "./scenes/types";
import { createSurfaces } from "./sim/surfaces";
import { smooth } from "./sim/util";

const TRANSITION_SECONDS = 1.2;
const WARMUP_SECONDS = 1.5;
const FRAME = 1 / 24;
export const PALETTES = {
  aurora: [13, 15, 31, 38, 92, 105, 191, 248, 222],
  clouds: [17, 16, 29, 81, 72, 114, 233, 222, 255],
  sea: [10, 18, 27, 24, 88, 105, 170, 240, 237],
  shore: [10, 19, 28, 38, 100, 107, 194, 244, 230],
  breakwater: [10, 17, 27, 37, 103, 115, 193, 243, 234],
  line: [16, 14, 32, 69, 49, 120, 239, 224, 255],
  embers: [22, 15, 26, 105, 48, 50, 255, 217, 173],
  rain: [13, 15, 30, 47, 72, 123, 204, 222, 255],
  "magnetic-dust": [21, 12, 24, 99, 55, 60, 255, 215, 164],
  "bioluminescent-tide": [4, 15, 25, 16, 95, 98, 148, 255, 221],
  "lava-lamp": [25, 8, 39, 203, 47, 55, 255, 219, 129],
  "koi-pond": [19, 15, 28, 116, 52, 55, 255, 225, 182],
  dunes: [23, 16, 19, 108, 69, 32, 255, 233, 165],
  "night-garden": [7, 21, 24, 36, 95, 71, 207, 255, 193],
  "meteor-shower": [10, 13, 35, 48, 68, 130, 213, 243, 255],
  "circuit-board": [17, 12, 32, 80, 54, 123, 238, 211, 255],
  "moon-jellies": [5, 14, 33, 25, 117, 139, 173, 255, 247],
  "event-horizon": [11, 10, 25, 145, 71, 37, 255, 237, 177],
  snowfall: [9, 15, 33, 65, 103, 140, 224, 252, 255],
  fireworks: [15, 9, 35, 122, 49, 114, 255, 213, 192],
} satisfies Record<RippleSceneId, readonly number[]>;

const SIMULATIONS: Record<RippleSceneId, SimulationFactory> = {
  aurora: createAurora,
  clouds: createClouds,
  sea: createSea,
  shore: createShore,
  breakwater: createBreakwater,
  line: createLine,
  embers: createEmbers,
  rain: createRain,
  "magnetic-dust": createMagneticDust,
  "bioluminescent-tide": createBioluminescentTide,
  "lava-lamp": createLavaLamp,
  "koi-pond": createKoiPond,
  dunes: createDunes,
  "night-garden": createNightGarden,
  "meteor-shower": createMeteorShower,
  "circuit-board": createCircuitBoard,
  "moon-jellies": createMoonJellies,
  "event-horizon": createEventHorizon,
  snowfall: createSnowfall,
  fireworks: createFireworks,
};

const ABSENT: RipplePointer = { x: 0, y: 0, vx: 0, vy: 0, present: false, pressed: false };

export function createRippleScene(initialScene: RippleSceneId, initialGrid: RippleGrid) {
  const surfaces = createSurfaces();
  const field = new Float32Array(MAX_GRID_CELLS);
  const density = new Uint8Array(MAX_GRID_CELLS);
  const previous = new Uint8Array(MAX_GRID_CELLS);
  const palette = Float32Array.from(PALETTES[initialScene]);
  const previousPalette = palette.slice();
  const frame: SceneFrame = { grid: initialGrid, surfaces, time: 0, dt: 0, pointer: ABSENT };
  let scene = initialScene;
  let simulation: Simulation | undefined;
  let pendingClick: { x: number; y: number } | undefined;
  let pendingType: { x: number; y: number; strength: number } | undefined;
  let lastTime: number | undefined;
  let transitionAt = -Infinity;
  let sweep = false;

  function start(id: RippleSceneId, time: number): Simulation {
    const next = SIMULATIONS[id](frame.grid);
    // Run the scene briefly so it opens mid-motion rather than from rest.
    frame.pointer = ABSENT;
    frame.dt = 2 * FRAME;
    for (let n = WARMUP_SECONDS / frame.dt; n > 0; n--) {
      frame.time = time - n * frame.dt;
      next.step(frame);
    }
    frame.time = time;
    return next;
  }

  function sample(
    time: number,
    pointer: RipplePointer = ABSENT,
    solid?: Uint8Array,
    revision?: number,
  ) {
    const { grid } = frame;
    const cells = grid.columns * grid.rows;
    surfaces.update(solid, grid, revision);
    simulation ??= start(scene, time);
    frame.dt = lastTime === undefined ? 0 : Math.min(2 * FRAME, Math.max(0, time - lastTime));
    frame.time = time;
    frame.pointer = pointer;
    if (pointer.present && surfaces.isSolid(pointer.x, pointer.y)) {
      const edge = surfaces.nearestOpen(pointer.x, pointer.y);
      frame.pointer =
        edge && (pointer.pressed || surfaces.distanceAt(pointer.x, pointer.y) > -20)
          ? { ...pointer, ...edge }
          : ABSENT;
    }
    if (pendingClick || pendingType || pointer.present)
      simulation.prepareSurfaces?.(grid, surfaces);
    if (pendingClick) {
      const point = surfaces.nearestOpen(pendingClick.x, pendingClick.y);
      if (point) simulation.click(point.x, point.y, frame);
      pendingClick = undefined;
    }
    if (pendingType) {
      const point = surfaces.nearestOpen(pendingType.x, pendingType.y);
      if (point) simulation.type(point.x, point.y, pendingType.strength, frame);
      pendingType = undefined;
    }
    lastTime = time;
    simulation.step(frame);
    field.fill(0, 0, cells);
    simulation.paint(field, frame);

    const blend = smooth(0, TRANSITION_SECONDS, time - transitionAt);
    const blocked = surfaces.any;
    for (let i = 0; i < cells; i++) {
      if (blocked && surfaces.solid[i]) {
        density[i] = 0;
        continue;
      }
      let value = 255 * field[i]!;
      if (blend < 1) {
        const offset = sweep
          ? 0.31 * ((i % grid.columns) / grid.columns + 0.32 * Math.sin((i / cells) * 7))
          : 0;
        const mix = sweep ? smooth(0.1 + offset, 0.65 + offset, blend) : blend;
        value = previous[i]! + (value - previous[i]!) * mix;
      }
      density[i] = value < 0 ? 0 : value > 255 ? 255 : value;
    }
    const target = PALETTES[scene];
    for (let index = 0; index < palette.length; index++) {
      const from = previousPalette[index]!;
      palette[index] = from + (target[index]! - from) * blend;
    }
    return density;
  }

  return {
    palette,
    sample,
    get id() {
      return scene;
    },
    select(next: RippleSceneId, time: number, animate: boolean) {
      if (next === scene) return;
      previous.set(density);
      previousPalette.set(palette);
      sweep = true;
      transitionAt = animate ? time : -Infinity;
      scene = next;
      simulation = undefined;
    },
    /** Restarts the scene on the new grid, fading over from the old picture at the same place. */
    resize(grid: RippleGrid, animate: boolean) {
      const old = frame.grid;
      for (let row = 0, i = 0; row < grid.rows; row++) {
        const from = Math.floor(((row + 0.5) * grid.cellHeight) / old.cellHeight);
        for (let column = 0; column < grid.columns; column++, i++) {
          const at = Math.floor(((column + 0.5) * grid.cellWidth) / old.cellWidth);
          previous[i] = from < old.rows && at < old.columns ? density[from * old.columns + at]! : 0;
        }
      }
      density.set(previous.subarray(0, grid.columns * grid.rows));
      previousPalette.set(palette);
      sweep = false;
      transitionAt = animate ? frame.time : -Infinity;
      frame.grid = grid;
      simulation = undefined;
    },
    click(x: number, y: number) {
      pendingClick = { x, y };
    },
    type(x: number, y: number, strength: number) {
      pendingType = { x, y, strength };
    },
    /** Forgets the frame clock so the next frame after a pause has no catch-up. */
    pause() {
      lastTime = undefined;
    },
  };
}

export type RippleScene = ReturnType<typeof createRippleScene>;
