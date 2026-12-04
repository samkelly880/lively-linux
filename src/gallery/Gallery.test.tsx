import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SELECTED_WALLPAPER_KEY } from '../storage';
import type { WallpaperPack } from '../types';

const { mockCatalog } = vi.hoisted(() => {
  const extras = { properties: {}, audioEnabled: false };
  const catalog: WallpaperPack[] = [
    {
      id: 'fluid',
      title: 'Fluid',
      badge: 'web',
      entryUrl: '/wallpapers/fluid/index.html',
      thumbnailUrl: '/wallpapers/fluid/thumbnail.svg',
      ...extras,
    },
    {
      id: 'shader-demo',
      title: 'Nebula',
      badge: 'shader',
      entryUrl: '/wallpapers/shader-demo/index.html',
      thumbnailUrl: '/wallpapers/shader-demo/thumbnail.svg',
      ...extras,
    },
    {
      id: 'video-demo',
      title: 'Video Demo',
      badge: 'video',
      entryUrl: '/wallpapers/video-demo/index.html',
      thumbnailUrl: '/wallpapers/video-demo/thumbnail.svg',
      ...extras,
    },
    {
      id: 'web-demo',
      title: 'Web Demo',
      badge: 'web',
      entryUrl: '/wallpapers/web-demo/index.html',
      thumbnailUrl: '/wallpapers/web-demo/thumbnail.svg',
      ...extras,
    },
  ];
  return { mockCatalog: catalog };
});

vi.mock('../catalog.generated.ts', () => ({
  generatedCatalog: mockCatalog,
}));

vi.mock('../runtime/host', () => ({
  waitForWallpaperReady: () => ({
    promise: Promise.resolve('ready' as const),
    startTimeout: () => {},
  }),
  bootLivelyProperties: () => {},
  valuesFromSchema: () => ({}),
  postToWallpaper: () => {},
  postLivelyProperty: () => {},
  postLivelyMouse: () => {},
  postLivelyAudio: () => {},
}));

import App from '../App';

describe('gallery shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders four tiles with titles and badges and defaults to Fluid', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^fluid/i })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /web demo/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /nebula/i })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /video demo/i })).toBeInTheDocument();
    expect(screen.getAllByText('web')).toHaveLength(2);
    expect(screen.getByText('shader')).toBeInTheDocument();
    expect(screen.getByText('video')).toBeInTheDocument();
    const iframe = screen.getByTitle('Fluid');
    expect(iframe).toHaveAttribute('src', '/wallpapers/fluid/index.html');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(window.localStorage.getItem(SELECTED_WALLPAPER_KEY)).toBeNull();
  });

  it('applies a wallpaper when localStorage setItem throws', async () => {
    const user = userEvent.setup();
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    render(<App />);
    await user.click(screen.getByRole('button', { name: /nebula/i }));
    expect(screen.getByTitle('Nebula')).toHaveAttribute('src', '/wallpapers/shader-demo/index.html');
    expect(screen.getByRole('button', { name: /nebula/i })).toHaveAttribute('aria-pressed', 'true');
    setItem.mockRestore();
  });

  it('applies shader-demo to the iframe and stores the selection on click', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /nebula/i }));
    const iframe = screen.getByTitle('Nebula');
    expect(iframe).toHaveAttribute('src', '/wallpapers/shader-demo/index.html');
    expect(iframe).toHaveAttribute('sandbox', 'allow-scripts');
    expect(iframe.getAttribute('sandbox')).not.toMatch(/allow-same-origin/);
    expect(window.localStorage.getItem(SELECTED_WALLPAPER_KEY)).toBe('shader-demo');
    expect(screen.getByRole('button', { name: /nebula/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('restores a stored wallpaper on load', () => {
    window.localStorage.setItem(SELECTED_WALLPAPER_KEY, 'video-demo');
    render(<App />);
    const iframe = screen.getByTitle('Video Demo');
    expect(iframe).toHaveAttribute('src', '/wallpapers/video-demo/index.html');
    expect(screen.getByRole('button', { name: /video demo/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the properties rail collapsed', () => {
    const { container } = render(<App />);
    const rail = container.querySelector('[data-region="properties"]');
    expect(rail).toHaveAttribute('data-region', 'properties');
    expect(rail).toHaveClass('properties-rail');
    expect(rail).toHaveAttribute('aria-hidden', 'true');
  });
});
