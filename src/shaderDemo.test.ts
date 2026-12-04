import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const packDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'wallpapers',
  'shader-demo',
);

const controlsSrc = readFileSync(path.join(packDir, 'shader-controls.js'), 'utf8');
const mainSrc = readFileSync(path.join(packDir, 'main.js'), 'utf8');

function loadControls() {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(controlsSrc, ctx);
  return ctx as {
    SHADER_PALETTES: Array<{ a: number[]; b: number[]; c: number[] }>;
    applyShaderProperty: (state: Record<string, unknown>, name: string, val: unknown) => Record<string, unknown>;
    shouldPauseShader: (state: string) => boolean;
    capShaderDt: (dt: number) => number;
    tickShaderClock: (state: Record<string, unknown>, dt: number) => number;
    tickShaderWarp: (state: Record<string, unknown>, dt: number) => number;
    createShaderMouse: (width: number, height: number) => {
      lastXy: number[];
      warpStrength: number;
      z: number;
    };
    createShaderState: (width: number, height: number) => Record<string, unknown> & {
      iTime: number;
      lastNow: number;
      speed: number;
      palette: number;
      colorA: number[];
      colorB: number[];
      colorC: number[];
      lastXy: number[];
      warpStrength: number;
      z: number;
    };
    moveShaderMouse: (state: object, x: number, y: number) => object;
    leaveShaderMouse: (state: object) => object;
    shaderMouseVec4: (state: object) => number[];
    shaderPointerToBuffer: (
      offsetX: number,
      offsetY: number,
      canvasHeight: number,
      devicePixelRatio: number,
    ) => { x: number; y: number };
    shaderBackingStoreSize: (
      clientWidth: number,
      clientHeight: number,
      devicePixelRatio: number,
    ) => { width: number; height: number };
    shaderPixelScale: (devicePixelRatio: number) => number;
  };
}

type Fallback = { hidden: boolean };

function drawingCanvas(width: number, height: number, onResize?: (axis: string) => void) {
  let bufferWidth = width;
  let bufferHeight = height;
  let widthWrites = 0;
  let heightWrites = 0;
  let removed = false;
  const contextCalls: Array<{ type: string; attrs: unknown }> = [];
  const listeners: Record<string, (event: { offsetX: number; offsetY: number }) => void> = {};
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
    contextCalls,
    listeners,
    removed: () => removed,
    getContext(type: string, attrs?: unknown) {
      contextCalls.push({ type, attrs });
      return null as object | null;
    },
    addEventListener(type: string, cb: (event: { offsetX: number; offsetY: number }) => void) {
      listeners[type] = cb;
    },
    remove() {
      removed = true;
    },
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
    COMPILE_STATUS: 7,
    LINK_STATUS: 8,
    createShader: () => ({}),
    shaderSource() {},
    compileShader() {},
    getShaderParameter: () => true,
    getShaderInfoLog: () => '',
    createProgram: () => ({}),
    attachShader() {},
    linkProgram() {},
    getProgramParameter: () => true,
    getProgramInfoLog: () => '',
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
    uniform1f() {},
    uniform2f() {},
    uniform3f() {},
    uniform4f() {},
    drawArrays() {
      push('drawArrays');
    },
  };
}

function runPack(options: {
  canvas: ReturnType<typeof drawingCanvas>;
  gl?: object | null;
  fallback?: Fallback;
  devicePixelRatio?: number;
  visibilityState?: string;
}) {
  const frames: FrameRequestCallback[] = [];
  const cancelled: number[] = [];
  const listeners: Record<string, EventListener> = {};
  const fallback = options.fallback ?? { hidden: true };
  const documentObj = {
    getElementById: () => options.canvas,
    querySelector: () => fallback,
    visibilityState: options.visibilityState ?? 'visible',
    addEventListener(type: string, cb: EventListener) {
      listeners[type] = cb;
    },
  };
  const windowObj: { devicePixelRatio: number; livelyPropertyListener?: (name: string, val: unknown) => void } = {
    devicePixelRatio: options.devicePixelRatio ?? 1,
    livelyPropertyListener: undefined,
  };

  if (options.gl !== undefined) {
    options.canvas.getContext = (type: string, attrs?: unknown) => {
      options.canvas.contextCalls.push({ type, attrs });
      return options.gl ?? null;
    };
  }

  const ctx = vm.createContext({
    document: documentObj,
    window: windowObj,
    requestAnimationFrame: (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    },
    cancelAnimationFrame: (id: number) => {
      cancelled.push(id);
    },
    Float32Array,
  });
  vm.runInContext(controlsSrc, ctx);
  vm.runInContext(mainSrc, ctx);
  return {
    frames,
    cancelled,
    listeners,
    fallback,
    document: documentObj,
    window: windowObj,
    ctx,
  };
}

