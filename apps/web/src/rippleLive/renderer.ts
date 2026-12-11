import { GLYPH_HEIGHT, GLYPH_WIDTH, type RippleGrid } from "./grid";

const GLYPHS = " .,:;~+xo%#@";

const VERTEX_SHADER = `#version 300 es
out vec2 uv;

void main() {
  vec2 position = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(position.x, 1.0 - position.y);
  gl_Position = vec4(position * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D density;
uniform sampler2D atlas;
uniform vec3 palette[3];
uniform vec2 grid;
out vec4 color;

void main() {
  vec2 cell = uv * grid;
  float value = texelFetch(density, ivec2(cell), 0).r;
  float glyph = floor(clamp((value - 0.115) * 13.1, 0.0, ${GLYPHS.length - 1}.0));
  vec2 local = fract(cell);
  vec2 atlasUV = vec2((glyph + local.x) / ${GLYPHS.length}.0, local.y);
  float mask = texture(atlas, atlasUV).a;
  // Linear filtering gives the grain bed a continuous tone between glyph centers.
  vec3 base = (palette[0] + texture(density, uv).r * palette[1]) / 255.0;
  float ink = mask * (0.13 + 0.71 * value);
  color = vec4(mix(base, palette[2] / 255.0, ink), 1.0);
}`;

export function createGlyphAtlas(): HTMLCanvasElement | null {
  const atlas = document.createElement("canvas");
  atlas.width = GLYPH_WIDTH * GLYPHS.length;
  atlas.height = GLYPH_HEIGHT;
  const context = atlas.getContext("2d");
  if (!context) return null;
  context.font = "9px ui-monospace, Menlo, monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#fff";
  for (let index = 1; index < GLYPHS.length; index++) {
    context.fillText(GLYPHS[index]!, (index + 0.5) * GLYPH_WIDTH, GLYPH_HEIGHT / 2);
  }
  return atlas;
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

export function createRenderer(gl: WebGL2RenderingContext, atlas: HTMLCanvasElement) {
  const program = gl.createProgram();
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const density = gl.createTexture();
  const glyphs = gl.createTexture();
  const dispose = () => {
    gl.deleteTexture(density);
    gl.deleteTexture(glyphs);
    gl.deleteProgram(program);
  };

  if (program && vertex && fragment) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (
    !program ||
    !vertex ||
    !fragment ||
    !density ||
    !glyphs ||
    !gl.getProgramParameter(program, gl.LINK_STATUS)
  ) {
    dispose();
    return null;
  }

  gl.useProgram(program);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, glyphs);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.uniform1i(gl.getUniformLocation(program, "atlas"), 1);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, density);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.uniform1i(gl.getUniformLocation(program, "density"), 0);

  const paletteUniform = gl.getUniformLocation(program, "palette[0]");
  const gridUniform = gl.getUniformLocation(program, "grid");
  let previous: RippleGrid | undefined;
  return {
    draw(values: Uint8Array, palette: Float32Array, grid: RippleGrid) {
      const { columns, rows, width, height } = grid;
      if (previous !== grid) {
        if (previous?.columns !== columns || previous.rows !== rows) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, columns, rows, 0, gl.RED, gl.UNSIGNED_BYTE, null);
          gl.uniform2f(gridUniform, columns, rows);
        }
        gl.viewport(0, 0, width, height);
        previous = grid;
      }
      gl.uniform3fv(paletteUniform, palette);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, columns, rows, gl.RED, gl.UNSIGNED_BYTE, values);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose,
  };
}
