import { afterEach, describe, expect, it, vi } from 'vitest';
import { SELECTED_WALLPAPER_KEY, writeSelected } from './storage';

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
