import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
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
  listHtmlFiles,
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

  it('refuses a file symlink that leaves the wallpapers root', () => {
    const root = makeDir();
    const secret = path.join(root, 'secret.html');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(path.join(wallpapers, 'pack'), { recursive: true });
    writeFileSync(secret, '<html>secret</html>', 'utf8');
    symlinkSync(secret, path.join(wallpapers, 'pack', 'index.html'));
    expect(resolveWallpaperHtmlFile(wallpapers, '/wallpapers/pack/index.html')).toEqual({
      ok: false,
      status: 400,
    });
  });

  it('refuses a file hard link that leaves the wallpapers root', () => {
    const root = makeDir();
    const secret = path.join(root, 'secret.html');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(path.join(wallpapers, 'pack'), { recursive: true });
    writeFileSync(secret, '<html>secret</html>', 'utf8');
    linkSync(secret, path.join(wallpapers, 'pack', 'index.html'));
    expect(resolveWallpaperHtmlFile(wallpapers, '/wallpapers/pack/index.html')).toEqual({
      ok: false,
      status: 400,
    });
  });

  it('refuses a file symlink onto a shared inode', () => {
    const root = makeDir();
    const secret = path.join(root, 'secret.html');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(path.join(wallpapers, 'pack'), { recursive: true });
    writeFileSync(secret, '<html>secret</html>', 'utf8');
    const alias = path.join(wallpapers, 'pack', 'shared.html');
    linkSync(secret, alias);
    symlinkSync(alias, path.join(wallpapers, 'pack', 'index.html'));
    expect(resolveWallpaperHtmlFile(wallpapers, '/wallpapers/pack/index.html')).toEqual({
      ok: false,
      status: 400,
    });
  });

  it('refuses a directory symlink that leaves the wallpapers root', () => {
    const root = makeDir();
    const outside = path.join(root, 'outside');
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(outside, 'index.html'), '<html>secret</html>', 'utf8');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(wallpapers, { recursive: true });
    symlinkSync(outside, path.join(wallpapers, 'pack'));
    expect(resolveWallpaperHtmlFile(wallpapers, '/wallpapers/pack/index.html')).toEqual({
      ok: false,
      status: 400,
    });
  });

  it('treats a dangling wallpaper symlink as missing', () => {
    const wallpapers = makeDir();
    symlinkSync(path.join(wallpapers, 'no-such.html'), path.join(wallpapers, 'gone.html'));
    expect(resolveWallpaperHtmlFile(wallpapers, '/wallpapers/gone.html')).toEqual({
      ok: false,
      status: 'missing',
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

  it('responds 400 for a wallpaper HTML hard link that leaves the root', () => {
    const root = makeDir();
    const secret = path.join(root, 'secret.html');
    writeFileSync(secret, '<html>secret</html>', 'utf8');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(path.join(wallpapers, 'pack'), { recursive: true });
    linkSync(secret, path.join(wallpapers, 'pack', 'index.html'));
    const middleware = createWallpaperHtmlMiddleware(wallpapers);
    let status = 0;
    let body = '';
    let nextCalled = false;
    const res = {
      statusCode: 0,
      setHeader() {},
      end(payload?: string) {
        status = this.statusCode;
        body = payload ?? '';
      },
    };
    middleware(
      { method: 'GET', url: '/wallpapers/pack/index.html' } as never,
      res as never,
      () => {
        nextCalled = true;
      },
    );
    expect(status).toBe(400);
    expect(body).toBe('');
    expect(nextCalled).toBe(false);
  });

  it('responds 400 for a wallpaper HTML symlink that leaves the root', () => {
    const root = makeDir();
    const secret = path.join(root, 'secret.html');
    writeFileSync(secret, '<html>secret</html>', 'utf8');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(path.join(wallpapers, 'pack'), { recursive: true });
    symlinkSync(secret, path.join(wallpapers, 'pack', 'index.html'));
    const middleware = createWallpaperHtmlMiddleware(wallpapers);
    let status = 0;
    let body = '';
    let nextCalled = false;
    const res = {
      statusCode: 0,
      setHeader() {},
      end(payload?: string) {
        status = this.statusCode;
        body = payload ?? '';
      },
    };
    middleware(
      { method: 'GET', url: '/wallpapers/pack/index.html' } as never,
      res as never,
      () => {
        nextCalled = true;
      },
    );
    expect(status).toBe(400);
    expect(body).toBe('');
    expect(nextCalled).toBe(false);
  });

  it('responds 400 for a wallpaper HTML symlink onto a shared inode', () => {
    const root = makeDir();
    const secret = path.join(root, 'secret.html');
    writeFileSync(secret, '<html>secret</html>', 'utf8');
    const wallpapers = path.join(root, 'wallpapers');
    mkdirSync(path.join(wallpapers, 'pack'), { recursive: true });
    const alias = path.join(wallpapers, 'pack', 'shared.html');
    linkSync(secret, alias);
    symlinkSync(alias, path.join(wallpapers, 'pack', 'index.html'));
    const middleware = createWallpaperHtmlMiddleware(wallpapers);
    let status = 0;
    let body = '';
    let nextCalled = false;
    const res = {
      statusCode: 0,
      setHeader() {},
      end(payload?: string) {
        status = this.statusCode;
        body = payload ?? '';
      },
    };
    middleware(
      { method: 'GET', url: '/wallpapers/pack/index.html' } as never,
      res as never,
      () => {
        nextCalled = true;
      },
    );
    expect(status).toBe(400);
    expect(body).toBe('');
    expect(nextCalled).toBe(false);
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

  it('does not rewrite a file hard link that leaves outDir', () => {
    const root = makeDir();
    const outDir = path.join(root, 'dist');
    const secret = path.join(root, 'secret.html');
    writeFileSync(secret, '<html><body>secret</body></html>', 'utf8');
    mkdirSync(path.join(outDir, 'wallpapers', 'pack'), { recursive: true });
    linkSync(secret, path.join(outDir, 'wallpapers', 'pack', 'index.html'));
    expect(() => injectRuntimeIntoDist(outDir)).toThrow(/no HTML files/);
    expect(readFileSync(secret, 'utf8')).toBe('<html><body>secret</body></html>');
  });

  it('does not rewrite a file symlink that leaves outDir', () => {
    const root = makeDir();
    const outDir = path.join(root, 'dist');
    const secret = path.join(root, 'secret.html');
    writeFileSync(secret, '<html><body>secret</body></html>', 'utf8');
    mkdirSync(path.join(outDir, 'wallpapers', 'pack'), { recursive: true });
    symlinkSync(secret, path.join(outDir, 'wallpapers', 'pack', 'index.html'));
    expect(() => injectRuntimeIntoDist(outDir)).toThrow(/no HTML files/);
    expect(readFileSync(secret, 'utf8')).toBe('<html><body>secret</body></html>');
  });

  it('does not recurse through an in-root directory symlink back to wallpapers', () => {
    const outDir = makeDir();
    const wallpapers = path.join(outDir, 'wallpapers');
    const packDir = path.join(wallpapers, 'pack');
    mkdirSync(packDir, { recursive: true });
    const htmlPath = path.join(packDir, 'index.html');
    writeFileSync(htmlPath, '<html><body>pack</body></html>', 'utf8');
    symlinkSync(wallpapers, path.join(packDir, 'loop'));
    const listed = listHtmlFiles(wallpapers);
    expect(listed).toEqual([htmlPath]);
    const result = injectRuntimeIntoDist(outDir);
    expect(result.rewritten).toBe(1);
    expect(readFileSync(htmlPath, 'utf8')).toContain('src="/lively-runtime.js"');
  });

  it('rewrites each HTML file once when a directory symlink aliases a pack', () => {
    const outDir = makeDir();
    const wallpapers = path.join(outDir, 'wallpapers');
    const packDir = path.join(wallpapers, 'pack');
    mkdirSync(packDir, { recursive: true });
    const htmlPath = path.join(packDir, 'index.html');
    writeFileSync(htmlPath, '<html><body>pack</body></html>', 'utf8');
    symlinkSync(packDir, path.join(wallpapers, 'alias'));
    expect(listHtmlFiles(wallpapers)).toEqual([htmlPath]);
    const result = injectRuntimeIntoDist(outDir);
    expect(result.rewritten).toBe(1);
    expect(readFileSync(htmlPath, 'utf8')).toContain('src="/lively-runtime.js"');
    expect(readFileSync(htmlPath, 'utf8').split('lively-runtime.js').length - 1).toBe(1);
  });

  it('does not rewrite HTML reached through a directory symlink out of outDir', () => {
    const root = makeDir();
    const outDir = path.join(root, 'dist');
    const outside = path.join(root, 'outside');
    mkdirSync(outside, { recursive: true });
    const secret = path.join(outside, 'index.html');
    writeFileSync(secret, '<html><body>secret</body></html>', 'utf8');
    mkdirSync(path.join(outDir, 'wallpapers'), { recursive: true });
    symlinkSync(outside, path.join(outDir, 'wallpapers', 'pack'));
    expect(() => injectRuntimeIntoDist(outDir)).toThrow(/no HTML files/);
    expect(readFileSync(secret, 'utf8')).toBe('<html><body>secret</body></html>');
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
