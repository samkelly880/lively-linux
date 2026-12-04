import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bootLivelyProperties,
  postLivelyAudio,
  postToWallpaper,
  valuesFromSchema,
  waitForWallpaperReady,
} from './host';
import { AUDIO_BAND_COUNT } from './protocol';

function frameWithWindow(contentWindow: Window | null): HTMLIFrameElement {
  return { contentWindow } as HTMLIFrameElement;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('postToWallpaper', () => {
  it('no-ops when contentWindow is null', () => {
    expect(() =>
      postToWallpaper(frameWithWindow(null), { lively: 1, type: 'mouse', x: 1, y: 2 }),
    ).not.toThrow();
  });
});

describe('postLivelyAudio', () => {
  it('posts a copied 128-band array and ignores other lengths', () => {
    const posted: unknown[] = [];
    const contentWindow = {
      postMessage(data: unknown) {
        posted.push(data);
      },
    } as unknown as Window;
    const frame = frameWithWindow(contentWindow);
    postLivelyAudio(frame, [1, 2, 3]);
    expect(posted).toEqual([]);
    const bands = Array.from({ length: AUDIO_BAND_COUNT }, (_, i) => i);
    postLivelyAudio(frame, bands);
    expect(posted).toHaveLength(1);
    const message = posted[0] as { type: string; bands: number[] };
    expect(message.type).toBe('audio');
    expect(message.bands).toEqual(bands);
    expect(message.bands).not.toBe(bands);
  });

  it('ignores 128-length audio with non-numeric or sparse entries', () => {
    const posted: unknown[] = [];
    const contentWindow = {
      postMessage(data: unknown) {
        posted.push(data);
      },
    } as unknown as Window;
    const frame = frameWithWindow(contentWindow);
    postLivelyAudio(frame, Array.from({ length: AUDIO_BAND_COUNT }));
    postLivelyAudio(frame, Array.from({ length: AUDIO_BAND_COUNT }, () => '1' as unknown as number));
    postLivelyAudio(frame, Array.from({ length: AUDIO_BAND_COUNT }, () => Number.NaN));
    expect(posted).toEqual([]);
  });
});

describe('valuesFromSchema', () => {
  it('keeps 0, false, empty string, and folderDropdown; skips label/button and missing value', () => {
    expect(
      valuesFromSchema({
        palette: { type: 'dropdown', value: 0 },
        enabled: { type: 'checkbox', value: false },
        label: { type: 'label', value: 'Title' },
        Label: { type: 'LABEL', value: 'Also' },
        reset: { type: 'button', value: true },
        folder: { type: 'folderDropdown', value: 'tex/' },
        colour: { type: 'color', value: '#4ea1ff' },
        empty: { type: 'textbox', value: '' },
        missing: { type: 'slider' },
        undef: { type: 'slider', value: undefined },
        note: 'not-an-object' as unknown as { type: string },
      }),
    ).toEqual({
      palette: 0,
      enabled: false,
      folder: 'tex/',
      colour: '#4ea1ff',
      empty: '',
    });
  });

  it('does not coerce colour strings', () => {
    expect(valuesFromSchema({ accent: { type: 'color', value: '#000000' } })).toEqual({
      accent: '#000000',
    });
  });
});

describe('bootLivelyProperties', () => {
  it('posts each value as a property message', () => {
    const posted: unknown[] = [];
    const contentWindow = {
      postMessage(data: unknown) {
        posted.push(data);
      },
    } as unknown as Window;
    bootLivelyProperties(frameWithWindow(contentWindow), { speed: 1, accent: '#4ea1ff' });
    expect(posted).toEqual([
      { lively: 1, type: 'property', name: 'speed', value: 1 },
      { lively: 1, type: 'property', name: 'accent', value: '#4ea1ff' },
    ]);
  });
});

describe('waitForWallpaperReady', () => {
  function dispatchReady(source: Window) {
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { lively: 1, type: 'ready' },
        source,
      }),
    );
  }

  it('resolves ready from that contentWindow', async () => {
    const contentWindow = {} as Window;
    const { promise } = waitForWallpaperReady({ contentWindow });
    dispatchReady(contentWindow);
    await expect(promise).resolves.toBe('ready');
  });

  it('ignores another iframe ready and non-lively messages', async () => {
    vi.useFakeTimers();
    const contentWindow = {} as Window;
    const other = {} as Window;
    const { promise, startTimeout } = waitForWallpaperReady({ contentWindow, timeoutMs: 1000 });
    startTimeout();
    window.dispatchEvent(
      new MessageEvent('message', { data: { lively: 1, type: 'ready' }, source: other }),
    );
    window.dispatchEvent(new MessageEvent('message', { data: { hello: true }, source: contentWindow }));
    window.dispatchEvent(
      new MessageEvent('message', { data: { lively: 2, type: 'ready' }, source: contentWindow }),
    );
    vi.advanceTimersByTime(999);
    let settled: 'ready' | 'timeout' | 'abort' | undefined;
    void promise.then((value) => {
      settled = value;
    });
    await Promise.resolve();
    expect(settled).toBeUndefined();
    vi.advanceTimersByTime(1);
    await expect(promise).resolves.toBe('timeout');
  });

  it('times out once and ignores a late ready', async () => {
    vi.useFakeTimers();
    const contentWindow = {} as Window;
    const { promise, startTimeout } = waitForWallpaperReady({ contentWindow });
    startTimeout();
    vi.advanceTimersByTime(1000);
    await expect(promise).resolves.toBe('timeout');
    dispatchReady(contentWindow);
    await expect(promise).resolves.toBe('timeout');
  });

  it('abort resolves abort and ignores a later ready or timeout', async () => {
    vi.useFakeTimers();
    const contentWindow = {} as Window;
    const abort = new AbortController();
    const { promise, startTimeout } = waitForWallpaperReady({
      contentWindow,
      signal: abort.signal,
    });
    startTimeout();
    abort.abort();
    await expect(promise).resolves.toBe('abort');
    dispatchReady(contentWindow);
    vi.advanceTimersByTime(5000);
    await expect(promise).resolves.toBe('abort');
  });

  it('already-aborted signal resolves abort without listening', async () => {
    const contentWindow = {} as Window;
    const abort = new AbortController();
    abort.abort();
    const { promise, startTimeout } = waitForWallpaperReady({
      contentWindow,
      signal: abort.signal,
    });
    startTimeout();
    await expect(promise).resolves.toBe('abort');
    dispatchReady(contentWindow);
    await expect(promise).resolves.toBe('abort');
  });
});
