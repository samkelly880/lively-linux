import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SELECTED_WALLPAPER_KEY, propertiesKey } from '../storage';
import type { WallpaperPack } from '../types';

const { mockCatalog } = vi.hoisted(() => {
  const catalog: WallpaperPack[] = [
    {
      id: 'fluid',
      title: 'Fluid',
      badge: 'web',
      entryUrl: '/wallpapers/fluid/index.html',
      thumbnailUrl: '/wallpapers/fluid/thumbnail.svg',
      audioEnabled: false,
      properties: {
        speed: { type: 'slider', text: 'Speed', value: 1, min: 0.2, max: 2, step: 0.1 },
        colorIntensity: {
          type: 'slider',
          text: 'Colour intensity',
          value: 0.8,
          min: 0,
          max: 1,
          step: 0.05,
        },
        bloom: { type: 'checkbox', text: 'Bloom', value: true },
      },
    },
    {
      id: 'shader-demo',
      title: 'Nebula',
      badge: 'shader',
      entryUrl: '/wallpapers/shader-demo/index.html',
      thumbnailUrl: '/wallpapers/shader-demo/thumbnail.svg',
      audioEnabled: false,
      properties: {
        speed: { type: 'slider', text: 'Speed', value: 1, min: 0.2, max: 2, step: 0.1 },
        palette: {
          type: 'dropdown',
          text: 'Palette',
          value: 0,
          items: ['Midnight', 'Ember', 'Ice', 'Magenta'],
        },
      },
    },
    {
      id: 'video-demo',
      title: 'Video Demo',
      badge: 'video',
      entryUrl: '/wallpapers/video-demo/index.html',
      thumbnailUrl: '/wallpapers/video-demo/thumbnail.svg',
      audioEnabled: false,
      properties: {},
    },
    {
      id: 'web-demo',
      title: 'Web Demo',
      badge: 'web',
      entryUrl: '/wallpapers/web-demo/index.html',
      thumbnailUrl: '/wallpapers/web-demo/thumbnail.svg',
      audioEnabled: false,
      properties: {
        speed: { type: 'slider', text: 'Speed', value: 1, min: 0.2, max: 2, step: 0.1 },
        accent: { type: 'color', text: 'Accent', value: '#4ea1ff' },
      },
    },
  ];
  return { mockCatalog: catalog };
});

const { bootLivelyProperties, waitForWallpaperReady, postLivelyProperty } = vi.hoisted(() => ({
  bootLivelyProperties: vi.fn(),
  waitForWallpaperReady: vi.fn(() => ({
    promise: Promise.resolve('ready' as const),
    startTimeout: () => {},
  })),
  postLivelyProperty: vi.fn(),
}));

vi.mock('../catalog.generated.ts', () => ({
  generatedCatalog: mockCatalog,
}));

vi.mock('../runtime/host', async () => {
  const actual = await vi.importActual<typeof import('../runtime/host')>('../runtime/host');
  return {
    ...actual,
    bootLivelyProperties,
    waitForWallpaperReady,
    postLivelyProperty,
  };
});

import App from '../App';

