import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { injectLivelyRuntime } from './injectHtml.ts';

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function isOutside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

export function listHtmlFiles(dir: string): string[] {
  if (!existsSync(dir) || !isDirectory(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (isDirectory(full)) {
      out.push(...listHtmlFiles(full));
    } else if (name.toLowerCase().endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

export function injectRuntimeIntoDist(outDir: string): { rewritten: number } {
  const wallpapersDir = path.join(outDir, 'wallpapers');
  const files = listHtmlFiles(wallpapersDir);
  if (files.length === 0) {
    throw new Error(
      `lively inject runtime: no HTML files under ${wallpapersDir} (empty glob must not skip)`,
    );
  }
  for (const file of files) {
    const html = readFileSync(file, 'utf8');
    const next = injectLivelyRuntime(html);
    if (next !== html) writeFileSync(file, next, 'utf8');
  }
  return { rewritten: files.length };
}

export function wallpaperHtmlPathname(url: string | undefined): string | null {
  if (!url) return null;
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.split('#')[0]?.split('?')[0] ?? '');
  } catch {
    return null;
  }
  if (!pathname.startsWith('/wallpapers/') || !pathname.toLowerCase().endsWith('.html')) {
    return null;
  }
  return pathname;
}

export function resolveWallpaperHtmlFile(
  wallpapersDir: string,
  pathname: string,
): { ok: true; filePath: string } | { ok: false; status: 400 } | { ok: false; status: 'missing' } {
  const relative = pathname.slice('/wallpapers/'.length);
  const segments = relative.split('/').filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return { ok: false, status: 400 };
  }
  const root = path.resolve(wallpapersDir);
  const filePath = path.resolve(root, relative);
  if (isOutside(root, filePath)) {
    return { ok: false, status: 400 };
  }
  if (!existsSync(filePath) || isDirectory(filePath)) {
    return { ok: false, status: 'missing' };
  }
  return { ok: true, filePath };
}

type NextFn = (err?: unknown) => void;

export function createWallpaperHtmlMiddleware(wallpapersDir: string) {
  return (req: IncomingMessage, res: ServerResponse, next: NextFn) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      next();
      return;
    }
    const pathname = wallpaperHtmlPathname(req.url);
    if (!pathname) {
      next();
      return;
    }
    const resolved = resolveWallpaperHtmlFile(wallpapersDir, pathname);
    if (!resolved.ok && resolved.status === 400) {
      res.statusCode = 400;
      res.end();
      return;
    }
    if (!resolved.ok) {
      next();
      return;
    }
    const html = injectLivelyRuntime(readFileSync(resolved.filePath, 'utf8'));
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    if (method === 'HEAD') {
      res.end();
      return;
    }
    res.end(html);
  };
}

export function injectRuntimePlugin(rootDir = process.cwd()): Plugin {
  let command: string = 'serve';
  let outDir = path.join(rootDir, 'dist');
  const wallpapersDir = path.join(rootDir, 'public', 'wallpapers');

  return {
    name: 'lively-inject-runtime',
    configResolved(config) {
      command = config.command;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use(createWallpaperHtmlMiddleware(wallpapersDir));
    },
    closeBundle() {
      if (command !== 'build') return;
      injectRuntimeIntoDist(outDir);
    },
  };
}
