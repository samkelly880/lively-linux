import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const shaderMain = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'wallpapers',
  'shader-demo',
  'main.js',
);

function runShaderDemo(canvas: object) {
  const frames: FrameRequestCallback[] = [];
  vm.runInNewContext(readFileSync(shaderMain, 'utf8'), {
    document: {
      getElementById: () => canvas,
      querySelector: () => ({ hidden: true }),
    },
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    },
    Float32Array,
  });
  return frames;
}

function drawingCanvas(width: number, height: number, onResize?: (axis: string) => void) {
  let bufferWidth = width;
  let bufferHeight = height;
  let widthWrites = 0;
  let heightWrites = 0;
  return {
    clientWidth: width,
    clientHeight: height,
    get width() {
      return bufferWidth;
    },
    set width(value: number) {
      widthWrites += 1;
      bufferWidth = value;
      onResize?.('width');
    },
    get height() {
      return bufferHeight;
    },
    set height(value: number) {
      heightWrites += 1;
      bufferHeight = value;
    },
    writes: () => ({ widthWrites, heightWrites }),
    resetWrites() {
      widthWrites = 0;
      heightWrites = 0;
    },
    getContext: () => null as object | null,
    remove() {},
  };
}

function stubGl(log?: string[]) {
  const push = (name: string) => {
    if (log) log.push(name);
  };
  return {
    VERTEX_SHADER: 1,
    FRAGMENT_SHADER: 2,
    ARRAY_BUFFER: 3,
    STATIC_DRAW: 4,
    FLOAT: 5,
    TRIANGLE_STRIP: 6,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    useProgram() {
      push('useProgram');
    },
    createBuffer: () => ({}),
    bindBuffer() {
      push('bindBuffer');
    },
    bufferData() {},
    getAttribLocation: () => 0,
    enableVertexAttribArray() {
      push('enableVertexAttribArray');
    },
    vertexAttribPointer() {
      push('vertexAttribPointer');
    },
    getUniformLocation: () => ({}),
    viewport() {},
    uniform2f() {},
    uniform1f() {},
    drawArrays() {
      push('drawArrays');
    },
  };
}

describe('shader-demo main.js', () => {
  it('does not assign canvas.width when the drawing buffer already matches the client size', () => {
    const gl = stubGl();
    const canvas = drawingCanvas(320, 180);
    canvas.getContext = () => gl;
    const frames = runShaderDemo(canvas);
    expect(frames).toHaveLength(1);
    canvas.resetWrites();
    frames[0](0);
    expect(canvas.writes()).toEqual({ widthWrites: 0, heightWrites: 0 });
  });

  it('assigns canvas.width only when the client size changes', () => {
    const gl = stubGl();
    const canvas = drawingCanvas(320, 180);
    canvas.getContext = () => gl;
    const frames = runShaderDemo(canvas);
    canvas.resetWrites();
    canvas.clientWidth = 640;
    canvas.clientHeight = 360;
    frames[0](16);
    expect(canvas.writes()).toEqual({ widthWrites: 1, heightWrites: 1 });
    canvas.resetWrites();
    frames[frames.length - 1](32);
    expect(canvas.writes()).toEqual({ widthWrites: 0, heightWrites: 0 });
  });

  it('rebinds the WebGL program after the first frame assigns canvas.width', () => {
    const log: string[] = [];
    const gl = stubGl(log);
    const canvas = drawingCanvas(300, 150, (axis) => log.push(axis));
    canvas.clientWidth = 640;
    canvas.clientHeight = 360;
    canvas.getContext = () => gl;
    const frames = runShaderDemo(canvas);
    log.length = 0;
    frames[0](0);
    expect(canvas.writes()).toEqual({ widthWrites: 1, heightWrites: 1 });
    const resizeAt = log.indexOf('width');
    const useAt = log.lastIndexOf('useProgram');
    const bindAt = log.lastIndexOf('bindBuffer');
    const attribAt = log.lastIndexOf('vertexAttribPointer');
    const drawAt = log.lastIndexOf('drawArrays');
    expect(resizeAt).toBeGreaterThanOrEqual(0);
    expect(useAt).toBeGreaterThan(resizeAt);
    expect(bindAt).toBeGreaterThan(resizeAt);
    expect(attribAt).toBeGreaterThan(resizeAt);
    expect(drawAt).toBeGreaterThan(useAt);
    expect(drawAt).toBeGreaterThan(attribAt);
  });
});