describe('gallery shell', () => {
  beforeEach(() => {
    window.localStorage.clear();
    bootLivelyProperties.mockClear();
    waitForWallpaperReady.mockClear();
    postLivelyProperty.mockClear();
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

  it('opens the properties rail for Fluid and collapses it for Video Demo', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    expect(container.querySelector('.shell')).toHaveClass('shell--properties');
    const rail = container.querySelector('[data-region="properties"]');
    expect(rail).toHaveClass('properties-rail');
    expect(rail).not.toHaveAttribute('aria-hidden');
    expect(rail).toHaveAttribute('aria-label', 'Properties');
    expect(screen.getByRole('heading', { name: 'Properties' })).toBeInTheDocument();
    expect(screen.getByLabelText('Speed')).toBeInTheDocument();
    expect(screen.getByLabelText('Bloom')).toBeChecked();

    await user.click(screen.getByRole('button', { name: /video demo/i }));
    expect(container.querySelector('.shell')).not.toHaveClass('shell--properties');
    const collapsed = container.querySelector('[data-region="properties"]');
    expect(collapsed).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('heading', { name: 'Properties' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore defaults' })).not.toBeInTheDocument();
  });

  it('writes typed property values to storage and posts them live', async () => {
    render(<App />);
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '1.5' } });
    expect(postLivelyProperty).toHaveBeenCalledWith(expect.any(HTMLIFrameElement), 'speed', 1.5);
    expect(JSON.parse(window.localStorage.getItem(propertiesKey('fluid')) ?? '{}')).toMatchObject({
      speed: 1.5,
      bloom: true,
    });
    fireEvent.click(screen.getByLabelText('Bloom'));
    expect(postLivelyProperty).toHaveBeenCalledWith(expect.any(HTMLIFrameElement), 'bloom', false);
    expect(JSON.parse(window.localStorage.getItem(propertiesKey('fluid')) ?? '{}')).toMatchObject({
      bloom: false,
    });
  });

  it('restores schema defaults in the DOM, storage, and wallpaper posts', async () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByLabelText('Bloom'));
    expect(screen.getByLabelText('Speed')).toHaveValue('1.5');
    expect(screen.getByLabelText('Bloom')).not.toBeChecked();
    postLivelyProperty.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }));
    expect(screen.getByLabelText('Speed')).toHaveValue('1');
    expect(screen.getByLabelText('Bloom')).toBeChecked();
    expect(JSON.parse(window.localStorage.getItem(propertiesKey('fluid')) ?? '{}')).toEqual({
      speed: 1,
      colorIntensity: 0.8,
      bloom: true,
    });
    expect(postLivelyProperty).toHaveBeenCalledWith(expect.any(HTMLIFrameElement), 'speed', 1);
    expect(postLivelyProperty).toHaveBeenCalledWith(expect.any(HTMLIFrameElement), 'bloom', true);
  });

  it('updates controlled widgets when switching from Fluid to Nebula', async () => {
    const user = userEvent.setup();
    render(<App />);
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '1.5' } });
    await user.click(screen.getByRole('button', { name: /nebula/i }));
    expect(screen.getByLabelText('Speed')).toHaveValue('1');
    expect(screen.getByLabelText('Palette')).toHaveDisplayValue('Midnight');
    expect(screen.queryByLabelText('Bloom')).not.toBeInTheDocument();
  });

  it('boots stored overlays on first load and after switching away and back', async () => {
    window.localStorage.setItem(
      propertiesKey('fluid'),
      JSON.stringify({ speed: 1.7, bloom: false }),
    );
    const { unmount } = render(<App />);
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    expect(bootLivelyProperties.mock.calls[0]?.[1]).toMatchObject({
      speed: 1.7,
      bloom: false,
      colorIntensity: 0.8,
    });
    expect(screen.getByLabelText('Speed')).toHaveValue('1.7');
    expect(screen.getByLabelText('Bloom')).not.toBeChecked();
    unmount();

    bootLivelyProperties.mockClear();
    render(<App />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /nebula/i }));
    bootLivelyProperties.mockClear();
    await user.click(screen.getByRole('button', { name: /^fluid/i }));
    await vi.waitFor(() => {
      expect(bootLivelyProperties).toHaveBeenCalled();
    });
    expect(bootLivelyProperties.mock.calls[0]?.[1]).toMatchObject({
      speed: 1.7,
      bloom: false,
    });
    expect(screen.getByLabelText('Speed')).toHaveValue('1.7');
  });

  it('keeps in-memory control updates when setItem throws', async () => {
    render(<App />);
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
    fireEvent.change(screen.getByLabelText('Speed'), { target: { value: '1.4' } });
    expect(screen.getByLabelText('Speed')).toHaveValue('1.4');
    expect(postLivelyProperty).toHaveBeenCalledWith(expect.any(HTMLIFrameElement), 'speed', 1.4);
    setItem.mockRestore();
  });
});
