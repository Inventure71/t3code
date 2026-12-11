import type { RippleSceneId } from "../rippleRotation";
import { MAX_GRID_CELLS, type RippleGrid } from "./grid";
import { createAurora } from "./scenes/aurora";
import { createBioluminescentTide } from "./scenes/bioluminescentTide";
import { createBreakwater } from "./scenes/breakwater";
import { createClouds } from "./scenes/clouds";
import { createEmbers } from "./scenes/embers";
import { createLavaLamp } from "./scenes/lavaLamp";
import { createLine } from "./scenes/line";
import { createMagneticDust } from "./scenes/magneticDust";
import { createRain } from "./scenes/rain";
import { createSea } from "./scenes/sea";
import { createShore } from "./scenes/shore";
import type { RipplePointer, SceneFrame, Simulation, SimulationFactory } from "./scenes/types";
import { createSurfaces } from "./sim/surfaces";
import { smooth } from "./sim/util";

const TRANSITION_SECONDS = 1.2;
const WARMUP_SECONDS = 1.5;
const FRAME = 1 / 24;
/** Cards keep a faint, calm trace of the scene so text over them stays readable. */
const UNDER_SURFACE = 0.22;
/**
 * Material pressed against a card fades over the last cell or so before the face,
 * so contact reads as a soft edge rather than an outline traced in bright glyphs.
 */
const SKIN_INNER = 2;
const SKIN_OUTER = 18;
const SKIN_FLOOR = 0.42;

function skin(distance: number) {
  return SKIN_FLOOR + (1 - SKIN_FLOOR) * smooth(SKIN_INNER, SKIN_OUTER, distance);
}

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
  "lava-lamp": [24, 13, 30, 152, 49, 87, 255, 195, 141],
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
  let simulation = start(initialScene, 0);
  let lastTime: number | undefined;
  let transitionAt = -Infinity;

  function start(id: RippleSceneId, time: number): Simulation {
    const next = SIMULATIONS[id](frame.grid);
    // Run the scene briefly so it opens mid-motion rather than from rest.
    frame.pointer = ABSENT;
    frame.dt = FRAME;
    for (let elapsed = WARMUP_SECONDS; elapsed > 0; elapsed -= FRAME) {
      frame.time = time - elapsed;
      next.step(frame);
    }
    frame.time = time;
    return next;
  }

  function sample(time: number, pointer: RipplePointer = ABSENT, solid?: Uint8Array) {
    const { grid } = frame;
    const cells = grid.columns * grid.rows;
    surfaces.update(solid, grid);
    frame.dt = lastTime === undefined ? 0 : Math.min(2 * FRAME, Math.max(0, time - lastTime));
    frame.time = time;
    frame.pointer = pointer;
    lastTime = time;
    simulation.step(frame);
    field.fill(0, 0, cells);
    simulation.paint(field, frame);

    const blend = smooth(0, TRANSITION_SECONDS, time - transitionAt);
    const { cards, distance } = surfaces;
    const blocked = surfaces.any;
    for (let i = 0; i < cells; i++) {
      let value = 255 * field[i]!;
      if (blocked) {
        const d = distance[i]!;
        if (cards[i]) value *= UNDER_SURFACE;
        else if (d < SKIN_OUTER) value *= skin(d);
      }
      if (blend < 1) value = previous[i]! + (value - previous[i]!) * blend;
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
      transitionAt = animate ? time : -Infinity;
      scene = next;
      simulation = start(next, time);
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
      transitionAt = animate ? frame.time : -Infinity;
      frame.grid = grid;
      surfaces.update(undefined, grid);
      simulation = start(scene, frame.time);
    },
    click(x: number, y: number) {
      simulation.click(x, y, frame);
    },
    type(x: number, y: number, strength: number) {
      simulation.type(x, y, strength, frame);
    },
    /** Forgets the frame clock so the next frame after a pause has no catch-up. */
    pause() {
      lastTime = undefined;
    },
  };
}

export type RippleScene = ReturnType<typeof createRippleScene>;
