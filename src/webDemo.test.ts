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
  'web-demo',
);

const controlsSrc = readFileSync(path.join(packDir, 'web-demo-controls.js'), 'utf8');
const mainSrc = readFileSync(path.join(packDir, 'main.js'), 'utf8');

function loadControls() {
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(controlsSrc, ctx);
  return ctx as {
    WEB_DEMO_DEFAULT_SPEED: number;
    WEB_DEMO_DEFAULT_ACCENT: string;
    WEB_DEMO_BASE_DURATION_A: number;
    WEB_DEMO_BASE_DURATION_B: number;
    createWebDemoState: () => {
      speed: number;
      accent: string;
      pointerX: number;
      pointerY: number;
      followX: number;
      followY: number;
      targetFollowX: number;
      targetFollowY: number;
    };
    applyWebDemoProperty: (
      state: Record<string, unknown>,
      name: string,
      val: unknown,
    ) => Record<string, unknown>;
    moveWebDemoPointer: (
      state: Record<string, unknown>,
      x: number,
      y: number,
      viewportWidth?: number,
      viewportHeight?: number,
    ) => Record<string, unknown>;
    tickWebDemoFollow: (state: Record<string, unknown>) => Record<string, unknown>;
    webDemoDurationSeconds: (speed: number, base: number) => number;
  };
}

function loadPack() {
  const css: Record<string, string> = {};
  const listeners: Record<string, (event: { clientX: number; clientY: number }) => void> = {};
  const ctx: Record<string, unknown> = {};
  const win: Record<string, unknown> = {
    innerWidth: 400,
    innerHeight: 300,
    requestAnimationFrame: undefined,
  };
  const document = {
    documentElement: {
      clientWidth: 400,
      clientHeight: 300,
      style: {
        setProperty(name: string, value: string) {
          css[name] = value;
        },
      },
    },
    addEventListener(type: string, handler: (event: { clientX: number; clientY: number }) => void) {
      listeners[type] = handler;
    },
  };
  ctx.window = win;
  ctx.document = document;
  vm.runInNewContext(`${controlsSrc}\n${mainSrc}`, ctx);
  return {
    win: win as {
      livelyPropertyListener: (name: string, val: unknown) => void;
      livelyMouseMove: (x: number, y: number) => void;
    },
    css,
    listeners,
    ctx,
  };
}

describe('web-demo-controls.js', () => {
  it('maps speed and accent through the property helper', () => {
    const { applyWebDemoProperty, createWebDemoState, webDemoDurationSeconds } = loadControls();
    const state = createWebDemoState();
    applyWebDemoProperty(state, 'speed', 2);
    applyWebDemoProperty(state, 'accent', '#ff8800');
    expect(state.speed).toBe(2);
    expect(state.accent).toBe('#ff8800');
    expect(webDemoDurationSeconds(2, 12)).toBe(6);
    applyWebDemoProperty(state, 'unknown', 99);
    expect(state.speed).toBe(2);
    expect(state.accent).toBe('#ff8800');
  });

  it('records pointer CSS pixels and eases follow toward them', () => {
    const { createWebDemoState, moveWebDemoPointer, tickWebDemoFollow } = loadControls();
    const state = createWebDemoState();
    moveWebDemoPointer(state, 80, 40, 400, 300);
    expect(state.pointerX).toBe(80);
    expect(state.pointerY).toBe(40);
    tickWebDemoFollow(state);
    expect(state.followX).not.toBe(0);
    expect(state.followY).not.toBe(0);
  });
});

describe('web-demo pack scripts', () => {
  it('applies livelyPropertyListener and livelyMouseMove after hardcoded defaults', () => {
    const { win, css } = loadPack();
    expect(css['--web-demo-accent']).toBe('#4ea1ff');
    expect(css['--web-demo-duration-a']).toBe('12s');
    win.livelyPropertyListener('speed', 2);
    win.livelyPropertyListener('accent', '#112233');
    win.livelyPropertyListener('nope', true);
    expect(css['--web-demo-accent']).toBe('#112233');
    expect(css['--web-demo-duration-a']).toBe('6s');
    win.livelyMouseMove(10, 20);
    expect(css['--web-demo-follow-x']).toBeDefined();
  });

  it('wires native pointermove to the same helper', () => {
    const { listeners, css } = loadPack();
    expect(typeof listeners.pointermove).toBe('function');
    listeners.pointermove({ clientX: 120, clientY: 80 });
    expect(css['--web-demo-follow-x']).toBeDefined();
  });
});

describe('web-demo pack on disk', () => {
  it('ships properties, classic scripts, and no injected runtime tag', () => {
    const info = JSON.parse(readFileSync(path.join(packDir, 'LivelyInfo.json'), 'utf8'));
    expect(info).toMatchObject({
      Title: 'Web Demo',
      FileName: 'index.html',
      Type: 'web',
      Badge: 'web',
    });
    expect(info.Desc).toMatch(/pointer/i);
    expect(info.Arguments).toBeUndefined();

    const props = JSON.parse(readFileSync(path.join(packDir, 'LivelyProperties.json'), 'utf8'));
    expect(props).toEqual({
      speed: {
        type: 'slider',
        text: 'Speed',
        value: 1,
        min: 0.2,
        max: 2,
        step: 0.1,
      },
      accent: {
        type: 'color',
        text: 'Accent',
        value: '#4ea1ff',
      },
    });

    const html = readFileSync(path.join(packDir, 'index.html'), 'utf8');
    expect(html).toContain('src="./web-demo-controls.js"');
    expect(html).toContain('src="./main.js"');
    expect(html.indexOf('web-demo-controls.js')).toBeLessThan(html.indexOf('main.js'));
    expect(html).not.toMatch(/type=["']module["']/);
    expect(html).not.toContain('lively-runtime.js');

    expect(mainSrc).toContain('livelyPropertyListener');
    expect(mainSrc).toContain('livelyMouseMove');
    expect(mainSrc).toContain('pointermove');
    expect(mainSrc).not.toContain('livelyAudioListener');
    expect(mainSrc).not.toContain('/src');
    expect(controlsSrc).not.toContain('/src');
  });
});
