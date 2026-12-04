import { describe, expect, it } from 'vitest';
import {
  AUDIO_BAND_COUNT,
  isLivelyHostMessage,
  isLivelyPageMessage,
  LIVELY_PROTOCOL,
} from './protocol';

describe('isLivelyHostMessage', () => {
  it('accepts property, mouse, and 128-band audio envelopes', () => {
    expect(
      isLivelyHostMessage({ lively: LIVELY_PROTOCOL, type: 'property', name: 'speed', value: 1 }),
    ).toBe(true);
    expect(isLivelyHostMessage({ lively: 1, type: 'mouse', x: 10, y: 20 })).toBe(true);
    expect(
      isLivelyHostMessage({
        lively: 1,
        type: 'audio',
        bands: Array.from({ length: AUDIO_BAND_COUNT }, () => 0),
      }),
    ).toBe(true);
  });

  it('rejects wrong version, unknown type, and short audio', () => {
    expect(isLivelyHostMessage({ lively: 2, type: 'ready' })).toBe(false);
    expect(isLivelyHostMessage({ lively: 1, type: 'pause' })).toBe(false);
    expect(isLivelyHostMessage({ lively: 1, type: 'audio', bands: [1, 2, 3] })).toBe(false);
    expect(isLivelyHostMessage(null)).toBe(false);
    expect(isLivelyHostMessage('ready')).toBe(false);
  });

  it('rejects 128-length audio that is sparse, non-numeric, or non-finite', () => {
    const sparse = Array.from({ length: AUDIO_BAND_COUNT });
    expect(isLivelyHostMessage({ lively: 1, type: 'audio', bands: sparse })).toBe(false);
    const strings = Array.from({ length: AUDIO_BAND_COUNT }, () => '0');
    expect(isLivelyHostMessage({ lively: 1, type: 'audio', bands: strings })).toBe(false);
    const nan = Array.from({ length: AUDIO_BAND_COUNT }, () => Number.NaN);
    expect(isLivelyHostMessage({ lively: 1, type: 'audio', bands: nan })).toBe(false);
    const inf = Array.from({ length: AUDIO_BAND_COUNT }, () => Number.POSITIVE_INFINITY);
    expect(isLivelyHostMessage({ lively: 1, type: 'audio', bands: inf })).toBe(false);
  });
});

describe('isLivelyPageMessage', () => {
  it('accepts only ready telemetry', () => {
    expect(isLivelyPageMessage({ lively: 1, type: 'ready' })).toBe(true);
    expect(isLivelyPageMessage({ lively: 1, type: 'property', name: 'x', value: 1 })).toBe(false);
    expect(isLivelyPageMessage({ type: 'ready' })).toBe(false);
  });
});
