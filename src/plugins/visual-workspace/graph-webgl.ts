import type { SceneNode } from './scene';
import type { Camera, graphSegments } from './graph-drawing';

const vertexSource = `
  attribute vec2 world;
  attribute vec2 offset;
  attribute vec4 color;
  uniform vec2 size;
  uniform vec2 origin;
  uniform float scale;
  varying vec4 fill;
  void main() {
    vec2 pixel = world * scale + origin + offset;
    gl_Position = vec4(pixel / size * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
    fill = color;
  }
`;
const fragmentSource = `
  precision mediump float;
  varying vec4 fill;
  void main() { gl_FragColor = fill; }
`;

type Segments = ReturnType<typeof graphSegments>;
type Batch = { buffer: WebGLBuffer; count: number };

function line(vertices: number[], x1: number, y1: number, x2: number, y2: number,
  width: number, angle: number, startX = 0, startY = 0) {
  const nx = -Math.sin(angle) * width / 2, ny = Math.cos(angle) * width / 2;
  vertices.push(
    x1, y1, startX + nx, startY + ny,
    x1, y1, startX - nx, startY - ny,
    x2, y2, nx, ny,
    x2, y2, nx, ny,
    x1, y1, startX - nx, startY - ny,
    x2, y2, -nx, -ny,
  );
}

function createProgram(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(type);
    if (!shader) { gl.deleteProgram(program); return; }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  gl.deleteProgram(program);
}

export function createGraphRenderer(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('webgl', { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true });
  if (!context) return;
  const sample = document.createElement('canvas');
  sample.width = sample.height = 1;
  const colorSampler = sample.getContext('2d', { willReadFrequently: true });
  if (!colorSampler) return;
  const gl = context, colorContext = colorSampler;
  const program = createProgram(gl);
  if (!program) return;
  const batches: Batch[] = [];
  for (let i = 0; i < 5; i++) {
    const buffer = gl.createBuffer();
    if (!buffer) {
      for (const batch of batches) gl.deleteBuffer(batch.buffer);
      gl.deleteProgram(program);
      return;
    }
    batches.push({ buffer, count: 0 });
  }
  const [links, highlighted, arrows, highlightedArrows, boxes] = batches;
  const world = gl.getAttribLocation(program, 'world'), offset = gl.getAttribLocation(program, 'offset');
  const color = gl.getAttribLocation(program, 'color');
  const size = gl.getUniformLocation(program, 'size'), origin = gl.getUniformLocation(program, 'origin');
  const scale = gl.getUniformLocation(program, 'scale');
  gl.useProgram(program);
  gl.enableVertexAttribArray(world);
  gl.enableVertexAttribArray(offset);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const colorsByValue = new Map<string, number[]>();
  let previousEdges: Segments | undefined;
  let previousMarks: readonly SceneNode[] | undefined;
  let previousColors: ReadonlyMap<string, string> | undefined;
  let previousSelected: string | undefined;
  let previousMuted = '', previousAccent = '';

  function rgba(value: string) {
    const cached = colorsByValue.get(value);
    if (cached) return cached;
    colorContext.clearRect(0, 0, 1, 1);
    colorContext.fillStyle = '#888';
    colorContext.fillStyle = value;
    colorContext.fillRect(0, 0, 1, 1);
    const rgba = Array.from(colorContext.getImageData(0, 0, 1, 1).data, (channel) => channel / 255);
    colorsByValue.set(value, rgba);
    return rgba;
  }

  function upload(batch: Batch, vertices: number[], stride: number) {
    batch.count = vertices.length / stride;
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.STATIC_DRAW);
  }

  function drawBatch(batch: Batch, fill?: number[], alpha = 1) {
    if (!batch.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
    const stride = fill ? 16 : 32;
    gl.vertexAttribPointer(world, 2, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(offset, 2, gl.FLOAT, false, stride, 8);
    if (fill) {
      gl.disableVertexAttribArray(color);
      gl.vertexAttrib4f(color, fill[0], fill[1], fill[2], fill[3] * alpha);
    } else {
      gl.enableVertexAttribArray(color);
      gl.vertexAttribPointer(color, 4, gl.FLOAT, false, stride, 16);
    }
    gl.drawArrays(gl.TRIANGLES, 0, batch.count);
  }

  return {
    draw(camera: Camera, width: number, height: number, edges: Segments, marks: readonly SceneNode[],
      colors: ReadonlyMap<string, string>, selected?: string) {
      if (!width || !height || gl.isContextLost()) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const pixelsWide = Math.ceil(width * ratio), pixelsHigh = Math.ceil(height * ratio);
      if (canvas.width !== pixelsWide) canvas.width = pixelsWide;
      if (canvas.height !== pixelsHigh) canvas.height = pixelsHigh;
      const style = getComputedStyle(canvas);
      const muted = style.getPropertyValue('--muted').trim() || '#888';
      const accent = style.getPropertyValue('--accent').trim() || '#45a0e0';
      if (previousEdges !== edges || previousSelected !== selected) {
        const normal: number[] = [], selectedEdges: number[] = [];
        const normalArrows: number[] = [], selectedArrows: number[] = [];
        for (const { from, to, x1, y1, x2, y2, heading, toArrow } of edges) {
          const active = selected === from || selected === to;
          const thickness = active ? 1.8 : 1;
          line(active ? selectedEdges : normal, x1, y1, x2, y2, thickness, heading);
          if (toArrow) {
            for (const angle of [heading - .45, heading + .45]) {
              line(active ? selectedArrows : normalArrows, x2, y2, x2, y2, thickness, angle,
                -6 * Math.cos(angle), -6 * Math.sin(angle));
            }
          }
        }
        upload(links, normal, 4);
        upload(highlighted, selectedEdges, 4);
        upload(arrows, normalArrows, 4);
        upload(highlightedArrows, selectedArrows, 4);
      }
      if (previousMarks !== marks || previousColors !== colors || previousSelected !== selected ||
        previousMuted !== muted || previousAccent !== accent) {
        const vertices: number[] = [];
        for (const { id, x, y, width, height } of marks) {
          const [r, g, b, a] = rgba(id === selected ? accent : colors.get(id) ?? muted);
          const right = x + width, bottom = y + height, opacity = a * .9;
          vertices.push(
            x, y, 0, 0, r, g, b, opacity,
            right, y, 0, 0, r, g, b, opacity,
            x, bottom, 0, 0, r, g, b, opacity,
            x, bottom, 0, 0, r, g, b, opacity,
            right, y, 0, 0, r, g, b, opacity,
            right, bottom, 0, 0, r, g, b, opacity,
          );
        }
        upload(boxes, vertices, 8);
      }
      previousEdges = edges;
      previousMarks = marks;
      previousColors = colors;
      previousSelected = selected;
      previousMuted = muted;
      previousAccent = accent;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(size, width, height);
      gl.uniform2f(origin, camera.x, camera.y);
      gl.uniform1f(scale, camera.scale);
      drawBatch(links, rgba(muted), .45);
      if (camera.scale >= .35) drawBatch(arrows, rgba(muted), .45);
      drawBatch(highlighted, rgba(accent), .9);
      if (camera.scale >= .35) drawBatch(highlightedArrows, rgba(accent), .9);
      drawBatch(boxes);
    },
    destroy() {
      for (const { buffer } of batches) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
