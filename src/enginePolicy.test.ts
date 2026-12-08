import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { valuesFromSchema } from './runtime/host';
import {
  applyBlockedReason,
  applyFailClosedMessage,
  cloneAckSatisfied,
  confinedFileUnderPack,
  monitorSlotPlan,
  ENGINE_CATALOG_VERSION,
  EXTENSION_UUID,
  GNOME_SNAPSHOT_KEYS,
  isHtmlWallpaperFileName,
  isSafePackId,
  mimeForFileName,
  monitorLocalPointer,
  parseWallpaperUrlPath,
  resolveHtmlPackFromDisk,
  serializeEngineCatalogJson,
  shouldSyncLiveWallpaperSlots,
  shouldTakeSnapshot,
  wallpaperSearchRoots,
  engineInstallLayout,
  resolveEntrypointLibConstants,
} from './enginePolicy';

const fixtures: string[] = [];

function makeRoot(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), 'lively-engine-'));
  fixtures.push(root);
  return root;
}

function writePack(
  root: string,
  id: string,
  info: Record<string, unknown>,
  files: Record<string, string> = { 'index.html': '<!doctype html>' },
): string {
  const dir = path.join(root, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'LivelyInfo.json'), JSON.stringify(info), 'utf8');
  for (const [name, body] of Object.entries(files)) {
    const filePath = path.join(dir, name);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, body, 'utf8');
  }
  return dir;
}

