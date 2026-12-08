import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { badgeFromInfo, entryUrl, parseAudioEnabled, resolveSelection } from './catalog';
import { generateCatalog } from './generateCatalog';
import type { WallpaperPack } from './types';

function pack(
  partial: Omit<WallpaperPack, 'properties' | 'audioEnabled'> & Partial<WallpaperPack>,
): WallpaperPack {
  return { properties: {}, audioEnabled: false, ...partial };
}

const fixtures: Array<{ dir: string }> = [];

function makeRoot(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'lively-catalog-'));
  fixtures.push({ dir: root });
  return root;
}

function writePack(
  root: string,
  id: string,
  info: Record<string, unknown>,
  files: Record<string, string> = { 'index.html': '<!doctype html>' },
) {
  const dir = path.join(root, 'public', 'wallpapers', id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'LivelyInfo.json'), JSON.stringify(info), 'utf8');
  for (const [name, body] of Object.entries(files)) {
    const filePath = path.join(dir, name);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, body, 'utf8');
  }
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});

describe('badgeFromInfo', () => {
  it('prefers Badge over Type', () => {
    expect(badgeFromInfo({ Badge: 'shader', Type: 'web' })).toBe('shader');
  });

  it('maps string Type web, webaudio, and url to web', () => {
    expect(badgeFromInfo({ Type: 'web' })).toBe('web');
    expect(badgeFromInfo({ Type: 'webaudio' })).toBe('web');
    expect(badgeFromInfo({ Type: 'url' })).toBe('web');
  });

  it('maps string Type video to video', () => {
    expect(badgeFromInfo({ Type: 'video' })).toBe('video');
  });

  it('maps numeric WallpaperType 1, 2, and 3 to web and 7 to video', () => {
    expect(badgeFromInfo({ Type: 1 })).toBe('web');
    expect(badgeFromInfo({ Type: 2 })).toBe('web');
    expect(badgeFromInfo({ Type: 3 })).toBe('web');
    expect(badgeFromInfo({ Type: 7 })).toBe('video');
  });

  it('maps numeric gif type 8 to the video gallery badge', () => {
    expect(badgeFromInfo({ Type: 8 })).toBe('video');
  });

  it('falls back to web for unknown types', () => {
    expect(badgeFromInfo({ Type: 0 })).toBe('web');
    expect(badgeFromInfo({})).toBe('web');
  });
});

describe('entryUrl', () => {
  it('builds iframe URLs from the pack id and FileName', () => {
    expect(entryUrl('web-demo', 'index.html')).toBe('/wallpapers/web-demo/index.html');
  });

  it('encodes id and FileName path segments', () => {
    expect(entryUrl('web demo', 'foo bar.html')).toBe('/wallpapers/web%20demo/foo%20bar.html');
    expect(entryUrl('nested', 'sub/index.html')).toBe('/wallpapers/nested/sub/index.html');
  });

  it('refuses .. segments so published URLs cannot leave the pack', () => {
    expect(() => entryUrl('web-demo', '../secret.html')).toThrow(/path traversal/);
  });
});

describe('resolveSelection', () => {
  const packs: WallpaperPack[] = [
    pack({ id: 'fluid', title: 'Fluid', badge: 'web', entryUrl: '/f', thumbnailUrl: null }),
    pack({
      id: 'shader-demo',
      title: 'Shader Demo',
      badge: 'shader',
      entryUrl: '/a',
      thumbnailUrl: null,
    }),
    pack({ id: 'web-demo', title: 'Web Demo', badge: 'web', entryUrl: '/b', thumbnailUrl: null }),
  ];

  it('uses a stored id when it is in the catalog', () => {
    expect(resolveSelection(packs, 'shader-demo')).toBe('shader-demo');
  });

  it('defaults to fluid when storage is empty or unknown', () => {
    expect(resolveSelection(packs, null)).toBe('fluid');
    expect(resolveSelection(packs, 'missing')).toBe('fluid');
  });

  it('falls back to the first pack when the default id is absent', () => {
    expect(resolveSelection(packs.slice(1, 2), null)).toBe('shader-demo');
  });
});

