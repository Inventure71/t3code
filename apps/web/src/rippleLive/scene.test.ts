import { expect, it } from "vite-plus/test";

import { RIPPLE_SCENES } from "../rippleRotation";
import { createRippleGrid, MAX_GRID_CELLS, type RippleGrid } from "./grid";
import { createRippleScene } from "./scene";
import { createSurfaces } from "./sim/surfaces";
import { createWaves } from "./sim/waves";

function card(grid: RippleGrid, x: number, y: number, width: number, height: number) {
  const solid = new Uint8Array(MAX_GRID_CELLS);
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 0; column < grid.columns; column++) {
      const px = (column + 0.5) * grid.cellWidth;
      const py = (row + 0.5) * grid.cellHeight;
      if (px >= x && px < x + width && py >= y && py < y + height)
        solid[row * grid.columns + column] = 1;
    }
  }
  return solid;
}

it("keeps typing local to the composer in every scene", () => {
  const grid = createRippleGrid(640, 396);
  const top = 8 * grid.columns;
  // One glyph step is about 19 of 255; nothing far from the caret may change a glyph.
  const glyphStep = 19;
  for (const id of RIPPLE_SCENES) {
    const typed = createRippleScene(id, grid);
    const quiet = createRippleScene(id, grid);
    let changed = false;
    for (let frame = 0; frame <= 6; frame++) {
      const time = frame / 24;
      if (frame === 1) typed.type(300, 370, 0.8);
      const lit = typed.sample(time);
      const idle = quiet.sample(time);
      for (let i = 0; i < top; i++)
        expect(Math.abs(lit[i]! - idle[i]!), id).toBeLessThan(glyphStep);
      changed ||= lit.some(
        (value, i) => i >= top && i < grid.columns * grid.rows && value !== idle[i],
      );
    }
    expect(changed, id).toBe(true);
  }
});

it("stops a ripple at a card instead of letting it through", () => {
  const grid = createRippleGrid(320, 220);
  const surfaces = createSurfaces();
  surfaces.update(card(grid, 150, 0, 24, 220), grid);
  const waves = createWaves();
  waves.splash(grid, 80, 110, 18, 3);
  let near = 0;
  for (let frame = 0; frame < 48; frame++) {
    waves.step(1 / 24, grid, surfaces, { speed: 120, damping: 0, margin: 0 });
    near = Math.max(near, Math.abs(waves.height[13 * grid.columns + 16]!));
  }
  let beyond = 0;
  for (let row = 0; row < grid.rows; row++) {
    for (let column = 23; column < grid.columns; column++) {
      beyond = Math.max(beyond, Math.abs(waves.height[row * grid.columns + column]!));
    }
  }
  expect(near).toBeGreaterThan(0.05);
  expect(beyond).toBe(0);
});

it("slides a moving body along a card face and keeps it outside", () => {
  const grid = createRippleGrid(320, 220);
  const surfaces = createSurfaces();
  surfaces.update(card(grid, 100, 100, 120, 60), grid);
  const position = Float32Array.of(160, 90);
  const velocity = Float32Array.of(40, 120);
  for (let frame = 0; frame < 12; frame++) {
    position[0] = position[0]! + velocity[0]! / 24;
    position[1] = position[1]! + velocity[1]! / 24;
    surfaces.collide(position, velocity, 0, 4, 0, 1);
    expect(surfaces.distanceAt(position[0]!, position[1]!)).toBeGreaterThan(3);
  }
  expect(velocity[0]).toBeCloseTo(40, 0);
  expect(Math.abs(velocity[1]!)).toBeLessThan(1);
});

it("splashes Breakwater when a card drops into the water", () => {
  const grid = createRippleGrid(640, 396);
  const waterline = 0.63 * 396;
  const above = Math.floor((waterline - 40) / grid.cellHeight) * grid.columns;
  const spray = (moving: boolean) => {
    const scene = createRippleScene("breakwater", grid);
    let lit = 0;
    for (let frame = 0; frame < 30; frame++) {
      const drop = moving ? Math.min(1, frame / 6) : 0;
      const density = scene.sample(
        frame / 24,
        undefined,
        card(grid, 260, waterline - 90 + 70 * drop, 120, 40),
      );
      for (let i = 0; i < above; i++) if (density[i]! > 80) lit++;
    }
    return lit;
  };
  expect(spray(true)).toBeGreaterThan(spray(false) + 20);
});
