import { AUDIO_BAND_COUNT } from './protocol';

export function mapByteFrequencyToLivelyBands(bytes: ArrayLike<number>): number[] {
  const bands = new Array<number>(AUDIO_BAND_COUNT);
  const length = bytes.length;
  for (let i = 0; i < AUDIO_BAND_COUNT; i++) {
    if (i >= length) {
      bands[i] = 0;
      continue;
    }
    const raw = Number(bytes[i]);
    if (!Number.isFinite(raw)) {
      bands[i] = 0;
      continue;
    }
    const mapped = raw / 255;
    bands[i] = mapped < 0 ? 0 : mapped > 1 ? 1 : mapped;
  }
  return bands;
}