describe('shader-controls.js', () => {
  it('applies default speed and Midnight palette colours', () => {
    const { createShaderState, applyShaderProperty } = loadControls();
    const state = createShaderState(320, 180);
    applyShaderProperty(state, 'speed', 1);
    applyShaderProperty(state, 'palette', 0);
    expect(state.speed).toBe(1);
    expect(state.palette).toBe(0);
    expect(state.colorA).toEqual([0.02, 0.03, 0.1]);
    expect(state.colorB).toEqual([0.18, 0.05, 0.4]);
    expect(state.colorC).toEqual([0.45, 0.75, 1]);
  });

  it('maps palette indices to the curated RGB table', () => {
    const { createShaderState, applyShaderProperty } = loadControls();
    const state = createShaderState(10, 10);
    applyShaderProperty(state, 'palette', 1);
    expect(state.colorA).toEqual([0.08, 0.01, 0]);
    expect(state.colorB).toEqual([0.55, 0.1, 0.02]);
    expect(state.colorC).toEqual([1, 0.55, 0.15]);
    applyShaderProperty(state, 'palette', 2);
    expect(state.colorA).toEqual([0.01, 0.04, 0.08]);
    expect(state.colorB).toEqual([0.05, 0.25, 0.4]);
    expect(state.colorC).toEqual([0.7, 0.95, 1]);
    applyShaderProperty(state, 'palette', 3);
    expect(state.colorA).toEqual([0.06, 0, 0.08]);
    expect(state.colorB).toEqual([0.45, 0.02, 0.35]);
    expect(state.colorC).toEqual([1, 0.4, 0.85]);
  });

  it('clamps speed and falls invalid palettes back to Midnight', () => {
    const { createShaderState, applyShaderProperty } = loadControls();
    const state = createShaderState(10, 10);
    applyShaderProperty(state, 'speed', 9);
    expect(state.speed).toBe(2);
    applyShaderProperty(state, 'speed', 0);
    expect(state.speed).toBe(0.2);
    applyShaderProperty(state, 'speed', 'fast');
    expect(state.speed).toBe(0.2);
    applyShaderProperty(state, 'palette', 1);
    applyShaderProperty(state, 'palette', Number.NaN);
    expect(state.palette).toBe(0);
    expect(state.colorA).toEqual([0.02, 0.03, 0.1]);
    applyShaderProperty(state, 'palette', 99);
    expect(state.palette).toBe(0);
    applyShaderProperty(state, 'palette', -2);
    expect(state.palette).toBe(0);
  });

  it('ignores unknown property names', () => {
    const { createShaderState, applyShaderProperty } = loadControls();
    const state = createShaderState(10, 10);
    applyShaderProperty(state, 'quality', 4);
    expect(state.speed).toBe(1);
    expect(state.palette).toBe(0);
  });

  it('pauses when the document is not visible', () => {
    const { shouldPauseShader } = loadControls();
    expect(shouldPauseShader('visible')).toBe(false);
    expect(shouldPauseShader('hidden')).toBe(true);
    expect(shouldPauseShader('prerender')).toBe(true);
  });

  it('integrates iTime with dt * speed and caps dt only at the rAF boundary', () => {
    const { createShaderState, tickShaderClock, capShaderDt, applyShaderProperty } = loadControls();
    const state = createShaderState(10, 10);
    expect(tickShaderClock(state, 0.02)).toBeCloseTo(0.02);
    applyShaderProperty(state, 'speed', 2);
    expect(tickShaderClock(state, 0.02)).toBeCloseTo(0.06);
    expect(state.iTime).toBeCloseTo(0.06);
    expect(capShaderDt(0.2)).toBe(0.05);
    expect(capShaderDt(-1)).toBe(0);
    tickShaderClock(state, capShaderDt(1));
    expect(state.iTime).toBeCloseTo(0.16);
  });

  it('Y-flips pointer coordinates into drawing-buffer space', () => {
    const { shaderPointerToBuffer } = loadControls();
    expect(shaderPointerToBuffer(10, 0, 180, 1)).toEqual({ x: 10, y: 180 });
    expect(shaderPointerToBuffer(10, 180, 180, 1)).toEqual({ x: 10, y: 0 });
    expect(shaderPointerToBuffer(8, 4, 100, 2.5)).toEqual({ x: 16, y: 92 });
  });

  it('starts with a centre default, no well, and freeze-on-leave', () => {
    const { createShaderMouse, moveShaderMouse, leaveShaderMouse, shaderMouseVec4, tickShaderWarp } =
      loadControls();
    const mouse = createShaderMouse(320, 180);
    expect(mouse.lastXy).toEqual([160, 90]);
    expect(mouse.warpStrength).toBe(0);
    expect(shaderMouseVec4(mouse)[2]).toBe(-1);
    moveShaderMouse(mouse, 40, 50);
    expect(mouse.warpStrength).toBe(1);
    expect(shaderMouseVec4(mouse)).toEqual([40, 50, 1, 1]);
    tickShaderWarp(mouse, 0.6);
    expect(mouse.warpStrength).toBe(1);
    leaveShaderMouse(mouse);
    expect(mouse.lastXy).toEqual([40, 50]);
    expect(shaderMouseVec4(mouse)[0]).not.toBe(0);
    expect(shaderMouseVec4(mouse)[1]).not.toBe(0);
    expect(shaderMouseVec4(mouse)[2]).toBe(-1);
  });

  it('decays warp strength to 0 over 0.6s of visible dt only', () => {
    const { createShaderMouse, moveShaderMouse, leaveShaderMouse, tickShaderWarp } = loadControls();
    const mouse = createShaderMouse(320, 180);
    moveShaderMouse(mouse, 12, 24);
    leaveShaderMouse(mouse);
    tickShaderWarp(mouse, 0.3);
    expect(mouse.warpStrength).toBeCloseTo(0.5);
    const frozen = mouse.warpStrength;
    expect(frozen).toBeCloseTo(0.5);
    tickShaderWarp(mouse, 0.3);
    expect(mouse.warpStrength).toBeCloseTo(0);
  });

  it('floors backing-store size at min(devicePixelRatio, 2)', () => {
    const { shaderBackingStoreSize, shaderPixelScale } = loadControls();
    expect(shaderPixelScale(2.5)).toBe(2);
    expect(shaderBackingStoreSize(320, 180, 1)).toEqual({ width: 320, height: 180 });
    expect(shaderBackingStoreSize(320, 180, 2.5)).toEqual({ width: 640, height: 360 });
  });
});

