import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import type { LivelyPropertiesSchema, WallpaperBadge } from './types.ts';

export const ENGINE_CATALOG_VERSION = 1;

export const EXTENSION_UUID = 'lively-linux@lively-linux';
export const GTK_APPLICATION_ID = 'org.livelylinux.Renderer';
export const ENGINE_BUS_NAME = 'org.livelylinux.Engine';
export const SHELL_BUS_NAME = 'org.livelylinux.Shell';
export const WINDOW_TITLE_PREFIX = 'lively-linux-renderer:';

export const GNOME_BACKGROUND_SCHEMA = 'org.gnome.desktop.background';
export const GNOME_SNAPSHOT_KEYS = [
  'picture-uri',
  'picture-uri-dark',
  'picture-options',
] as const;

export type GnomeSnapshotKey = (typeof GNOME_SNAPSHOT_KEYS)[number];

export const ENGINE_SKIP_PROPERTY_TYPES = ['label', 'button'] as const;

export const APPLY_CLONE_TIMEOUT_MS = 12_000;
export const ENGINE_NAME_WAIT_MS = 15_000;
export const LOGIN_PING_RETRY_MS = 30_000;
export const PROPERTY_REPOST_MS = 50;
export const READY_BOOT_TIMEOUT_MS = 1000;

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.ico': 'image/x-icon',
};

export interface EngineCatalogPack {
  id: string;
  title: string;
  fileName: string;
  badge: WallpaperBadge;
  audioEnabled: boolean;
  properties: LivelyPropertiesSchema;
}

export interface EngineCatalogFile {
  version: typeof ENGINE_CATALOG_VERSION;
  packs: EngineCatalogPack[];
}

export interface ResolvedEnginePack {
  id: string;
  title: string;
  fileName: string;
  packRoot: string;
  entryPath: string;
  properties: LivelyPropertiesSchema;
  sourceRoot: string;
}

export type ResolvePackResult =
  | { ok: true; pack: ResolvedEnginePack }
  | { ok: false; error: string };

export function serializeEngineCatalogJson(packs: EngineCatalogPack[]): string {
  const body: EngineCatalogFile = { version: ENGINE_CATALOG_VERSION, packs };
  return `${JSON.stringify(body, null, 2)}\n`;
}

export function isHtmlWallpaperFileName(fileName: string): boolean {
  if (typeof fileName !== 'string' || fileName.length === 0) return false;
  const normalized = fileName.replaceAll('\\', '/');
  if (normalized.includes('\0')) return false;
  const base = normalized.split('/').pop() ?? '';
  return /\.html?$/i.test(base);
}

export function isSafePackId(id: string): boolean {
  if (typeof id !== 'string' || id.length === 0) return false;
  if (id.includes('\0')) return false;
  if (id === '.' || id === '..') return false;
  if (id.includes('/') || id.includes('\\')) return false;
  return true;
}

export function shouldTakeSnapshot(snapshotPresent: boolean): boolean {
  return snapshotPresent !== true;
}

export function monitorSlotPlan(
  windowCount: number,
  monitorCount: number,
): { destroy: number; create: number } {
  const windows = Math.max(0, Number(windowCount) || 0);
  const monitors = Math.max(0, Number(monitorCount) || 0);
  return {
    destroy: Math.max(0, windows - monitors),
    create: Math.max(0, monitors - windows),
  };
}

export function shouldSyncLiveWallpaperSlots(pack: unknown): boolean {
  return Boolean(pack);
}

export function cloneAckSatisfied(input: {
  generation: number;
  ackGeneration: number;
  cloneCount: number;
  monitorCount: number;
}): boolean {
  return (
    input.generation > 0 &&
    input.ackGeneration === input.generation &&
    input.monitorCount > 0 &&
    input.cloneCount >= input.monitorCount
  );
}

export function applyBlockedReason(input: {
  pingOk: boolean;
  userExtensionsDisabled: boolean;
}): string | null {
  if (input.userExtensionsDisabled) {
    return applyFailClosedMessage('user extensions are disabled');
  }
  if (!input.pingOk) {
    return applyFailClosedMessage('the GNOME Shell extension is not loaded');
  }
  return null;
}

