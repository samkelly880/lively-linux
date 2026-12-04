export const LIVELY_PROTOCOL = 1;
export const AUDIO_BAND_COUNT = 128;
export const READY_TIMEOUT_MS = 1000;

export type LivelyHostMessage =
  | { lively: 1; type: 'property'; name: string; value: unknown }
  | { lively: 1; type: 'mouse'; x: number; y: number }
  | { lively: 1; type: 'audio'; bands: number[] };

export type LivelyPageMessage = { lively: 1; type: 'ready' };

function isRecord(data: unknown): data is Record<string, unknown> {
  return data !== null && typeof data === 'object';
}

export function isLivelyHostMessage(data: unknown): data is LivelyHostMessage {
  if (!isRecord(data) || data.lively !== LIVELY_PROTOCOL) return false;
  if (data.type === 'property') {
    return typeof data.name === 'string';
  }
  if (data.type === 'mouse') {
    return typeof data.x === 'number' && typeof data.y === 'number';
  }
  if (data.type === 'audio') {
    return Array.isArray(data.bands) && data.bands.length === AUDIO_BAND_COUNT;
  }
  return false;
}

export function isLivelyPageMessage(data: unknown): data is LivelyPageMessage {
  return isRecord(data) && data.lively === LIVELY_PROTOCOL && data.type === 'ready';
}
