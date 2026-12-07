import { describe, expect, it } from 'vitest';
import { mapByteFrequencyToLivelyBands } from './audioBands';
import { AUDIO_BAND_COUNT, isAudioBands } from './protocol';

describe('mapByteFrequencyToLivelyBands', () => {
  it('maps a 128-bin byte FFT bass-first into a dense 0..1 array', () => {
    const bytes = new Uint8Array(AUDIO_BAND_COUNT);
    bytes[0] = 255;
    bytes[1] = 0;
    bytes[2] = 128;
    const bands = mapByteFrequencyToLivelyBands(bytes);
    expect(bands).toHaveLength(AUDIO_BAND_COUNT);
    expect(bands[0]).toBe(1);
    expect(bands[1]).toBe(0);
    expect(bands[2]).toBeCloseTo(128 / 255);
    expect(Object.getPrototypeOf(bands)).toBe(Array.prototype);
    expect(bands).not.toBeInstanceOf(Uint8Array);
    expect(isAudioBands(bands)).toBe(true);
  });

  it('pads a short source with zeros and still returns 128 bins', () => {
    const bands = mapByteFrequencyToLivelyBands([255, 0]);
    expect(bands).toHaveLength(AUDIO_BAND_COUNT);
    expect(bands[0]).toBe(1);
    expect(bands[1]).toBe(0);
    expect(bands[2]).toBe(0);
    expect(bands[127]).toBe(0);
    expect(isAudioBands(bands)).toBe(true);
  });

  it('ignores bins past 128 on a longer source', () => {
    const bytes = new Uint8Array(256);
    bytes[0] = 51;
    bytes[127] = 255;
    bytes[128] = 255;
    const bands = mapByteFrequencyToLivelyBands(bytes);
    expect(bands).toHaveLength(AUDIO_BAND_COUNT);
    expect(bands[0]).toBeCloseTo(51 / 255);
    expect(bands[127]).toBe(1);
    expect(isAudioBands(bands)).toBe(true);
  });

  it('clamps out-of-range values and treats non-finite bins as 0', () => {
    const source = Array.from({ length: AUDIO_BAND_COUNT }, () => 0);
    source[0] = 400;
    source[1] = -20;
    source[2] = Number.NaN;
    source[3] = Number.POSITIVE_INFINITY;
    const bands = mapByteFrequencyToLivelyBands(source);
    expect(bands[0]).toBe(1);
    expect(bands[1]).toBe(0);
    expect(bands[2]).toBe(0);
    expect(bands[3]).toBe(0);
    expect(isAudioBands(bands)).toBe(true);
  });
});