export function applyFailClosedMessage(reason: string): string {
  return [
    `lively-linux: apply failed (${reason}).`,
    'The renderer is not started until the Shell extension answers Ping().',
    'Install and enable it, then log out of the Wayland session and back in:',
    '',
    '  npm run engine:install',
    '  glib-compile-schemas ~/.local/share/glib-2.0/schemas',
    `  gnome-extensions enable ${EXTENSION_UUID}`,
    '  # log out and log in (Wayland)',
    '  lively-linux apply fluid',
    '',
  ].join('\n');
}

export function wallpaperSearchRoots(
  env: Record<string, string | undefined> = process.env,
  checkoutRoot?: string,
): string[] {
  const roots: string[] = [];
  const home = env.HOME;
  const xdg = env.XDG_DATA_HOME || (home ? path.join(home, '.local', 'share') : '');
  if (xdg) roots.push(path.join(xdg, 'lively-linux', 'wallpapers'));
  roots.push('/usr/share/lively-linux/wallpapers');
  const livelyRoot = env.LIVELY_LINUX_ROOT || checkoutRoot;
  if (livelyRoot) roots.push(path.join(livelyRoot, 'public', 'wallpapers'));
  return roots;
}

/** Layout under `$XDG_DATA_HOME/lively-linux` after `engine:install`. */
export function engineInstallLayout(engineData: string): {
  rendererJs: string;
  cli: string;
  libDir: string;
  libConstants: string;
} {
  return {
    rendererJs: path.join(engineData, 'renderer', 'renderer.js'),
    cli: path.join(engineData, 'renderer', 'lively-linux'),
    libDir: path.join(engineData, 'lib'),
    libConstants: path.join(engineData, 'lib', 'constants.js'),
  };
}

/** GJS `../lib/constants.js` from an ESM entrypoint URL. */
export function resolveEntrypointLibConstants(entrypointPath: string): string {
  return path.resolve(path.dirname(entrypointPath), '../lib/constants.js');
}

