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
  'visualizer',
);

const controlsSrc = readFileSync(path.join(packDir, 'visualizer-controls.js'), 'utf8');
const mainSrc = readFileSync(path.join(packDir, 'main.js'), 'utf8');

type VisualizerState = {
  sensitivity: number;
  colour: string;
  bands: number[];
  lastAudioAt: number;
  idleMix: number;
  idleElapsed: number;
  idleAt: number;
  reducedMotion: boolean;
};

function loadControls() {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(controlsSrc, ctx);
  return ctx as {
    VISUALIZER_BAND_COUNT: number;
    VISUALIZER_BAR_COUNT: number;
    VISUALIZER_STALE_MS: number;
    VISUALIZER_DEFAULT_COLOUR: string;
    createVisualizerState: () => VisualizerState;
    applyVisualizerProperty: (state: VisualizerState, name: string, val: unknown) => VisualizerState;
    applyVisualizerAudio: (state: VisualizerState, bands: unknown, nowMs: number) => VisualizerState;
    audioIsStale: (nowMs: number, lastAudioAt: number) => boolean;
    visualizerIdleHeight: (index: number, nowMs: number, reducedMotion: boolean) => number;
    visualizerBarHeights: (state: VisualizerState, nowMs: number) => number[];
    shouldPauseVisualizer: (visibilityState: string) => boolean;
  };
}

function loudBands(level = 0.8) {
  return Array.from({ length: 128 }, (_, i) => (i < 8 ? level : 0.1));
}

function loadPack() {
  const listeners: Record<string, () => void> = {};
  const canvas = {
    clientWidth: 800,
    clientHeight: 450,
    width: 800,
    height: 450,
    getContext() {
      return {
        fillRect() {},
        fillStyle: '',
        shadowColor: '',
        shadowBlur: 0,
      };
    },
  };
  const win: Record<string, unknown> = {
    matchMedia() {
      return { matches: false, addEventListener() {} };
    },
    requestAnimationFrame() {
      return 1;
    },
    cancelAnimationFrame() {},
    addEventListener() {},
    devicePixelRatio: 1,
  };
  const document = {
    visibilityState: 'visible',
    getElementById(id: string) {
      return id === 'spectrum' ? canvas : null;
    },
    addEventListener(type: string, handler: () => void) {
      listeners[type] = handler;
    },
  };
  const ctx: Record<string, unknown> = {
    window: win,
    document,
    performance: { now: () => 0 },
  };
  vm.runInNewContext(`${controlsSrc}\n${mainSrc}`, ctx);
  return {
    win: win as {
      livelyPropertyListener: (name: string, val: unknown) => void;
      livelyAudioListener: (bands: number[]) => void;
    },
    listeners,
    ctx,
  };
}

