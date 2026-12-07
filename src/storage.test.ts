import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SELECTED_WALLPAPER_KEY,
  propertiesKey,
  readProperties,
  writeProperties,
  writeSelected,
} from './storage';

describe('writeSelected', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('stores the id when localStorage is available', () => {
    writeSelected('shader-demo');
    expect(window.localStorage.getItem(SELECTED_WALLPAPER_KEY)).toBe('shader-demo');
  });

  it('does not throw when setItem fails', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    expect(() => writeSelected('shader-demo')).not.toThrow();
  });
});

describe('wallpaper property storage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('round-trips a JSON map under lively.properties.<id>', () => {
    const values = { speed: 1.5, bloom: false, accent: '#112233' };
    writeProperties('fluid', values);
    expect(window.localStorage.getItem(propertiesKey('fluid'))).toBe(JSON.stringify(values));
    expect(readProperties('fluid')).toEqual(values);
  });

  it('returns null for missing, invalid JSON, and arrays', () => {
    expect(readProperties('fluid')).toBeNull();
    window.localStorage.setItem(propertiesKey('fluid'), '{');
    expect(readProperties('fluid')).toBeNull();
    window.localStorage.setItem(propertiesKey('fluid'), '[]');
    expect(readProperties('fluid')).toBeNull();
    window.localStorage.setItem(propertiesKey('fluid'), 'null');
    expect(readProperties('fluid')).toBeNull();
  });

  it('does not throw when getItem or setItem fails', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    expect(() => readProperties('fluid')).not.toThrow();
    expect(readProperties('fluid')).toBeNull();
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    expect(() => writeProperties('fluid', { speed: 1 })).not.toThrow();
  });
});