export function mimeForFileName(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function parseWallpaperUrlPath(
  urlPath: string,
): { id: string; relative: string } | null {
  if (typeof urlPath !== 'string' || urlPath.includes('\0')) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const parts = decoded.split('/').filter((part) => part.length > 0);
  if (parts[0] !== 'wallpapers' || parts.length < 3) return null;
  if (parts.some((part) => part === '.' || part === '..')) return null;
  const id = parts[1];
  if (!isSafePackId(id)) return null;
  const relative = parts.slice(2).join('/');
  if (!relative) return null;
  return { id, relative };
}

function isOutside(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

function isSharedFile(st: { isFile(): boolean; nlink: number }): boolean {
  return st.isFile() && st.nlink > 1;
}

export function confinedFileUnderPack(
  packRoot: string,
  relative: string,
): { ok: true; diskPath: string } | { ok: false; error: string } {
  if (typeof relative !== 'string' || relative.length === 0 || relative.includes('\0')) {
    return { ok: false, error: 'path is empty or contains NUL' };
  }
  const posixRelative = relative.replaceAll('\\', '/');
  if (posixRelative.split('/').some((segment) => segment === '.' || segment === '..')) {
    return { ok: false, error: 'path escapes the pack folder' };
  }
  const root = path.resolve(packRoot);
  const diskPath = path.resolve(root, posixRelative);
  if (isOutside(root, diskPath)) {
    return { ok: false, error: 'path escapes the pack folder' };
  }
  try {
    const realPack = realpathSync(root);
    const segments = path
      .relative(root, diskPath)
      .split(path.sep)
      .filter((segment) => segment.length > 0);
    let cursor = root;
    for (const segment of segments) {
      cursor = path.join(cursor, segment);
      let st;
      try {
        st = lstatSync(cursor);
      } catch {
        return { ok: false, error: 'file is missing' };
      }
      if (isSharedFile(st)) {
        return { ok: false, error: 'path escapes the pack folder' };
      }
      if (st.isSymbolicLink()) {
        let realTarget: string;
        try {
          realTarget = realpathSync(cursor);
        } catch {
          return { ok: false, error: 'file is missing' };
        }
        if (isOutside(realPack, realTarget)) {
          return { ok: false, error: 'path escapes the pack folder' };
        }
        let realSt;
        try {
          realSt = lstatSync(realTarget);
        } catch {
          return { ok: false, error: 'file is missing' };
        }
        if (isSharedFile(realSt)) {
          return { ok: false, error: 'path escapes the pack folder' };
        }
      }
    }
  } catch {
    return { ok: false, error: 'path escapes the pack folder' };
  }
  return { ok: true, diskPath };
}

function readJsonObject(filePath: string): Record<string, unknown> | null {
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

export function resolveHtmlPackFromDisk(id: string, roots: string[]): ResolvePackResult {
  if (!isSafePackId(id)) {
    return { ok: false, error: `invalid pack id "${id}"` };
  }
  for (const sourceRoot of roots) {
    const packDir = path.join(sourceRoot, id);
    if (!existsSync(packDir)) continue;
    let realPack: string;
    let realRoot: string;
    try {
      realRoot = realpathSync(sourceRoot);
      realPack = realpathSync(packDir);
    } catch {
      continue;
    }
    if (isOutside(realRoot, realPack)) continue;
    const infoPath = path.join(packDir, 'LivelyInfo.json');
    const confinedInfo = confinedFileUnderPack(packDir, 'LivelyInfo.json');
    if (!confinedInfo.ok) continue;
    const info = readJsonObject(infoPath);
    if (!info) {
      return { ok: false, error: `${id}: LivelyInfo.json is missing or invalid` };
    }
    const title = info.Title;
    const fileName = info.FileName;
    if (typeof title !== 'string' || title.length === 0) {
      return { ok: false, error: `${id}: LivelyInfo.json is missing Title` };
    }
    if (typeof fileName !== 'string' || fileName.length === 0) {
      return { ok: false, error: `${id}: LivelyInfo.json is missing FileName` };
    }
    if (!isHtmlWallpaperFileName(fileName)) {
      return { ok: false, error: `${id}: FileName is not an HTML wallpaper` };
    }
    const entry = confinedFileUnderPack(packDir, fileName);
    if (!entry.ok) {
      return { ok: false, error: `${id}: FileName ${entry.error}` };
    }
    if (!existsSync(entry.diskPath) || !statSync(entry.diskPath).isFile()) {
      return { ok: false, error: `${id}: FileName is missing on disk` };
    }
    let properties: LivelyPropertiesSchema = {};
    const propertiesPath = path.join(packDir, 'LivelyProperties.json');
    if (existsSync(propertiesPath)) {
      const confinedProps = confinedFileUnderPack(packDir, 'LivelyProperties.json');
      if (!confinedProps.ok) {
        return { ok: false, error: `${id}: LivelyProperties.json ${confinedProps.error}` };
      }
      const parsed = readJsonObject(propertiesPath);
      if (!parsed) {
        return { ok: false, error: `${id}: LivelyProperties.json is invalid` };
      }
      properties = parsed as LivelyPropertiesSchema;
    }
    return {
      ok: true,
      pack: {
        id,
        title,
        fileName: fileName.replaceAll('\\', '/'),
        packRoot: realPack,
        entryPath: entry.diskPath,
        properties,
        sourceRoot,
      },
    };
  }
  return { ok: false, error: `unknown pack id "${id}"` };
}

export function monitorLocalPointer(
  stageX: number,
  stageY: number,
  monitor: { x: number; y: number; width: number; height: number },
  allocation?: { width: number; height: number },
): { x: number; y: number } | null {
  const localX = stageX - monitor.x;
  const localY = stageY - monitor.y;
  if (localX < 0 || localY < 0 || localX > monitor.width || localY > monitor.height) {
    return null;
  }
  if (
    allocation &&
    allocation.width > 0 &&
    allocation.height > 0 &&
    (allocation.width !== monitor.width || allocation.height !== monitor.height)
  ) {
    return {
      x: localX * (allocation.width / monitor.width),
      y: localY * (allocation.height / monitor.height),
    };
  }
  return { x: localX, y: localY };
}
