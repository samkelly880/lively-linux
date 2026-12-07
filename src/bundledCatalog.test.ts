import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { catalog, resolveSelection } from './catalog';

const packDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'public',
  'wallpapers',
  'visualizer',
);

describe('bundled catalog', () => {
  it('lists generated packs in id order with Spectrum as the only audio wallpaper', () => {
    expect(catalog.map((pack) => pack.id)).toEqual([
      'fluid',
      'shader-demo',
      'video-demo',
      'visualizer',
      'web-demo',
    ]);
    expect(catalog.filter((pack) => pack.audioEnabled).map((pack) => pack.id)).toEqual([
      'visualizer',
    ]);
    const visualizer = catalog.find((pack) => pack.id === 'visualizer');
    expect(visualizer).toMatchObject({
      title: 'Spectrum',
      badge: 'web',
      audioEnabled: true,
      entryUrl: '/wallpapers/visualizer/index.html',
    });
    expect(visualizer?.properties.colour).toMatchObject({
      type: 'color',
      value: '#4ea1ff',
    });
    expect(visualizer?.properties.sensitivity).toMatchObject({
      type: 'slider',
      value: 1,
      min: 0.2,
      max: 3,
      step: 0.1,
    });
    expect(resolveSelection(catalog, null)).toBe('fluid');

    const info = JSON.parse(readFileSync(path.join(packDir, 'LivelyInfo.json'), 'utf8')) as {
      Type?: unknown;
      Arguments?: unknown;
    };
    expect(info.Type).toBe('webaudio');
    expect(info.Arguments).toBeUndefined();
    expect(visualizer?.properties.colour?.type).toBe('color');
  });
});
