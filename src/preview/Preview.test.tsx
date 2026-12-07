import { createRef } from 'react';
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
    folder: { type: 'folderDropdown', value: 'tex/' },
  },
};

describe('Preview runtime boot', () => {
  beforeEach(() => {
    bootLivelyProperties.mockClear();
    waitForWallpaperReady.mockClear();
  });

  it('keeps unique-origin sandbox and boots schema extras overlaid with passed values', async () => {
    render(
      <Preview
        pack={pack}
        values={{ speed: 1.6, palette: 0 }}
        iframeRef={createRef<HTMLIFrameElement>()}
      />,
    );
    const iframe = screen.getByTitle('Web Demo');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(iframe).toHaveAttribute('src', '/wallpapers/web-demo/index.html');
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    const values = bootLivelyProperties.mock.calls[0]?.[1];
    expect(values).toEqual({ speed: 1.6, palette: 0, folder: 'tex/' });
  });

  it('lets passed interactive values win over schema defaults of the same name', async () => {
    render(
      <Preview
        pack={pack}
        values={{ speed: 9, folder: 'override/' }}
        iframeRef={createRef<HTMLIFrameElement>()}
      />,
    );
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    expect(bootLivelyProperties.mock.calls[0]?.[1]).toMatchObject({
      speed: 9,
      folder: 'override/',
      palette: 0,
    });
  });

  it('re-posts the latest values 50ms later without re-booting on value rerenders', async () => {
    vi.useFakeTimers();
    const iframeRef = createRef<HTMLIFrameElement>();
    const { rerender } = render(
      <Preview pack={pack} values={{ speed: 1 }} iframeRef={iframeRef} />,
    );
    await Promise.resolve();
    const before = bootLivelyProperties.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    rerender(<Preview pack={pack} values={{ speed: 1.8 }} iframeRef={iframeRef} />);
    expect(bootLivelyProperties.mock.calls.length).toBe(before);
    vi.advanceTimersByTime(49);
    expect(bootLivelyProperties.mock.calls.length).toBe(before);
    vi.advanceTimersByTime(1);
    expect(bootLivelyProperties.mock.calls.length).toBeGreaterThan(before);
    expect(bootLivelyProperties.mock.calls.at(-1)?.[1]).toMatchObject({ speed: 1.8, folder: 'tex/' });
    vi.useRealTimers();
  });
});
