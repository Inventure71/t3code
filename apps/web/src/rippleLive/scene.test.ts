import { expect, it } from "vite-plus/test";

import { ART_SCENES, RIPPLE_SCENES } from "../rippleRotation";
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

it("keeps the glyph field animated and cards clear across Art and regular grid switches", () => {
  const normal = createRippleGrid(1600, 900);
  const fine = createRippleGrid(1600, 900, true);
  expect(fine.columns).toBeGreaterThan(normal.columns);
  expect(fine.rows * fine.columns).toBeLessThanOrEqual(MAX_GRID_CELLS);
  const scene = createRippleScene("aurora", normal);
  scene.sample(0);
  scene.resize(fine, true, true);
  const solid = card(fine, 0, 0, 128, fine.height);
  let time = 1;
  for (const id of ART_SCENES) {
    scene.select(id, time, true);
    const before = scene.sample(time + 1.5, undefined, solid).slice();
    const frame = scene.sample(time + 2, undefined, solid);
    expect(
      frame.some((value, i) => solid[i] && value !== 0),
      id,
    ).toBe(false);
    expect(
      frame.some((value, i) => value !== before[i]),
      id,
    ).toBe(true);
    time += 3;
  }
  scene.resize(normal, true, true);
  scene.select("aurora", time, true);
  const frame = scene.sample(time + 2).slice(0, normal.columns * normal.rows);
  // Compare with a standard-grid switch at the same timestamps. A fresh
  // simulation has no preceding frame, so it would advance by a different dt.
  const reference = createRippleScene("line", normal);
  reference.sample(time - 1);
  reference.select("aurora", time, true);
  const expected = reference.sample(time + 2).slice(0, frame.length);
  expect(frame).toEqual(expected);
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

it("keeps narrow channels open and stops fast particles on the incoming face", () => {
  const grid = createRippleGrid(640, 396);
  const mask = card(grid, 160, 0, 320, 176);
  mask.set(card(grid, 160, 198, 320, 11).subarray(18 * grid.columns), 18 * grid.columns);
  const surfaces = createSurfaces();
  surfaces.update(mask, grid);
  expect(surfaces.isSolid(300, 187)).toBe(false);
  const position = Float32Array.of(300, 225);
  const velocity = Float32Array.of(0, 900);
  surfaces.collide(position, velocity, 0, 3, 0.3, 1, 1 / 24);
  expect(position[1]).toBeLessThan(198);
  expect(velocity[1]).toBeLessThan(0);
  mask.fill(0);
  surfaces.update(mask, grid);
  expect(surfaces.solid.includes(1)).toBe(false);
});

it("routes input to the visible side of a viewport-height card, even during scene changes", () => {
  const grid = createRippleGrid(640, 396);
  const mask = card(grid, 200, -500, 304, 1500);
  const surfaces = createSurfaces();
  surfaces.update(mask, grid);
  expect(surfaces.nearestOpen(234, 21)?.x).toBeLessThan(200);
  expect(surfaces.nearestOpen(486, 387)?.x).toBeGreaterThan(504);
  for (const id of RIPPLE_SCENES) {
    const scene = createRippleScene(id, grid);
    scene.sample(0);
    scene.select(id === "rain" ? "sea" : "rain", 1 / 24, true);
    const density = scene.sample(1 / 24, undefined, mask);
    expect(
      density.some((value, i) => mask[i] && value > 0),
      id,
    ).toBe(false);
  }
});

it("responds outside a clicked message in every scene", () => {
  const grid = createRippleGrid(800, 528);
  const mask = card(grid, 200, 180, 500, 130);
  for (const id of RIPPLE_SCENES) {
    const clicked = createRippleScene(id, grid);
    const quiet = createRippleScene(id, grid);
    let response = 0;
    for (let frame = 0; frame < 32; frame++) {
      if (frame === 12) clicked.click(436, 207);
      const active = clicked.sample(frame / 24, undefined, mask);
      const idle = quiet.sample(frame / 24, undefined, mask);
      for (let i = 0; i < grid.rows * grid.columns; i++) {
        if (!mask[i]) response = Math.max(response, Math.abs(active[i]! - idle[i]!));
      }
    }
    expect(response, id).toBeGreaterThan(0);
  }
});

it("keeps scene events distinct from directional scrolling, with neither drawing over messages", () => {
  for (const id of RIPPLE_SCENES) {
    const grid = createRippleGrid(
      640,
      396,
      ART_SCENES.some((art) => art === id),
    );
    const mask = card(grid, 200, 125, 220, 82);
    const ordinary = createRippleScene(id, grid);
    const event = createRippleScene(id, grid);
    const up = createRippleScene(id, grid);
    const down = createRippleScene(id, grid);
    let varied = false;
    let directed = false;
    for (let i = 0; i < 30; i++) {
      const now = i / 12;
      if (i === 2) {
        up.scroll(-1);
        down.scroll(1);
      }
      const base = ordinary.sample(now, undefined, mask);
      const special = event.sample(now, undefined, mask, 1, now);
      const a = up.sample(now, undefined, mask),
        b = down.sample(now, undefined, mask);
      varied ||= special.some((v, i) => v !== base[i]);
      directed ||= a.some((v, i) => v !== b[i]);
      if (special.some((v, i) => mask[i] && v !== 0)) throw new Error(id + " drew across a card");
    }
    expect(varied, id).toBe(true);
    expect(directed, id).toBe(true);
  }
});
