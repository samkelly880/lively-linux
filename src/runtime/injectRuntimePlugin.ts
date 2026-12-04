import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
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

function isSharedFile(st: { isFile(): boolean; nlink: number }): boolean {
  return st.isFile() && st.nlink > 1;
}

function writeFileReplace(file: string, contents: string): void {
  const tmp = path.join(
    path.dirname(file),
    `.lively-inject-${process.pid}-${Math.random().toString(16).slice(2)}.tmp`,
  );
  try {
    writeFileSync(tmp, contents, 'utf8');
    renameSync(tmp, file);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {
      // the tmp file may never have been created
    }
    throw error;
  }
}

function realpathInside(root: string, diskPath: string): 'inside' | 'outside' | 'missing' {
  const resolvedRoot = path.resolve(root);
  let realRoot: string;
  try {
    realRoot = realpathSync(resolvedRoot);
  } catch {
    return 'missing';
  }
  const resolved = path.resolve(diskPath);
  if (isOutside(resolvedRoot, resolved)) return 'outside';
  const segments = path
    .relative(resolvedRoot, resolved)
    .split(path.sep)
    .filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '.' || segment === '..')) return 'outside';
  let cursor = resolvedRoot;
  for (const segment of segments) {
    cursor = path.join(cursor, segment);
    let st;
    try {
      st = lstatSync(cursor);
    } catch {
      return 'missing';
    }
    if (isSharedFile(st)) return 'outside';
    if (!st.isSymbolicLink()) continue;
    let realTarget: string;
    try {
      realTarget = realpathSync(cursor);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') return 'missing';
      return 'outside';
    }
    if (isOutside(realRoot, realTarget)) return 'outside';
    let realSt;
    try {
      realSt = lstatSync(realTarget);
    } catch {
      return 'missing';
    }
    if (isSharedFile(realSt)) return 'outside';
  }
  return 'inside';
}

export function listHtmlFiles(dir: string, root = dir, visited = new Set<string>()): string[] {
  let realRoot: string;
  try {
    realRoot = realpathSync(path.resolve(root));
  } catch {
    return [];
  }
  if (realpathInside(realRoot, dir) !== 'inside') return [];
  let st;
  try {
    st = lstatSync(dir);
  } catch {
    return [];
  }
  if (st.isSymbolicLink() || !st.isDirectory()) return [];
  let realDir: string;
  try {
    realDir = realpathSync(dir);
  } catch {
    return [];
  }
  if (visited.has(realDir)) return [];
  visited.add(realDir);
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (realpathInside(realRoot, full) !== 'inside') continue;
    let child;
    try {
      child = lstatSync(full);
    } catch {
      continue;
    }
    if (child.isSymbolicLink() || isSharedFile(child)) continue;
    if (child.isDirectory()) {
      out.push(...listHtmlFiles(full, realRoot, visited));
    } else if (name.toLowerCase().endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

export function injectRuntimeIntoDist(outDir: string): { rewritten: number } {
  const resolvedOut = path.resolve(outDir);
  const wallpapersDir = path.join(resolvedOut, 'wallpapers');
  let realWallpapers: string;
  try {
    realWallpapers = realpathSync(wallpapersDir);
  } catch {
    throw new Error(
      `lively inject runtime: no HTML files under ${wallpapersDir} (empty glob must not skip)`,
    );
  }
  if (isOutside(resolvedOut, realWallpapers)) {
    throw new Error(
      `lively inject runtime: no HTML files under ${wallpapersDir} (empty glob must not skip)`,
    );
  }
  const seen = new Set<string>();
  const files: string[] = [];
  for (const file of listHtmlFiles(realWallpapers, realWallpapers)) {
    if (realpathInside(realWallpapers, file) !== 'inside') continue;
    let realFile: string;
    try {
      realFile = realpathSync(file);
    } catch {
      continue;
    }
    if (seen.has(realFile)) continue;
    seen.add(realFile);
    files.push(file);
  }
  if (files.length === 0) {
    throw new Error(
      `lively inject runtime: no HTML files under ${wallpapersDir} (empty glob must not skip)`,
    );
  }
  for (const file of files) {
    const html = readFileSync(file, 'utf8');
    const next = injectLivelyRuntime(html);
    if (next !== html) writeFileReplace(file, next);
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
  const confined = realpathInside(root, filePath);
  if (confined === 'outside') {
    return { ok: false, status: 400 };
  }
  if (confined === 'missing' || !existsSync(filePath) || isDirectory(filePath)) {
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