describe('visualizer-controls.js', () => {
  it('clamps sensitivity and accepts only #RRGGBB colour', () => {
    const { applyVisualizerProperty, createVisualizerState } = loadControls();
    const state = createVisualizerState();
    applyVisualizerProperty(state, 'sensitivity', 9);
    expect(state.sensitivity).toBe(3);
    applyVisualizerProperty(state, 'sensitivity', 0.01);
    expect(state.sensitivity).toBe(0.2);
    applyVisualizerProperty(state, 'sensitivity', '1.5');
    expect(state.sensitivity).toBe(1.5);
    applyVisualizerProperty(state, 'colour', '#ff8800');
    expect(state.colour).toBe('#ff8800');
    applyVisualizerProperty(state, 'colour', '#ff880077');
    applyVisualizerProperty(state, 'colour', 'red');
    applyVisualizerProperty(state, 'colour', '#fff');
    expect(state.colour).toBe('#ff8800');
    expect(state.lastAudioAt).toBe(0);
  });

  it('uses live pair-averaged heights times sensitivity and ignores idle on loud audio', () => {
    const {
      applyVisualizerAudio,
      applyVisualizerProperty,
      createVisualizerState,
      visualizerBarHeights,
    } = loadControls();
    const state = createVisualizerState();
    const bands = loudBands(0.8);
    bands[0] = 0.5;
    bands[1] = 0.7;
    applyVisualizerAudio(state, bands, 1000);
    const heights = visualizerBarHeights(state, 1000);
    expect(heights).toHaveLength(64);
    expect(heights[0]).toBeCloseTo(Math.min(1, ((0.5 + 0.7) * 0.5) * 1));
    applyVisualizerProperty(state, 'sensitivity', 2);
    const boosted = visualizerBarHeights(state, 1000);
    expect(boosted[0]).toBeCloseTo(Math.min(1, ((0.5 + 0.7) * 0.5) * 2));
  });

  it('returns to idle after 250ms without audio and eases away from the last FFT', () => {
    const {
      applyVisualizerAudio,
      audioIsStale,
      createVisualizerState,
      visualizerBarHeights,
      visualizerIdleHeight,
      VISUALIZER_STALE_MS,
    } = loadControls();
    const state = createVisualizerState();
    applyVisualizerAudio(state, loudBands(1), 1000);
    const live = visualizerBarHeights(state, 1000);
    expect(live[0]).toBeGreaterThan(0.4);
    expect(audioIsStale(1000 + VISUALIZER_STALE_MS, state.lastAudioAt)).toBe(false);
    expect(audioIsStale(1000 + VISUALIZER_STALE_MS + 1, state.lastAudioAt)).toBe(true);
    const staleAt = 1000 + VISUALIZER_STALE_MS + 1;
    let heights = visualizerBarHeights(state, staleAt);
    for (let i = 0; i < 40; i++) heights = visualizerBarHeights(state, staleAt);
    expect(heights[0]).toBeCloseTo(
      visualizerIdleHeight(0, state.idleElapsed, false) * state.sensitivity,
    );
    expect(heights[0]).not.toBeCloseTo(live[0]!);
  });

  it('does not jump idle phase across a long hidden gap', () => {
    const { createVisualizerState, visualizerBarHeights } = loadControls();
    const state = createVisualizerState();
    visualizerBarHeights(state, 1000);
    const beforeHide = visualizerBarHeights(state, 1016);
    const elapsedBefore = state.idleElapsed;
    const afterGap = visualizerBarHeights(state, 1016 + 8000);
    expect(state.idleElapsed).toBe(elapsedBefore);
    expect(afterGap[0]).toBeCloseTo(beforeHide[0]!);
    visualizerBarHeights(state, 1016 + 8000 + 16);
    expect(state.idleElapsed).toBe(elapsedBefore + 16);
  });

  it('pauses on hidden and prerender', () => {
    const { shouldPauseVisualizer } = loadControls();
    expect(shouldPauseVisualizer('visible')).toBe(false);
    expect(shouldPauseVisualizer('hidden')).toBe(true);
    expect(shouldPauseVisualizer('prerender')).toBe(true);
  });
});

describe('visualizer pack scripts', () => {
  it('assigns livelyAudioListener and livelyPropertyListener', () => {
    const { win } = loadPack();
    expect(typeof win.livelyAudioListener).toBe('function');
    expect(typeof win.livelyPropertyListener).toBe('function');
    expect(() => win.livelyPropertyListener('sensitivity', 2)).not.toThrow();
    expect(() => win.livelyAudioListener(loudBands())).not.toThrow();
  });
});

describe('visualizer pack on disk', () => {
  it('ships webaudio Spectrum files without a runtime tag or modules', () => {
    const info = JSON.parse(readFileSync(path.join(packDir, 'LivelyInfo.json'), 'utf8'));
    expect(info).toMatchObject({
      Title: 'Spectrum',
      FileName: 'index.html',
      Type: 'webaudio',
      Badge: 'web',
      Author: 'Lively Linux',
      License: 'MIT',
    });
    expect(info.Arguments).toBeUndefined();

    const props = JSON.parse(readFileSync(path.join(packDir, 'LivelyProperties.json'), 'utf8'));
    expect(props.colour.type).toBe('color');
    expect(props).toEqual({
      sensitivity: {
        text: 'Sensitivity',
        type: 'slider',
        value: 1,
        min: 0.2,
        max: 3,
        step: 0.1,
      },
      colour: {
        text: 'Colour',
        type: 'color',
        value: '#4ea1ff',
      },
    });

    const html = readFileSync(path.join(packDir, 'index.html'), 'utf8');
    expect(html).toContain('src="./visualizer-controls.js"');
    expect(html).toContain('src="./main.js"');
    expect(html.indexOf('visualizer-controls.js')).toBeLessThan(html.indexOf('main.js'));
    expect(html).not.toMatch(/type=["']module["']/);
    expect(html).not.toContain('lively-runtime.js');
    expect(mainSrc).toContain('livelyAudioListener');
    expect(mainSrc).toContain('livelyPropertyListener');
    expect(mainSrc).not.toContain('Stop listening');
    expect(mainSrc).not.toContain('Use microphone');
    expect(mainSrc).not.toContain('Audio input');
    expect(mainSrc).not.toContain('/src');
    expect(controlsSrc).not.toContain('/src');
  });
});
