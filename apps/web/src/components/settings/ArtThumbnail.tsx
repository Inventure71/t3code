import {
  LIBRARY_SCENES,
  RIPPLE_SCENES,
  SHEET_SCENES,
  type RippleSceneId,
} from "../../rippleRotation";
import { createRippleGrid } from "../../rippleLive/grid";
import { createGlyphAtlas, createRenderer } from "../../rippleLive/renderer";

// One shared, short-lived context for the gallery. Only the large preview animates.
const samples = new Map<RippleSceneId, HTMLCanvasElement>();
async function renderSamples() {
  const { createRippleScene } = await import("../../rippleLive/scene");
  const glyphs = createGlyphAtlas();
  if (!glyphs) return;
  const art = createRippleGrid(640, 414, true);
  const normal = createRippleGrid(640, 414);
  const surface = document.createElement("canvas");
  surface.width = art.width;
  surface.height = art.height;
  const gl = surface.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return;
  const renderer = createRenderer(gl, glyphs);
  try {
    if (!renderer) return;
    let start = performance.now();
    for (const id of RIPPLE_SCENES) {
      if (SHEET_SCENES.some((scene) => id === scene)) continue;
      if (performance.now() - start > 8) {
        await new Promise<void>((resume) => requestAnimationFrame(() => resume()));
        start = performance.now();
      }
      const grid = LIBRARY_SCENES.art.includes(id) ? art : normal;
      if (surface.width !== grid.width || surface.height !== grid.height) {
        surface.width = grid.width;
        surface.height = grid.height;
      }
      const scene = createRippleScene(id, grid);
      renderer.draw(scene.sample(1.5), scene.palette, grid);
      const tile = document.createElement("canvas");
      tile.width = 192;
      tile.height = 124;
      const ctx = tile.getContext("2d");
      if (!ctx) continue;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(surface, 0, 0, tile.width, tile.height);
      samples.set(id, tile);
    }
  } finally {
    renderer?.dispose();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

let ready: Promise<void> | undefined;
function drawSample(scene: RippleSceneId, canvas: HTMLCanvasElement | null) {
  if (!canvas) return;
  let active = true;
  ready ??= renderSamples();
  void ready.then(() => {
    const sample = samples.get(scene);
    if (active && sample) canvas.getContext("2d")?.drawImage(sample, 0, 0);
  });
  return () => {
    active = false;
  };
}

export function SceneThumbnail({ scene }: { scene: RippleSceneId }) {
  return (
    <canvas
      aria-hidden
      ref={(canvas) => drawSample(scene, canvas)}
      width="192"
      height="124"
      className="absolute inset-0 -z-10 size-full rounded-[inherit]"
    />
  );
}
