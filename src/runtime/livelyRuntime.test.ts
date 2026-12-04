import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

const runtimeSrc = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'lively-runtime.js'),
  'utf8',
);

type RuntimeWindow = {
  __livelyLinuxRuntime?: boolean;
  livelyPropertyListener?: unknown;
  livelyMouseMove?: unknown;
  livelyAudioListener?: unknown;
  parent: { postMessage: (data: unknown, origin: string) => void };
  addEventListener: (type: string, handler: (event: MessageEvent) => void) => void;
  dispatchEvent?: (event: Event) => boolean;
  document: { readyState: string; addEventListener: (type: string, handler: () => void) => void };
};

function loadRuntime(
  readyState = 'loading',
  postMessageImpl?: (data: unknown, origin: string) => void,
) {
  const posted: Array<{ data: unknown; origin: string }> = [];
  const messageHandlers: Array<(event: MessageEvent) => void> = [];
  const domHandlers: Array<() => void> = [];
  const parent = {
    postMessage(data: unknown, origin: string) {
      if (postMessageImpl) {
        postMessageImpl(data, origin);
        return;
      }
      posted.push({ data, origin });
    },
  };
  const ctx: Record<string, unknown> = {
    window: undefined,
    parent,
    document: {
      readyState,
      addEventListener(_type: string, handler: () => void) {
        domHandlers.push(handler);
      },
    },
    Promise,
    setTimeout,
  };
  const win = {
    parent,
    addEventListener(type: string, handler: (event: MessageEvent) => void) {
      if (type === 'message') messageHandlers.push(handler);
    },
    document: ctx.document,
  } as unknown as RuntimeWindow;
  ctx.window = win;
  ctx.parent = parent;
  vm.runInNewContext(runtimeSrc, ctx);
  return {
    win,
    posted,
    messageHandlers,
    fireDomContentLoaded() {
      for (const handler of domHandlers) handler();
    },
    injectAgain() {
      vm.runInNewContext(runtimeSrc, ctx);
    },
    dispatchFrom(source: unknown, data: unknown) {
      const event = { source, data } as MessageEvent;
      for (const handler of messageHandlers) handler(event);
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('lively-runtime.js', () => {
  it('does not post ready before DOMContentLoaded', () => {
    const runtime = loadRuntime('loading');
    expect(runtime.posted).toEqual([]);
    runtime.fireDomContentLoaded();
    expect(runtime.posted).toEqual([{ data: { lively: 1, type: 'ready' }, origin: '*' }]);
  });

  it('posts ready once on a microtask when the document is already interactive', async () => {
    const runtime = loadRuntime('interactive');
    expect(runtime.posted).toEqual([]);
    await Promise.resolve();
    expect(runtime.posted).toHaveLength(1);
    runtime.fireDomContentLoaded();
    await Promise.resolve();
    expect(runtime.posted).toHaveLength(1);
  });

  it('double inject still posts ready once and registers one listener', async () => {
    const runtime = loadRuntime('complete');
    runtime.injectAgain();
    await Promise.resolve();
    expect(runtime.posted).toHaveLength(1);
    expect(runtime.messageHandlers).toHaveLength(1);
  });

  it('looks up listeners at dispatch time and ignores non-parent sources', () => {
    const runtime = loadRuntime('loading');
    const property = vi.fn();
    const mouse = vi.fn();
    const audio = vi.fn();
    runtime.dispatchFrom(runtime.win.parent, {
      lively: 1,
      type: 'property',
      name: 'speed',
      value: 1.5,
    });
    expect(property).not.toHaveBeenCalled();
    runtime.win.livelyPropertyListener = property;
    runtime.win.livelyMouseMove = mouse;
    runtime.win.livelyAudioListener = audio;
    runtime.dispatchFrom(runtime.win.parent, {
      lively: 1,
      type: 'property',
      name: 'speed',
      value: 1.5,
    });
    runtime.dispatchFrom(runtime.win.parent, { lively: 1, type: 'mouse', x: 4, y: 8 });
    const bands = Array.from({ length: 128 }, () => 0.2);
    runtime.dispatchFrom(runtime.win.parent, { lively: 1, type: 'audio', bands });
    runtime.dispatchFrom(runtime.win.parent, { lively: 1, type: 'audio', bands: [1] });
    runtime.dispatchFrom(runtime.win.parent, {
      lively: 1,
      type: 'audio',
      bands: Array.from({ length: 128 }),
    });
    runtime.dispatchFrom(runtime.win.parent, {
      lively: 1,
      type: 'audio',
      bands: Array.from({ length: 128 }, () => '0'),
    });
    runtime.dispatchFrom({}, { lively: 1, type: 'property', name: 'speed', value: 9 });
    expect(property).toHaveBeenCalledTimes(1);
    expect(property).toHaveBeenCalledWith('speed', 1.5);
    expect(mouse).toHaveBeenCalledWith(4, 8);
    expect(audio).toHaveBeenCalledTimes(1);
    expect(audio).toHaveBeenCalledWith(bands);
  });

  it('missing listeners do not throw and never dispatch pointer events', () => {
    const runtime = loadRuntime('loading');
    const dispatchEvent = vi.fn();
    (runtime.win as { dispatchEvent: (event: Event) => boolean }).dispatchEvent = dispatchEvent;
    expect(() =>
      runtime.dispatchFrom(runtime.win.parent, { lively: 1, type: 'mouse', x: 1, y: 2 }),
    ).not.toThrow();
    expect(() =>
      runtime.dispatchFrom(runtime.win.parent, {
        lively: 1,
        type: 'property',
        name: 'speed',
        value: 1,
      }),
    ).not.toThrow();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('retries ready when postMessage throws before it is marked sent', async () => {
    let attempts = 0;
    const posted: Array<{ data: unknown; origin: string }> = [];
    const runtime = loadRuntime('interactive', (data, origin) => {
      attempts += 1;
      if (attempts === 1) throw new Error('transient');
      posted.push({ data, origin });
    });
    await Promise.resolve();
    expect(posted).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(attempts).toBe(2);
    expect(posted).toEqual([{ data: { lively: 1, type: 'ready' }, origin: '*' }]);
    runtime.fireDomContentLoaded();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(posted).toHaveLength(1);
  });
});