describe('shader-demo pack on disk', () => {
  it('ships Nebula info, properties, classic script order, and Shadertoy-named GLSL', () => {
    const info = JSON.parse(readFileSync(path.join(packDir, 'LivelyInfo.json'), 'utf8'));
    expect(info).toMatchObject({
      Title: 'Nebula',
      Desc: 'Deep-space nebula clouds with a pointer gravity well.',
      Thumbnail: 'thumbnail.svg',
      FileName: 'index.html',
      Author: 'Lively Linux',
      License: 'MIT',
      Type: 'web',
      Badge: 'shader',
    });

    const props = JSON.parse(readFileSync(path.join(packDir, 'LivelyProperties.json'), 'utf8'));
    expect(props.speed).toMatchObject({
      type: 'slider',
      text: 'Speed',
      value: 1,
      min: 0.2,
      max: 2,
      step: 0.1,
    });
    expect(props.palette).toMatchObject({
      type: 'dropdown',
      text: 'Palette',
      value: 0,
      items: ['Midnight', 'Ember', 'Ice', 'Magenta'],
    });

    const html = readFileSync(path.join(packDir, 'index.html'), 'utf8');
    expect(html).toContain('<title>Nebula</title>');
    expect(html).toContain('class="fallback" hidden>Nebula</div>');
    expect(html).toContain('src="./shader-controls.js"');
    expect(html).toContain('src="./main.js"');
    expect(html.indexOf('shader-controls.js')).toBeLessThan(html.indexOf('main.js'));
    expect(html).not.toMatch(/type=["']module["']/);
    expect(html).not.toContain('fetch(');

    const thumbnail = readFileSync(path.join(packDir, 'thumbnail.svg'), 'utf8');
    expect(thumbnail).not.toMatch(/Shader/);

    const css = readFileSync(path.join(packDir, 'style.css'), 'utf8');
    expect(css).not.toContain('@keyframes');
    expect(css).not.toContain('animation:');

    expect(controlsSrc).not.toContain('fetch(');
    expect(mainSrc).not.toContain('fetch(');
    expect(mainSrc).not.toContain('type="module"');
    expect(mainSrc).toContain("getContext('webgl'");
    expect(mainSrc).toContain("getContext('experimental-webgl'");
    expect(mainSrc).not.toContain("getContext('webgl2'");
    expect(mainSrc).toContain('COMPILE_STATUS');
    expect(mainSrc).toContain('LINK_STATUS');
    expect(mainSrc).toContain('livelyPropertyListener');
    expect(mainSrc).toContain("applyShaderProperty(state, 'speed', 1)");
    expect(mainSrc).toContain("applyShaderProperty(state, 'palette', 0)");
    expect(mainSrc).toContain('pointermove');
    expect(mainSrc).toContain('pointerleave');
    expect(mainSrc).not.toContain('setPointerCapture');
    expect(mainSrc).not.toContain('shadertoy.com');
    expect(mainSrc).toContain('precision mediump float');
    expect(mainSrc).toContain('gl_FragColor');
    expect(mainSrc).toContain('uniform float iTime');
    expect(mainSrc).toContain('uniform vec3 iResolution');
    expect(mainSrc).toContain('uniform vec4 iMouse');
    expect(mainSrc).toContain('uniform float uWarp');
    expect(mainSrc).toContain('void mainImage(out vec4 fragColor, in vec2 fragCoord)');
    expect(mainSrc).not.toContain('#version 300 es');
    expect(mainSrc).not.toMatch(/\biChannel/);
    expect(mainSrc).not.toContain('now * 0.001');
  });
});

describe('shader-demo main.js', () => {
  it('does not assign canvas.width when the drawing buffer already matches the client size', () => {
    const gl = stubGl();
    const canvas = drawingCanvas(320, 180);
    const { frames } = runPack({ canvas, gl });
    expect(frames).toHaveLength(1);
    canvas.resetWrites();
    frames[0](0);
    expect(canvas.writes()).toEqual({ widthWrites: 0, heightWrites: 0 });
  });

  it('assigns canvas.width only when the client size changes', () => {
    const gl = stubGl();
    const canvas = drawingCanvas(320, 180);
    const { frames } = runPack({ canvas, gl });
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
    const { frames } = runPack({ canvas, gl });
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

  it('writes client * 2 when devicePixelRatio is 2.5', () => {
    const gl = stubGl();
    const canvas = drawingCanvas(320, 180);
    const { frames } = runPack({ canvas, gl, devicePixelRatio: 2.5 });
    canvas.resetWrites();
    frames[0](0);
    expect(canvas.width).toBe(640);
    expect(canvas.height).toBe(360);
    expect(canvas.writes()).toEqual({ widthWrites: 1, heightWrites: 1 });
  });

  it('shows the CSS fallback and skips rAF when getContext returns null', () => {
    const canvas = drawingCanvas(320, 180);
    const fallback = { hidden: true };
    const { frames } = runPack({ canvas, gl: null, fallback });
    expect(frames).toHaveLength(0);
    expect(canvas.removed()).toBe(true);
    expect(fallback.hidden).toBe(false);
    expect(canvas.contextCalls.map((call) => call.type)).toEqual(['webgl', 'experimental-webgl']);
    expect(canvas.contextCalls.every((call) => call.type !== 'webgl2')).toBe(true);
  });

  it('shows the CSS fallback and skips rAF when shader compile fails', () => {
    const gl = {
      ...stubGl(),
      getShaderParameter: () => false,
    };
    const canvas = drawingCanvas(320, 180);
    const fallback = { hidden: true };
    const { frames } = runPack({ canvas, gl, fallback });
    expect(frames).toHaveLength(0);
    expect(canvas.removed()).toBe(true);
    expect(fallback.hidden).toBe(false);
  });

  it('shows the CSS fallback and skips rAF when program link fails', () => {
    const gl = {
      ...stubGl(),
      getProgramParameter: () => false,
    };
    const canvas = drawingCanvas(320, 180);
    const fallback = { hidden: true };
    const { frames } = runPack({ canvas, gl, fallback });
    expect(frames).toHaveLength(0);
    expect(canvas.removed()).toBe(true);
    expect(fallback.hidden).toBe(false);
  });

  it('cancels the pending frame on hide and resumes without a time jump', () => {
    const uniforms: Array<{ name: string; values: number[] }> = [];
    const gl = {
      ...stubGl(),
      getUniformLocation(_program: unknown, name: string) {
        return name;
      },
      uniform1f(loc: unknown, value: number) {
        uniforms.push({ name: String(loc), values: [value] });
      },
    };
    const canvas = drawingCanvas(320, 180);
    const session = runPack({ canvas, gl });
    expect(session.frames).toHaveLength(1);
    canvas.listeners.pointermove({ offsetX: 40, offsetY: 20 });
    session.frames[0](1000);
    session.frames[session.frames.length - 1](1016);
    canvas.listeners.pointerleave({ offsetX: 0, offsetY: 0 });
    const iTimeUploads = uniforms.filter((entry) => entry.name === 'iTime');
    const warpUploads = uniforms.filter((entry) => entry.name === 'uWarp');
    const iTimeBeforeHide = iTimeUploads[iTimeUploads.length - 1]?.values[0];
    const warpBeforeHide = warpUploads[warpUploads.length - 1]?.values[0];
    expect(iTimeBeforeHide).toBeCloseTo(0.016);
    expect(warpBeforeHide).toBe(1);

    session.document.visibilityState = 'hidden';
    session.listeners.visibilitychange(new Event('visibilitychange'));
    expect(session.cancelled.length).toBeGreaterThan(0);
    const framesWhileHidden = session.frames.length;

    session.document.visibilityState = 'visible';
    session.listeners.visibilitychange(new Event('visibilitychange'));
    expect(session.frames.length).toBeGreaterThan(framesWhileHidden);
    uniforms.length = 0;
    session.frames[session.frames.length - 1](8000);
    const resumedTime = uniforms.find((entry) => entry.name === 'iTime')?.values[0];
    const resumedWarp = uniforms.find((entry) => entry.name === 'uWarp')?.values[0];
    expect(resumedTime).toBeCloseTo(0.016);
    expect(resumedWarp).toBe(1);
  });

  it('ticks iTime on later frames even if the first rAF timestamp is 0', () => {
    const values: number[] = [];
    const gl = {
      ...stubGl(),
      uniform1f(_loc: unknown, value: number) {
        values.push(value);
      },
    };
    const canvas = drawingCanvas(320, 180);
    const { frames } = runPack({ canvas, gl });
    frames[0](0);
    frames[frames.length - 1](20);
    const iTimeValues = [values[0], values[2]];
    expect(iTimeValues[0]).toBe(0);
    expect(iTimeValues[1]).toBeCloseTo(0.02);
  });

  it('uploads hover iMouse in bottom-left pixels and keeps xy after leave', () => {
    const mice: number[][] = [];
    const gl = {
      ...stubGl(),
      uniform4f(_loc: unknown, x: number, y: number, z: number, w: number) {
        mice.push([x, y, z, w]);
      },
    };
    const canvas = drawingCanvas(320, 180);
    const { frames } = runPack({ canvas, gl });
    canvas.listeners.pointermove({ offsetX: 40, offsetY: 20 });
    frames[0](0);
    expect(mice[0]).toEqual([40, 160, 1, 1]);
    canvas.listeners.pointerleave({ offsetX: 0, offsetY: 0 });
    frames[frames.length - 1](16);
    expect(mice[1][0]).toBe(40);
    expect(mice[1][1]).toBe(160);
    expect(mice[1][2]).toBe(-1);
  });

  it('assigns livelyPropertyListener after applying boot defaults', () => {
    const canvas = drawingCanvas(320, 180);
    const { window, frames } = runPack({ canvas, gl: stubGl() });
    expect(typeof window.livelyPropertyListener).toBe('function');
    expect(frames).toHaveLength(1);
    window.livelyPropertyListener?.('speed', 2);
    window.livelyPropertyListener?.('palette', 3);
    window.livelyPropertyListener?.('unknown', 1);
  });
});