afterEach(() => {
  for (const dir of fixtures.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('isHtmlWallpaperFileName', () => {
  it('accepts html and htm regardless of case', () => {
    expect(isHtmlWallpaperFileName('index.html')).toBe(true);
    expect(isHtmlWallpaperFileName('index.HTM')).toBe(true);
    expect(isHtmlWallpaperFileName('sub/page.HTML')).toBe(true);
  });

  it('rejects non-html names and empty strings', () => {
    expect(isHtmlWallpaperFileName('clip.mp4')).toBe(false);
    expect(isHtmlWallpaperFileName('app.exe')).toBe(false);
    expect(isHtmlWallpaperFileName('main.js')).toBe(false);
    expect(isHtmlWallpaperFileName('')).toBe(false);
  });
});

describe('isSafePackId', () => {
  it('accepts bundled ids and rejects path pieces', () => {
    expect(isSafePackId('fluid')).toBe(true);
    expect(isSafePackId('shader-demo')).toBe(true);
    expect(isSafePackId('spaced pack')).toBe(true);
    expect(isSafePackId('../secret')).toBe(false);
    expect(isSafePackId('a/b')).toBe(false);
    expect(isSafePackId('')).toBe(false);
    expect(isSafePackId('..\0x')).toBe(false);
  });
});

describe('snapshot policy', () => {
  it('takes a snapshot only when none is present and lists the three GNOME keys', () => {
    expect(shouldTakeSnapshot(false)).toBe(true);
    expect(shouldTakeSnapshot(true)).toBe(false);
    expect([...GNOME_SNAPSHOT_KEYS]).toEqual([
      'picture-uri',
      'picture-uri-dark',
      'picture-options',
    ]);
  });
});

describe('monitorSlotPlan', () => {
  it('creates a WebView slot when a monitor is added after Apply', () => {
    expect(monitorSlotPlan(1, 2)).toEqual({ destroy: 0, create: 1 });
    expect(monitorSlotPlan(2, 1)).toEqual({ destroy: 1, create: 0 });
    expect(monitorSlotPlan(2, 2)).toEqual({ destroy: 0, create: 0 });
    expect(shouldSyncLiveWallpaperSlots(null)).toBe(false);
    expect(shouldSyncLiveWallpaperSlots({ id: 'fluid' })).toBe(true);
  });
});

describe('cloneAckSatisfied', () => {
  it('requires a matching positive generation covering every monitor', () => {
    expect(
      cloneAckSatisfied({ generation: 1, ackGeneration: 1, cloneCount: 2, monitorCount: 2 }),
    ).toBe(true);
    expect(
      cloneAckSatisfied({ generation: 2, ackGeneration: 1, cloneCount: 2, monitorCount: 2 }),
    ).toBe(false);
    expect(
      cloneAckSatisfied({ generation: 1, ackGeneration: 1, cloneCount: 0, monitorCount: 1 }),
    ).toBe(false);
    expect(
      cloneAckSatisfied({ generation: 0, ackGeneration: 0, cloneCount: 1, monitorCount: 1 }),
    ).toBe(false);
  });
});

describe('applyBlockedReason', () => {
  it('fails closed when Ping is missing or user extensions are disabled', () => {
    expect(applyBlockedReason({ pingOk: true, userExtensionsDisabled: false })).toBeNull();
    const ping = applyBlockedReason({ pingOk: false, userExtensionsDisabled: false });
    expect(ping).toContain('not loaded');
    expect(ping).toContain(`gnome-extensions enable ${EXTENSION_UUID}`);
    expect(ping).toContain('npm run engine:install');
    const disabled = applyBlockedReason({ pingOk: true, userExtensionsDisabled: true });
    expect(disabled).toContain('disabled');
    expect(applyFailClosedMessage('x')).toContain('log out');
  });
});

describe('wallpaperSearchRoots', () => {
  it('searches XDG data, /usr/share, then checkout public/wallpapers', () => {
    expect(
      wallpaperSearchRoots(
        { HOME: '/home/sam', XDG_DATA_HOME: '/home/sam/.local/share', LIVELY_LINUX_ROOT: '/src/lively' },
      ),
    ).toEqual([
      '/home/sam/.local/share/lively-linux/wallpapers',
      '/usr/share/lively-linux/wallpapers',
      '/src/lively/public/wallpapers',
    ]);
    expect(wallpaperSearchRoots({ HOME: '/home/sam' }, '/checkout')).toEqual([
      '/home/sam/.local/share/lively-linux/wallpapers',
      '/usr/share/lively-linux/wallpapers',
      '/checkout/public/wallpapers',
    ]);
  });
});

describe('engineInstallLayout', () => {
  it('places entrypoints so GJS ../lib resolves into engineData/lib', () => {
    const layout = engineInstallLayout('/xdg/lively-linux');
    expect(resolveEntrypointLibConstants(layout.rendererJs)).toBe(layout.libConstants);
    expect(resolveEntrypointLibConstants(layout.cli)).toBe(layout.libConstants);
  });
});

describe('resolveHtmlPackFromDisk', () => {
  it('lets a user XDG pack override the same bundled id', () => {
    const xdg = makeRoot();
    const bundled = makeRoot();
    writePack(xdg, 'fluid', { Title: 'User Fluid', FileName: 'index.html' }, {
      'index.html': '<html>user</html>',
    });
    writePack(bundled, 'fluid', { Title: 'Bundled Fluid', FileName: 'index.html' });
    const resolved = resolveHtmlPackFromDisk('fluid', [xdg, bundled]);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.pack.title).toBe('User Fluid');
    expect(resolved.pack.sourceRoot).toBe(xdg);
    expect(isHtmlWallpaperFileName(resolved.pack.fileName)).toBe(true);
  });

  it('accepts video-demo HTML and refuses missing, non-html, and escaping files', () => {
    const root = makeRoot();
    writePack(root, 'video-demo', { Title: 'Video Demo', FileName: 'index.html' });
    writePack(root, 'clip', { Title: 'Clip', FileName: 'clip.mp4' }, { 'clip.mp4': 'fake' });
    const html = resolveHtmlPackFromDisk('video-demo', [root]);
    expect(html.ok).toBe(true);

    const missing = resolveHtmlPackFromDisk('nope', [root]);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatch(/unknown pack id/);

    const mp4 = resolveHtmlPackFromDisk('clip', [root]);
    expect(mp4.ok).toBe(false);
    if (!mp4.ok) expect(mp4.error).toMatch(/not an HTML wallpaper/);

    writePack(root, 'escape', { Title: 'Escape', FileName: '../secret.html' });
    writeFileSync(path.join(root, 'secret.html'), '<html></html>');
    const escaped = resolveHtmlPackFromDisk('escape', [root]);
    expect(escaped.ok).toBe(false);
  });

  it('refuses a FileName symlink that leaves the pack', () => {
    const root = makeRoot();
    writePack(root, 'linky', { Title: 'Linky', FileName: 'out.html' });
    const packDir = path.join(root, 'linky');
    const outside = path.join(root, 'secret.html');
    writeFileSync(outside, '<html>secret</html>');
    writeFileSync(path.join(packDir, 'out.html'), 'placeholder');
    rmSync(path.join(packDir, 'out.html'));
    symlinkSync(outside, path.join(packDir, 'out.html'));
    const resolved = resolveHtmlPackFromDisk('linky', [root]);
    expect(resolved.ok).toBe(false);
  });

  it('reads LivelyProperties.json from the winning tree', () => {
    const root = makeRoot();
    writePack(
      root,
      'web-demo',
      { Title: 'Web Demo', FileName: 'index.html' },
      {
        'index.html': '<html></html>',
        'LivelyProperties.json': JSON.stringify({
          speed: { type: 'slider', value: 1 },
          label: { type: 'label', value: 'Hi' },
        }),
      },
    );
    const resolved = resolveHtmlPackFromDisk('web-demo', [root]);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(valuesFromSchema(resolved.pack.properties)).toEqual({ speed: 1 });
  });
});

describe('parseWallpaperUrlPath and confinedFileUnderPack', () => {
  it('parses /wallpapers/<id>/... and rejects traversal', () => {
    expect(parseWallpaperUrlPath('/wallpapers/fluid/index.html')).toEqual({
      id: 'fluid',
      relative: 'index.html',
    });
    expect(parseWallpaperUrlPath('/wallpapers/fluid/../secret.html')).toBeNull();
    expect(parseWallpaperUrlPath('/wallpapers/fluid/%2e%2e/secret.html')).toBeNull();
    expect(parseWallpaperUrlPath('/apply/fluid')).toBeNull();
    expect(parseWallpaperUrlPath('/wallpapers/fluid')).toBeNull();
  });

  it('jails soup file paths against the pack root', () => {
    const root = makeRoot();
    const packDir = writePack(root, 'fluid', { Title: 'Fluid', FileName: 'index.html' }, {
      'index.html': '<html></html>',
      'main.js': 'void 0',
    });
    expect(confinedFileUnderPack(packDir, 'main.js').ok).toBe(true);
    expect(confinedFileUnderPack(packDir, '../secret').ok).toBe(false);
    expect(confinedFileUnderPack(packDir, 'foo\0bar').ok).toBe(false);

    const outside = path.join(root, 'secret.js');
    writeFileSync(outside, 'leaked');
    linkSync(outside, path.join(packDir, 'hard.js'));
    expect(confinedFileUnderPack(packDir, 'hard.js').ok).toBe(false);
  });
});

describe('mimeForFileName', () => {
  it('maps wallpaper assets used by HTML packs', () => {
    expect(mimeForFileName('index.html')).toContain('text/html');
    expect(mimeForFileName('main.js')).toContain('javascript');
    expect(mimeForFileName('style.css')).toContain('text/css');
    expect(mimeForFileName('LivelyInfo.json')).toBe('application/json');
    expect(mimeForFileName('thumb.png')).toBe('image/png');
    expect(mimeForFileName('sim.wasm')).toBe('application/wasm');
    expect(mimeForFileName('unknown.bin')).toBe('application/octet-stream');
  });
});

describe('monitorLocalPointer', () => {
  it('converts stage coordinates into monitor-local CSS pixels', () => {
    const monitor = { x: 1920, y: 0, width: 1920, height: 1080 };
    expect(monitorLocalPointer(2000, 40, monitor)).toEqual({ x: 80, y: 40 });
    expect(monitorLocalPointer(10, 10, monitor)).toBeNull();
    expect(monitorLocalPointer(2000, 40, monitor, { width: 3840, height: 2160 })).toEqual({
      x: 160,
      y: 80,
    });
  });
});

describe('serializeEngineCatalogJson', () => {
  it('writes version 1 packs with fileName', () => {
    const json = JSON.parse(
      serializeEngineCatalogJson([
        {
          id: 'shader-demo',
          title: 'Nebula',
          fileName: 'index.html',
          badge: 'shader',
          audioEnabled: false,
          properties: {},
        },
      ]),
    );
    expect(json.version).toBe(ENGINE_CATALOG_VERSION);
    expect(json.packs[0].fileName).toBe('index.html');
    expect(json.packs[0].title).toBe('Nebula');
  });
});

describe('bundled engine catalog artifact', () => {
  it('includes fileName for every current pack and treats video-demo as HTML', () => {
    const catalogPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'catalog.generated.json');
    expect(existsSync(catalogPath)).toBe(true);
    const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as {
      version: number;
      packs: Array<{ id: string; title: string; fileName: string }>;
    };
    expect(catalog.version).toBe(1);
    const byId = Object.fromEntries(catalog.packs.map((pack) => [pack.id, pack]));
    expect(Object.keys(byId).sort()).toEqual([
      'fluid',
      'shader-demo',
      'video-demo',
      'visualizer',
      'web-demo',
    ]);
    for (const pack of catalog.packs) {
      expect(isHtmlWallpaperFileName(pack.fileName)).toBe(true);
    }
    expect(byId['shader-demo']).toMatchObject({ title: 'Nebula', fileName: 'index.html' });
    expect(byId['video-demo']?.fileName).toBe('index.html');
  });
});
