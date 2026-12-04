import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WallpaperPack } from '../types';

const { bootLivelyProperties, waitForWallpaperReady } = vi.hoisted(() => ({
  bootLivelyProperties: vi.fn(),
  waitForWallpaperReady: vi.fn(() => ({
    promise: Promise.resolve('ready' as const),
    startTimeout: () => {},
  })),
}));

vi.mock('../runtime/host', async () => {
  const actual = await vi.importActual<typeof import('../runtime/host')>('../runtime/host');
  return {
    ...actual,
    bootLivelyProperties,
    waitForWallpaperReady,
  };
});

import { Preview } from './Preview';

const pack: WallpaperPack = {
  id: 'web-demo',
  title: 'Web Demo',
  badge: 'web',
  entryUrl: '/wallpapers/web-demo/index.html',
  thumbnailUrl: null,
  audioEnabled: false,
  properties: {
    speed: { type: 'slider', value: 1 },
    palette: { type: 'dropdown', value: 0 },
    label: { type: 'label', value: 'Skip' },
  },
};

describe('Preview runtime boot', () => {
  beforeEach(() => {
    bootLivelyProperties.mockClear();
    waitForWallpaperReady.mockClear();
  });

  it('keeps unique-origin sandbox and boots schema values after ready', async () => {
    render(<Preview pack={pack} />);
    const iframe = screen.getByTitle('Web Demo');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe).toHaveAttribute('src', '/wallpapers/web-demo/index.html');
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    const values = bootLivelyProperties.mock.calls[0]?.[1];
    expect(values).toEqual({ speed: 1, palette: 0 });
  });

  it('re-posts the same boot values 50ms later', async () => {
    vi.useFakeTimers();
    render(<Preview pack={pack} />);
    await Promise.resolve();
    const before = bootLivelyProperties.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    vi.advanceTimersByTime(49);
    expect(bootLivelyProperties.mock.calls.length).toBe(before);
    vi.advanceTimersByTime(1);
    expect(bootLivelyProperties.mock.calls.length).toBeGreaterThan(before);
    vi.useRealTimers();
  });
});
