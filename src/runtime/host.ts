import type { LivelyPropertiesSchema } from '../types';
import {
  AUDIO_BAND_COUNT,
  isLivelyPageMessage,
  LIVELY_PROTOCOL,
  READY_TIMEOUT_MS,
  type LivelyHostMessage,
} from './protocol';

export function postToWallpaper(frame: HTMLIFrameElement, message: LivelyHostMessage): void {
  frame.contentWindow?.postMessage(message, '*');
}

export function postLivelyProperty(
  frame: HTMLIFrameElement,
  name: string,
  value: unknown,
): void {
  postToWallpaper(frame, { lively: LIVELY_PROTOCOL, type: 'property', name, value });
}

export function postLivelyMouse(frame: HTMLIFrameElement, x: number, y: number): void {
  postToWallpaper(frame, { lively: LIVELY_PROTOCOL, type: 'mouse', x, y });
}

export function postLivelyAudio(frame: HTMLIFrameElement, bands: number[]): void {
  if (!Array.isArray(bands) || bands.length !== AUDIO_BAND_COUNT) return;
  postToWallpaper(frame, { lively: LIVELY_PROTOCOL, type: 'audio', bands: bands.slice() });
}

export function valuesFromSchema(properties: LivelyPropertiesSchema): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const name of Object.keys(properties)) {
    const entry = properties[name];
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const typeValue = (entry as { type?: unknown }).type;
    const type = typeof typeValue === 'string' ? typeValue.toLowerCase() : '';
    if (type === 'label' || type === 'button') continue;
    if (!Object.prototype.hasOwnProperty.call(entry, 'value')) continue;
    const value = (entry as { value?: unknown }).value;
    if (value === undefined) continue;
    values[name] = value;
  }
  return values;
}

export function bootLivelyProperties(
  frame: HTMLIFrameElement,
  values: Record<string, unknown>,
): void {
  for (const [name, value] of Object.entries(values)) {
    postLivelyProperty(frame, name, value);
  }
}

export interface WaitForWallpaperReadyOptions {
  contentWindow: Window | null;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface WallpaperReadyHandle {
  promise: Promise<'ready' | 'timeout'>;
  startTimeout: () => void;
}

export function waitForWallpaperReady(
  options: WaitForWallpaperReadyOptions,
): WallpaperReadyHandle {
  const timeoutMs = options.timeoutMs ?? READY_TIMEOUT_MS;
  const contentWindow = options.contentWindow;
  const signal = options.signal;

  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolveDone: (value: 'ready' | 'timeout') => void = () => {};

  const promise = new Promise<'ready' | 'timeout'>((resolve) => {
    resolveDone = resolve;
  });

  const finish = (value: 'ready' | 'timeout') => {
    if (settled) return;
    settled = true;
    if (timer !== undefined) clearTimeout(timer);
    window.removeEventListener('message', onMessage);
    resolveDone(value);
  };

  const onMessage = (event: MessageEvent) => {
    if (event.source !== contentWindow) return;
    if (!isLivelyPageMessage(event.data)) return;
    finish('ready');
  };

  const startTimeout = () => {
    if (settled || timer !== undefined) return;
    timer = setTimeout(() => finish('timeout'), timeoutMs);
  };

  if (signal?.aborted) {
    window.removeEventListener('message', onMessage);
    return { promise: new Promise(() => {}), startTimeout: () => {} };
  }

  window.addEventListener('message', onMessage);
  signal?.addEventListener(
    'abort',
    () => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    },
    { once: true },
  );

  return { promise, startTimeout };
}
