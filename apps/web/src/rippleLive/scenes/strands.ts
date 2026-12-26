import { MAX_GRID_COLUMNS, type RippleGrid } from "../grid";
import type { RippleString } from "../sim/string";
import type { Surfaces } from "../sim/surfaces";
import type { SceneFrame } from "./types";

const GRAB_REACH = 70;

/**
 * Pointer handling shared by the hanging-line scenes. Holding the button near
 * a strand grabs it and pulls it with the pointer; letting go releases it to
 * spring back. A hovering pointer brushes the strand aside as it passes.
 */
export function createStrandHand() {
  let held: RippleString | undefined;
  return {
    apply(frame: SceneFrame, strands: readonly RippleString[]) {
      const { pointer, grid } = frame;
      if (!pointer.present || !pointer.pressed) held = undefined;
      if (!pointer.present) return;
      const { columns, cellWidth } = grid;
      const column = Math.max(0, Math.min(columns - 1, Math.floor(pointer.x / cellWidth)));
      if (pointer.pressed && !held) {
        let best = GRAB_REACH;
        for (const strand of strands) {
          const distance = Math.abs(strand.y[column]! - pointer.y);
          if (distance < best) {
            best = distance;
            held = strand;
          }
        }
      }
      for (const strand of strands) {
        for (let c = 0; c < columns; c++) {
          const offset = ((c + 0.5) * cellWidth - pointer.x) / (strand === held ? 70 : 34);
          const shape = Math.exp(-offset * offset);
          if (
            shape < 0.01 ||
            !frame.surfaces.visible(pointer.x, pointer.y, (c + 0.5) * cellWidth, strand.y[c]!)
          )
            continue;
          const gap = strand.y[c]! - pointer.y;
          if (strand === held) {
            strand.force[c] = strand.force[c]! + 140 * shape * (pointer.y - strand.y[c]!);
          } else if (Math.abs(gap) < 30) {
            const side = gap === 0 ? 1 : Math.sign(gap);
            strand.force[c] = strand.force[c]! + side * shape * (30 - Math.abs(gap)) * 260;
          }
        }
      }
    },
  };
}

/**
 * For each column, the open span around a strand: the first card face above
 * and below it. Light and texture stop at those faces instead of crossing them.
 */
export function createOpenSpans() {
  const top = new Float32Array(MAX_GRID_COLUMNS);
  const bottom = new Float32Array(MAX_GRID_COLUMNS);
  return {
    top,
    bottom,
    measure(grid: RippleGrid, surfaces: Surfaces, y: Float32Array) {
      const { columns, rows, cellHeight } = grid;
      const solid = surfaces.solid;
      for (let column = 0; column < columns; column++) {
        if (!surfaces.any) {
          top[column] = -Infinity;
          bottom[column] = Infinity;
          continue;
        }
        const row = Math.max(0, Math.min(rows - 1, Math.floor(y[column]! / cellHeight)));
        let up = row;
        while (up >= 0 && !solid[up * columns + column]) up--;
        let down = row;
        while (down < rows && !solid[down * columns + column]) down++;
        top[column] = up < 0 ? -Infinity : (up + 1) * cellHeight;
        bottom[column] = down >= rows ? Infinity : down * cellHeight;
      }
    },
  };
}
