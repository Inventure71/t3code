import type { RippleSceneId } from "../rippleRotation";
import { MAX_GRID_CELLS, type RippleGrid } from "./grid";
import { createBrush } from "./interactions";
import { leviathan, caustics, falls } from "./scenes/currents";
import { murmuration, frost } from "./scenes/nature";
import { plate, echo, tesseract, city, fabric } from "./scenes/abstract";
import { fjord, compositionVIII, express } from "./scenes/paintings";
import { createArt } from "./scenes/art";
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
import { clamp, smooth } from "./sim/util";

const TRANSITION_SECONDS = 1.2;
const WARMUP_SECONDS = 1.5;
const FRAME = 1 / 24;
export const PALETTES = {
  leviathan: [3, 11, 26, 10, 114, 148, 165, 251, 255],
  caustics: [3, 17, 39, 14, 123, 147, 172, 255, 235],
  "hanging-falls": [7, 15, 37, 44, 107, 149, 201, 246, 255],
  murmuration: [18, 12, 39, 137, 69, 123, 255, 211, 168],
  frost: [8, 16, 45, 65, 112, 162, 210, 252, 255],
  "chladni-plate": [18, 9, 29, 143, 69, 37, 255, 224, 153],
  "echo-mapping": [3, 17, 21, 6, 117, 77, 145, 255, 212],
  tesseract: [9, 7, 32, 89, 61, 163, 235, 213, 255],
  "infinite-city": [16, 8, 35, 131, 57, 124, 255, 210, 155],
  "elastic-universe": [5, 9, 32, 57, 87, 172, 168, 250, 255],
  "the-scream": [24, 9, 31, 171, 56, 35, 255, 211, 142],
  "composition-viii": [19, 8, 34, 143, 53, 88, 255, 225, 164],
  "midnight-express": [5, 12, 34, 35, 84, 108, 255, 221, 139],
  "starry-night": [7, 12, 31, 48, 101, 178, 255, 227, 119],
  "great-wave": [8, 18, 30, 25, 100, 149, 255, 238, 199],
  rhone: [6, 14, 24, 55, 102, 122, 255, 214, 113],
  "orbital-loom": [18, 9, 32, 127, 44, 140, 255, 185, 143],
  "paper-gates": [21, 12, 30, 172, 60, 53, 255, 223, 145],
  "silk-peaks": [6, 20, 28, 54, 130, 139, 255, 230, 171],
  "golden-eclipse": [19, 9, 29, 160, 68, 51, 255, 213, 122],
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
  leviathan,
  caustics,
  "hanging-falls": falls,
  murmuration,
  frost,
  "chladni-plate": plate,
  "echo-mapping": echo,
  tesseract,
  "infinite-city": city,
  "elastic-universe": fabric,
  "the-scream": fjord,
  "composition-viii": compositionVIII,
  "midnight-express": express,

  "starry-night": createArt("starry-night"),
  "great-wave": createArt("great-wave"),
  rhone: createArt("rhone"),
  "orbital-loom": createArt("orbital-loom"),
  "paper-gates": createArt("paper-gates"),
  "silk-peaks": createArt("silk-peaks"),
  "golden-eclipse": createArt("golden-eclipse"),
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

const ABSENT: RipplePointer = {
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  present: false,
  pressed: false,
};

export function createRippleScene(initialScene: RippleSceneId, initialGrid: RippleGrid) {
  const surfaces = createSurfaces();
  const field = new Float32Array(MAX_GRID_CELLS);
  const density = new Uint8Array(MAX_GRID_CELLS);
  const previous = new Uint8Array(MAX_GRID_CELLS);
  const palette = Float32Array.from(PALETTES[initialScene]);
  const previousPalette = palette.slice();
  const frame: SceneFrame = {
    grid: initialGrid,
    surfaces,
    time: 0,
    dt: 0,
    scroll: 0,
    travel: 0,
    special: 0,
    age: 99,
    pointer: ABSENT,
  };
  let scene = initialScene;
  let brush: ReturnType<typeof createBrush>;
  let impulse = 0;
  let simulation: Simulation | undefined;
  let pendingClick: { x: number; y: number } | undefined;
  let pendingType: { x: number; y: number; strength: number } | undefined;
  let lastTime: number | undefined;
  let transitionAt = -Infinity;
  let sweep = false;

  function start(id: RippleSceneId, time: number): Simulation {
    const next = SIMULATIONS[id](frame.grid);
    brush = createBrush(id);
    frame.scroll = frame.travel = frame.special = 0;
    frame.age = 99;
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
    eventAge = 99,
  ) {
    const { grid } = frame;
    const cells = grid.columns * grid.rows;
    surfaces.update(solid, grid, revision);
    simulation ??= start(scene, time);
    frame.dt = lastTime === undefined ? 0 : Math.min(2 * FRAME, Math.max(0, time - lastTime));
    frame.time = time;
    frame.pointer = pointer;
    const dt = frame.dt;
    frame.scroll += (impulse - frame.scroll) * (1 - Math.exp(-dt * 13));
    frame.travel += dt * frame.scroll;
    impulse *= Math.exp(-dt * 3.1);
    frame.age = eventAge;
    frame.special = smooth(0, 1.35, eventAge) * (1 - smooth(5.8, 8, eventAge));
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
      if (point) {
        simulation.click(point.x, point.y, frame);
        brush.click(point.x, point.y);
      }
      pendingClick = undefined;
    }
    if (pendingType) {
      const point = surfaces.nearestOpen(pendingType.x, pendingType.y);
      if (point) {
        simulation.type(point.x, point.y, pendingType.strength, frame);
        brush.type(point.x, point.y, pendingType.strength);
      }
      pendingType = undefined;
    }
    lastTime = time;
    simulation.step(frame);
    brush.step(frame);
    field.fill(0, 0, cells);
    simulation.paint(field, frame);
    brush.paint(field, frame);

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
      pendingClick = pendingType = undefined;
      impulse = 0;
      scene = next;
      simulation = undefined;
    },
    /** Restarts the scene on the new grid, fading over from the old picture at the same place. */
    resize(grid: RippleGrid, animate: boolean, sameViewport = false) {
      const old = frame.grid;
      // Preserve screen positions on resize. When only glyph spacing changes,
      // both grids cover the same viewport and the whole frame should carry over.
      const dy = sameViewport ? old.rows / grid.rows : grid.cellHeight / old.cellHeight;
      const dx = sameViewport ? old.columns / grid.columns : grid.cellWidth / old.cellWidth;
      for (let row = 0, i = 0; row < grid.rows; row++) {
        const from = Math.floor((row + 0.5) * dy);
        for (let column = 0; column < grid.columns; column++, i++) {
          const at = Math.floor((column + 0.5) * dx);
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
    scroll(delta: number) {
      impulse = clamp(impulse + delta, -1.7, 1.7);
    },
    stopScroll() {
      impulse = frame.scroll = 0;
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