describe('generateCatalog', () => {
  it('scans three fixture packs, badges, and FileName entry URLs, sorted by id', () => {
    const root = makeRoot();
    writePack(root, 'web-demo', { Title: 'Web Demo', FileName: 'index.html', Type: 'web', Badge: 'web', Thumbnail: 'thumb.svg' }, {
      'index.html': '<html></html>',
      'thumb.svg': '<svg></svg>',
    });
    writePack(root, 'shader-demo', { Title: 'Shader Demo', FileName: 'index.html', Type: 'web', Badge: 'shader' });
    writePack(root, 'video-demo', { Title: 'Video Demo', FileName: 'index.html', Type: 'video', Badge: 'video' });

    const { packs } = generateCatalog(root);
    expect(packs.map((pack) => pack.id)).toEqual(['shader-demo', 'video-demo', 'web-demo']);
    expect(packs).toEqual([
      pack({
        id: 'shader-demo',
        title: 'Shader Demo',
        badge: 'shader',
        entryUrl: '/wallpapers/shader-demo/index.html',
        thumbnailUrl: null,
      }),
      pack({
        id: 'video-demo',
        title: 'Video Demo',
        badge: 'video',
        entryUrl: '/wallpapers/video-demo/index.html',
        thumbnailUrl: null,
      }),
      pack({
        id: 'web-demo',
        title: 'Web Demo',
        badge: 'web',
        entryUrl: '/wallpapers/web-demo/index.html',
        thumbnailUrl: '/wallpapers/web-demo/thumb.svg',
      }),
    ]);
  });

  it('throws with the info path when JSON is invalid', () => {
    const root = makeRoot();
    const dir = path.join(root, 'public', 'wallpapers', 'broken');
    mkdirSync(dir, { recursive: true });
    const infoPath = path.join(dir, 'LivelyInfo.json');
    writeFileSync(infoPath, '{not json', 'utf8');
    expect(() => generateCatalog(root)).toThrow(`${infoPath}: invalid JSON`);
  });

  it('throws with the info path when LivelyInfo.json is not an object', () => {
    for (const body of ['null', '[]', '"string"']) {
      const root = makeRoot();
      const dir = path.join(root, 'public', 'wallpapers', 'bad');
      mkdirSync(dir, { recursive: true });
      const infoPath = path.join(dir, 'LivelyInfo.json');
      writeFileSync(infoPath, body, 'utf8');
      expect(() => generateCatalog(root)).toThrow(`${infoPath}: LivelyInfo.json must be a JSON object`);
    }
  });

  it('throws with the info path when FileName escapes the pack folder', () => {
    const root = makeRoot();
    writePack(root, 'escape', { Title: 'Escape', FileName: '../outside.html' });
    const infoPath = path.join(root, 'public', 'wallpapers', 'escape', 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: FileName "../outside.html" escapes the pack folder`,
    );
  });

  it('throws with the info path when FileName is an absolute path', () => {
    const root = makeRoot();
    writePack(root, 'abs', { Title: 'Abs', FileName: '/tmp/outside.html' });
    const infoPath = path.join(root, 'public', 'wallpapers', 'abs', 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: FileName "/tmp/outside.html" escapes the pack folder`,
    );
  });

  it('percent-encodes spaces in published pack URLs', () => {
    const root = makeRoot();
    writePack(
      root,
      'spaced pack',
      { Title: 'Spaced', FileName: 'my file.html', Thumbnail: 'thumb nail.svg' },
      {
        'my file.html': '<html></html>',
        'thumb nail.svg': '<svg></svg>',
      },
    );
    expect(generateCatalog(root).packs).toEqual([
      pack({
        id: 'spaced pack',
        title: 'Spaced',
        badge: 'web',
        entryUrl: '/wallpapers/spaced%20pack/my%20file.html',
        thumbnailUrl: '/wallpapers/spaced%20pack/thumb%20nail.svg',
      }),
    ]);
  });

  it('throws with the info path when Thumbnail escapes the pack folder', () => {
    const root = makeRoot();
    writePack(root, 'escape-thumb', {
      Title: 'Escape',
      FileName: 'index.html',
      Thumbnail: '../../README.md',
    });
    const infoPath = path.join(root, 'public', 'wallpapers', 'escape-thumb', 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: Thumbnail "../../README.md" escapes the pack folder`,
    );
  });

  it('keeps nested FileName paths that stay inside the pack', () => {
    const root = makeRoot();
    writePack(
      root,
      'nested',
      { Title: 'Nested', FileName: 'sub/index.html', Thumbnail: 'art/thumb.svg' },
      {
        'sub/index.html': '<html></html>',
        'art/thumb.svg': '<svg></svg>',
      },
    );
    const { packs } = generateCatalog(root);
    expect(packs).toEqual([
      pack({
        id: 'nested',
        title: 'Nested',
        badge: 'web',
        entryUrl: '/wallpapers/nested/sub/index.html',
        thumbnailUrl: '/wallpapers/nested/art/thumb.svg',
      }),
    ]);
  });

  it('throws with the info path when Title or FileName is missing', () => {
    const root = makeRoot();
    writePack(root, 'no-title', { FileName: 'index.html' });
    expect(() => generateCatalog(root)).toThrow(/missing required field Title/);

    const root2 = makeRoot();
    writePack(root2, 'no-file', { Title: 'Nope' });
    expect(() => generateCatalog(root2)).toThrow(/missing required field FileName/);
  });

  it('warns when FileName or Thumbnail is missing on disk', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const root = makeRoot();
    const dir = path.join(root, 'public', 'wallpapers', 'ghost');
    mkdirSync(dir, { recursive: true });
    const infoPath = path.join(dir, 'LivelyInfo.json');
    writeFileSync(
      infoPath,
      JSON.stringify({ Title: 'Ghost', FileName: 'missing.html', Thumbnail: 'missing.svg' }),
      'utf8',
    );
    generateCatalog(root);
    expect(warn).toHaveBeenCalledWith(`${infoPath}: FileName "missing.html" is missing on disk`);
    expect(warn).toHaveBeenCalledWith(`${infoPath}: Thumbnail "missing.svg" is missing on disk`);
    warn.mockRestore();
  });

  it('warns when FileName or Thumbnail is a dangling symlink instead of treating it as a pack escape', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const root = makeRoot();
    writePack(root, 'dangling', {
      Title: 'Dangling',
      FileName: 'missing.html',
      Thumbnail: 'missing.svg',
    });
    const packDir = path.join(root, 'public', 'wallpapers', 'dangling');
    symlinkSync(path.join(packDir, 'no-such.html'), path.join(packDir, 'missing.html'));
    symlinkSync(path.join(packDir, 'no-such.svg'), path.join(packDir, 'missing.svg'));
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    const { packs } = generateCatalog(root);
    expect(warn).toHaveBeenCalledWith(`${infoPath}: FileName "missing.html" is missing on disk`);
    expect(warn).toHaveBeenCalledWith(`${infoPath}: Thumbnail "missing.svg" is missing on disk`);
    expect(packs).toEqual([
      pack({
        id: 'dangling',
        title: 'Dangling',
        badge: 'web',
        entryUrl: '/wallpapers/dangling/missing.html',
        thumbnailUrl: null,
      }),
    ]);
    warn.mockRestore();
  });

  it('throws with the info path when FileName is a symlink that leaves the pack folder', () => {
    const root = makeRoot();
    writePack(root, 'linky', { Title: 'Linky', FileName: 'escape.html' });
    const packDir = path.join(root, 'public', 'wallpapers', 'linky');
    const outside = path.join(root, 'secret.html');
    writeFileSync(outside, '<html>secret</html>', 'utf8');
    symlinkSync(outside, path.join(packDir, 'escape.html'));
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: FileName "escape.html" escapes the pack folder`,
    );
  });

  it('throws with the info path when FileName walks a directory symlink out of the pack', () => {
    const root = makeRoot();
    writePack(root, 'linky-dir', { Title: 'Linky', FileName: 'sub/index.html' });
    const packDir = path.join(root, 'public', 'wallpapers', 'linky-dir');
    const outsideDir = path.join(root, 'outside');
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(path.join(outsideDir, 'index.html'), '<html>secret</html>', 'utf8');
    symlinkSync(outsideDir, path.join(packDir, 'sub'));
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: FileName "sub/index.html" escapes the pack folder`,
    );
  });

  it('throws with the info path when the pack directory is a symlink that leaves the wallpapers folder', () => {
    const root = makeRoot();
    const outsideDir = path.join(root, 'outside-pack');
    mkdirSync(outsideDir, { recursive: true });
    writeFileSync(
      path.join(outsideDir, 'LivelyInfo.json'),
      JSON.stringify({ Title: 'Outside', FileName: 'index.html' }),
      'utf8',
    );
    writeFileSync(path.join(outsideDir, 'index.html'), '<html>secret</html>', 'utf8');
    const wallpapers = path.join(root, 'public', 'wallpapers');
    mkdirSync(wallpapers, { recursive: true });
    symlinkSync(outsideDir, path.join(wallpapers, 'linked-pack'));
    const infoPath = path.join(wallpapers, 'linked-pack', 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: pack directory escapes the wallpapers folder`,
    );
  });

  it('throws with the info path when Thumbnail is a symlink that leaves the pack folder', () => {
    const root = makeRoot();
    writePack(root, 'linky-thumb', { Title: 'Linky', FileName: 'index.html', Thumbnail: 'out.svg' });
    const packDir = path.join(root, 'public', 'wallpapers', 'linky-thumb');
    const outside = path.join(root, 'secret.svg');
    writeFileSync(outside, '<svg></svg>', 'utf8');
    symlinkSync(outside, path.join(packDir, 'out.svg'));
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: Thumbnail "out.svg" escapes the pack folder`,
    );
  });

  it('treats backslash FileName as a nested pack path matching the published URL', () => {
    const root = makeRoot();
    writePack(
      root,
      'winpath',
      { Title: 'Win', FileName: 'sub\\index.html', Thumbnail: 'art\\thumb.svg' },
      {
        'sub/index.html': '<html></html>',
        'art/thumb.svg': '<svg></svg>',
      },
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { packs } = generateCatalog(root);
    expect(warn).not.toHaveBeenCalled();
    expect(packs).toEqual([
      pack({
        id: 'winpath',
        title: 'Win',
        badge: 'web',
        entryUrl: '/wallpapers/winpath/sub/index.html',
        thumbnailUrl: '/wallpapers/winpath/art/thumb.svg',
      }),
    ]);
    warn.mockRestore();
  });

  it('writes catalog.generated.ts only when contents change', () => {
    const root = makeRoot();
    writePack(root, 'web-demo', { Title: 'Web Demo', FileName: 'index.html', Badge: 'web' });
    const outputFile = path.join(root, 'src', 'catalog.generated.ts');
    generateCatalog(root, { outputFile });
    const first = readFileSync(outputFile, 'utf8');
    const past = new Date('2020-01-01T00:00:00Z');
    utimesSync(outputFile, past, past);
    generateCatalog(root, { outputFile });
    expect(readFileSync(outputFile, 'utf8')).toBe(first);
    expect(statSync(outputFile).mtimeMs).toBe(past.getTime());
    writePack(root, 'web-demo', { Title: 'Renamed', FileName: 'index.html', Badge: 'web' });
    generateCatalog(root, { outputFile });
    expect(readFileSync(outputFile, 'utf8')).toContain('Renamed');
  });

  it('dual-writes catalog.generated.json with version 1 and confined fileName', () => {
    const root = makeRoot();
    writePack(root, 'shader-demo', {
      Title: 'Nebula',
      FileName: 'index.html',
      Badge: 'shader',
    });
    const jsonOutputFile = path.join(root, 'src', 'catalog.generated.json');
    generateCatalog(root, { jsonOutputFile });
    const first = readFileSync(jsonOutputFile, 'utf8');
    const parsed = JSON.parse(first) as {
      version: number;
      packs: Array<{ id: string; title: string; fileName: string }>;
    };
    expect(parsed).toEqual({
      version: 1,
      packs: [{ id: 'shader-demo', title: 'Nebula', fileName: 'index.html', badge: 'shader', audioEnabled: false, properties: {} }],
    });
    const past = new Date('2020-01-01T00:00:00Z');
    utimesSync(jsonOutputFile, past, past);
    generateCatalog(root, { jsonOutputFile });
    expect(statSync(jsonOutputFile).mtimeMs).toBe(past.getTime());
  });

  it('treats a missing LivelyProperties.json as empty properties', () => {
    const root = makeRoot();
    writePack(root, 'plain', { Title: 'Plain', FileName: 'index.html' });
    const { packs, propertiesFiles } = generateCatalog(root);
    expect(packs[0]?.properties).toEqual({});
    expect(propertiesFiles).toEqual([
      path.join(root, 'public', 'wallpapers', 'plain', 'LivelyProperties.json'),
    ]);
  });

  it('round-trips a valid properties schema and watches that file', () => {
    const root = makeRoot();
    const schema = {
      speed: { type: 'slider', text: 'Speed', value: 1, min: 0.2, max: 2, step: 0.1 },
      accent: { type: 'color', text: 'Accent', value: '#4ea1ff' },
    };
    writePack(
      root,
      'props',
      { Title: 'Props', FileName: 'index.html' },
      {
        'index.html': '<html></html>',
        'LivelyProperties.json': JSON.stringify(schema),
      },
    );
    const { packs, propertiesFiles } = generateCatalog(root);
    expect(packs[0]?.properties).toEqual(schema);
    expect(propertiesFiles).toEqual([
      path.join(root, 'public', 'wallpapers', 'props', 'LivelyProperties.json'),
    ]);
  });

  it('throws with the properties path when JSON is invalid', () => {
    const root = makeRoot();
    writePack(
      root,
      'broken-props',
      { Title: 'Broken', FileName: 'index.html' },
      { 'index.html': '<html></html>', 'LivelyProperties.json': '{not json' },
    );
    const propertiesPath = path.join(
      root,
      'public',
      'wallpapers',
      'broken-props',
      'LivelyProperties.json',
    );
    expect(() => generateCatalog(root)).toThrow(`${propertiesPath}: invalid JSON`);
  });

  it('throws with the properties path when LivelyProperties.json is a hard link that leaves the pack folder', () => {
    const root = makeRoot();
    writePack(root, 'props-hard', { Title: 'Props', FileName: 'index.html' });
    const packDir = path.join(root, 'public', 'wallpapers', 'props-hard');
    const outside = path.join(root, 'secret-props.json');
    writeFileSync(outside, JSON.stringify({ leaked: { type: 'text', value: 'outside' } }), 'utf8');
    const propertiesPath = path.join(packDir, 'LivelyProperties.json');
    linkSync(outside, propertiesPath);
    expect(() => generateCatalog(root)).toThrow(
      `${propertiesPath}: LivelyProperties.json escapes the pack folder`,
    );
  });

  it('throws with the properties path when LivelyProperties.json is a symlink that leaves the pack folder', () => {
    const root = makeRoot();
    writePack(root, 'props-link', { Title: 'Props', FileName: 'index.html' });
    const packDir = path.join(root, 'public', 'wallpapers', 'props-link');
    const outside = path.join(root, 'secret-props.json');
    writeFileSync(outside, JSON.stringify({ leaked: { type: 'text', value: 'outside' } }), 'utf8');
    const propertiesPath = path.join(packDir, 'LivelyProperties.json');
    symlinkSync(outside, propertiesPath);
    expect(() => generateCatalog(root)).toThrow(
      `${propertiesPath}: LivelyProperties.json escapes the pack folder`,
    );
  });

  it('throws with the properties path when LivelyProperties.json is a symlink onto a shared inode', () => {
    const root = makeRoot();
    writePack(root, 'props-shared-link', { Title: 'Props', FileName: 'index.html' });
    const packDir = path.join(root, 'public', 'wallpapers', 'props-shared-link');
    const outside = path.join(root, 'secret-props.json');
    writeFileSync(outside, JSON.stringify({ leaked: { type: 'text', value: 'outside' } }), 'utf8');
    const alias = path.join(packDir, 'shared-props.json');
    linkSync(outside, alias);
    const propertiesPath = path.join(packDir, 'LivelyProperties.json');
    symlinkSync(alias, propertiesPath);
    expect(() => generateCatalog(root)).toThrow(
      `${propertiesPath}: LivelyProperties.json escapes the pack folder`,
    );
  });

  it('throws with the info path when LivelyInfo.json is a hard link that leaves the pack folder', () => {
    const root = makeRoot();
    const packDir = path.join(root, 'public', 'wallpapers', 'info-hard');
    mkdirSync(packDir, { recursive: true });
    writeFileSync(path.join(packDir, 'index.html'), '<html></html>', 'utf8');
    const outside = path.join(root, 'secret-info.json');
    writeFileSync(outside, JSON.stringify({ Title: 'Leaked', FileName: 'index.html' }), 'utf8');
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    linkSync(outside, infoPath);
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: LivelyInfo.json escapes the pack folder`,
    );
  });

  it('throws with the info path when LivelyInfo.json is a symlink that leaves the pack folder', () => {
    const root = makeRoot();
    const packDir = path.join(root, 'public', 'wallpapers', 'info-link');
    mkdirSync(packDir, { recursive: true });
    writeFileSync(path.join(packDir, 'index.html'), '<html></html>', 'utf8');
    const outside = path.join(root, 'secret-info.json');
    writeFileSync(outside, JSON.stringify({ Title: 'Leaked', FileName: 'index.html' }), 'utf8');
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    symlinkSync(outside, infoPath);
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: LivelyInfo.json escapes the pack folder`,
    );
  });

  it('throws with the info path when LivelyInfo.json is a symlink onto a shared inode', () => {
    const root = makeRoot();
    const packDir = path.join(root, 'public', 'wallpapers', 'info-shared-link');
    mkdirSync(packDir, { recursive: true });
    writeFileSync(path.join(packDir, 'index.html'), '<html></html>', 'utf8');
    const outside = path.join(root, 'secret-info.json');
    writeFileSync(outside, JSON.stringify({ Title: 'Leaked', FileName: 'index.html' }), 'utf8');
    const alias = path.join(packDir, 'shared-info.json');
    linkSync(outside, alias);
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    symlinkSync(alias, infoPath);
    expect(() => generateCatalog(root)).toThrow(
      `${infoPath}: LivelyInfo.json escapes the pack folder`,
    );
  });

  it('reads LivelyProperties.json through a symlink that stays inside the pack', () => {
    const root = makeRoot();
    const schema = { speed: { type: 'slider', value: 3 } };
    writePack(
      root,
      'props-alias',
      { Title: 'Alias', FileName: 'index.html' },
      {
        'index.html': '<html></html>',
        'real-props.json': JSON.stringify(schema),
      },
    );
    const packDir = path.join(root, 'public', 'wallpapers', 'props-alias');
    symlinkSync(path.join(packDir, 'real-props.json'), path.join(packDir, 'LivelyProperties.json'));
    const { packs, propertiesFiles } = generateCatalog(root);
    expect(packs[0]?.properties).toEqual(schema);
    expect(propertiesFiles).toEqual([path.join(packDir, 'LivelyProperties.json')]);
  });

  it('throws with the properties path when LivelyProperties.json is not an object', () => {
    for (const body of ['null', '[]', '"string"']) {
      const root = makeRoot();
      writePack(
        root,
        'bad-props',
        { Title: 'Bad', FileName: 'index.html' },
        { 'index.html': '<html></html>', 'LivelyProperties.json': body },
      );
      const propertiesPath = path.join(
        root,
        'public',
        'wallpapers',
        'bad-props',
        'LivelyProperties.json',
      );
      expect(() => generateCatalog(root)).toThrow(
        `${propertiesPath}: LivelyProperties.json must be a JSON object`,
      );
    }
  });

  it('does not parse a properties file beside a nested FileName', () => {
    const root = makeRoot();
    writePack(
      root,
      'nested-props',
      { Title: 'Nested', FileName: 'sub/index.html' },
      {
        'sub/index.html': '<html></html>',
        'sub/LivelyProperties.json': JSON.stringify({ speed: { type: 'slider', value: 9 } }),
        'LivelyProperties.json': JSON.stringify({ speed: { type: 'slider', value: 1 } }),
      },
    );
    expect(generateCatalog(root).packs[0]?.properties).toEqual({
      speed: { type: 'slider', value: 1 },
    });
  });

  it('sets audioEnabled from Arguments --audio and Type webaudio / 2', () => {
    const root = makeRoot();
    writePack(root, 'a', { Title: 'A', FileName: 'index.html', Arguments: '--audio' });
    writePack(root, 'b', { Title: 'B', FileName: 'index.html', Arguments: '--audio-device' });
    writePack(root, 'c', { Title: 'C', FileName: 'index.html', Type: 'webaudio' });
    writePack(root, 'd', { Title: 'D', FileName: 'index.html', Type: 2 });
    const byId = Object.fromEntries(generateCatalog(root).packs.map((item) => [item.id, item]));
    expect(byId.a?.audioEnabled).toBe(true);
    expect(byId.b?.audioEnabled).toBe(false);
    expect(byId.c?.audioEnabled).toBe(true);
    expect(byId.d?.audioEnabled).toBe(true);
  });
});

describe('parseAudioEnabled', () => {
  it('requires the exact --audio token', () => {
    expect(parseAudioEnabled({ Arguments: '--audio' })).toBe(true);
    expect(parseAudioEnabled({ Arguments: '--audio --pause-event true' })).toBe(true);
    expect(parseAudioEnabled({ Arguments: '--audio-device' })).toBe(false);
    expect(parseAudioEnabled({ Arguments: '--pause-event true' })).toBe(false);
  });

  it('treats string webaudio and numeric type 2 as audio packs', () => {
    expect(parseAudioEnabled({ Type: 'webaudio' })).toBe(true);
    expect(parseAudioEnabled({ Type: 'WebAudio' })).toBe(true);
    expect(parseAudioEnabled({ Type: 2 })).toBe(true);
    expect(parseAudioEnabled({ Type: 'webaudio-visualizer' })).toBe(false);
    expect(parseAudioEnabled({ Type: 'web' })).toBe(false);
    expect(parseAudioEnabled({ Type: 1 })).toBe(false);
    expect(parseAudioEnabled({})).toBe(false);
  });
});

describe('shell CSS contract', () => {
  it('keeps a zero-width root column and opens 280px on .shell--properties', () => {
    const cssPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'App.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toContain('--properties-width: 0px;');
    expect(css).toContain('grid-template-columns: var(--gallery-width) minmax(0, 1fr) var(--properties-width, 0px);');
    expect(css).toMatch(/\.shell\.shell--properties[\s\S]*--properties-width:\s*280px/);
    expect(css).toMatch(/\.properties-rail[\s\S]*pointer-events:\s*none/);
    expect(css).toMatch(/\.shell--properties \.properties-rail[\s\S]*pointer-events:\s*auto/);
    expect(css).toMatch(/\.shell--properties \.properties-rail[\s\S]*overflow:\s*auto/);
  });

  it('covers the preview with an absolute audio chooser and keeps the chip out of document flow', () => {
    const cssPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'App.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toMatch(/\.preview\s*\{[^}]*position:\s*relative/);
    expect(css).toMatch(/\.preview\s*\{[^}]*overflow:\s*hidden/);
    expect(css).toMatch(/\.audio-prompt\s*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/\.audio-prompt\s*\{[^}]*inset:\s*0/);
    expect(css).toMatch(/\.audio-prompt\s*\{[^}]*z-index:\s*1/);
    expect(css).not.toMatch(/\.audio-prompt\s*\{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.audio-chip\s*\{[^}]*position:\s*absolute/);
    expect(css).toMatch(/\.preview iframe\.preview-iframe--blocked\s*\{[^}]*pointer-events:\s*none/);
  });

  it('lets the audio error colour beat the card paragraph colour', () => {
    const cssPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'App.css');
    const css = readFileSync(cssPath, 'utf8');
    expect(css).toMatch(/\.audio-prompt-card p\s*\{[^}]*color:\s*var\(--muted\)/);
    expect(css).toMatch(
      /\.audio-prompt-card p\.audio-prompt-error\s*\{[^}]*color:\s*#ffb4a8/,
    );
  });
});

