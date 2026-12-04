import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { injectLivelyRuntime } from './injectHtml';
import {
  createWallpaperHtmlMiddleware,
  injectRuntimeIntoDist,
  resolveWallpaperHtmlFile,
} from './injectRuntimePlugin';

const fixtures: string[] = [];

function makeDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lively-inject-'));
  fixtures.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of fixtures.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveWallpaperHtmlFile', () => {
  it('refuses .. escape from /wallpapers/', () => {
    const root = makeDir();
    expect(resolveWallpaperHtmlFile(root, '/wallpapers/../secret.html')).toEqual({
      ok: false,
      status: 400,
    });
    expect(resolveWallpaperHtmlFile(root, '/wallpapers/foo/../../secret.html')).toEqual({
      ok: false,
      status: 400,
    });
  });
});

describe('createWallpaperHtmlMiddleware', () => {
  it('responds 400 for escaped wallpaper HTML and does not call next', () => {
    const root = makeDir();
    const middleware = createWallpaperHtmlMiddleware(root);
    let status = 0;
    let nextCalled = false;
    const res = {
      statusCode: 0,
      setHeader() {},
      end() {
        status = this.statusCode;
      },
    };
    middleware(
      { method: 'GET', url: '/wallpapers/../secret.html' } as never,
      res as never,
      () => {
        nextCalled = true;
      },
    );
    expect(status).toBe(400);
    expect(nextCalled).toBe(false);
  });

  it('injects runtime into a nested wallpaper HTML GET', () => {
    const root = makeDir();
    const file = path.join(root, 'nested', 'index.html');
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, '<html><body>hi</body></html>', 'utf8');
    const middleware = createWallpaperHtmlMiddleware(root);
    let body = '';
    let type = '';
    const res = {
      statusCode: 0,
      setHeader(name: string, value: string) {
        if (name === 'Content-Type') type = value;
      },
      end(payload?: string) {
        body = payload ?? '';
      },
    };
    middleware(
      { method: 'GET', url: '/wallpapers/nested/index.html?cache=1' } as never,
      res as never,
      () => {
        throw new Error('next should not run');
      },
    );
    expect(type).toBe('text/html; charset=utf-8');
    expect(body).toContain('src="/lively-runtime.js"');
    expect(readFileSync(file, 'utf8')).not.toContain('lively-runtime.js');
  });
});

describe('injectRuntimeIntoDist', () => {
  it('rewrites nested HTML under a temp outDir', () => {
    const outDir = makeDir();
    const htmlPath = path.join(outDir, 'wallpapers', 'a', 'sub', 'index.html');
    mkdirSync(path.dirname(htmlPath), { recursive: true });
    writeFileSync(htmlPath, '<html><body>pack</body></html>', 'utf8');
    const result = injectRuntimeIntoDist(outDir);
    expect(result.rewritten).toBe(1);
    expect(readFileSync(htmlPath, 'utf8')).toContain('src="/lively-runtime.js"');
  });

  it('fails when the wallpapers HTML glob is empty', () => {
    const outDir = makeDir();
    mkdirSync(path.join(outDir, 'wallpapers'), { recursive: true });
    expect(() => injectRuntimeIntoDist(outDir)).toThrow(/no HTML files/);
  });
});

describe('public wallpaper HTML on disk', () => {
  it('never bakes lively-runtime.js into pack source, and inject adds it', () => {
    const wallpapers = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'public',
      'wallpapers',
    );
    const htmlFiles: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (full.endsWith('.html')) htmlFiles.push(full);
        else {
          try {
            walk(full);
          } catch {
            // skip non-directories
          }
        }
      }
    };
    walk(wallpapers);
    expect(htmlFiles.length).toBeGreaterThan(0);
    for (const file of htmlFiles) {
      const html = readFileSync(file, 'utf8');
      expect(html, file).not.toContain('lively-runtime.js');
      expect(injectLivelyRuntime(html)).toContain('src="/lively-runtime.js"');
    }
  });
});
