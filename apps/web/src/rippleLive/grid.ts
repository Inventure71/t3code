// Art has many small contours. Give it 20% more rows and columns, while
// leaving the simulation size and timings of the other libraries alone.
const MAX_WIDTH = 1280;
const MAX_HEIGHT = 720;
const FINE_SCALE = 1.2;
export const GLYPH_WIDTH = 8;
export const GLYPH_HEIGHT = 11;
export const MAX_GRID_COLUMNS = Math.ceil((MAX_WIDTH * FINE_SCALE) / GLYPH_WIDTH);
export const MAX_GRID_CELLS =
  MAX_GRID_COLUMNS * Math.ceil((MAX_HEIGHT * FINE_SCALE) / GLYPH_HEIGHT);

export function createRippleGrid(displayWidth: number, displayHeight: number, fine = false) {
  const scale =
    Math.min(1, MAX_WIDTH / displayWidth, MAX_HEIGHT / displayHeight) * (fine ? FINE_SCALE : 1);
  const width = Math.max(1, Math.floor(displayWidth * scale));
  const height = Math.max(1, Math.floor(displayHeight * scale));
  const columns = Math.ceil(width / GLYPH_WIDTH);
  const rows = Math.ceil(height / GLYPH_HEIGHT);
  return { width, height, columns, rows, cellWidth: width / columns, cellHeight: height / rows };
}

export type RippleGrid = ReturnType<typeof createRippleGrid>;
