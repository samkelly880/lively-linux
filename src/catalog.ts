import { generatedCatalog } from './catalog.generated.ts';
import type { LivelyInfo, WallpaperBadge, WallpaperPack } from './types.ts';

export const DEFAULT_WALLPAPER_ID = 'fluid';

const BADGES = new Set<WallpaperBadge>(['web', 'shader', 'video']);

/**
 * Lively WallpaperType (C# enum order):
 * 0 app, 1 web, 2 webaudio, 3 url, 4 bizhawk, 5 unity, 6 godot, 7 video, 8 gif, …
 * Gallery badges only: 1/2/3 → web, 7 → video, 8 (gif) → video-like badge.
 * 8 is not a Lively video type.
 */
const NUMERIC_TYPE_BADGE: Record<number, WallpaperBadge> = {
  1: 'web',
  2: 'web',
  3: 'web',
  7: 'video',
  8: 'video',
};

function asBadge(value: unknown): WallpaperBadge | null {
  return typeof value === 'string' && BADGES.has(value as WallpaperBadge)
    ? (value as WallpaperBadge)
    : null;
}

export function badgeFromInfo(info: LivelyInfo): WallpaperBadge {
  const fromBadge = asBadge(info.Badge);
  if (fromBadge) return fromBadge;

  if (typeof info.Type === 'string') {
    const type = info.Type.toLowerCase();
    if (type === 'web' || type === 'webaudio' || type === 'url') return 'web';
    if (type === 'video') return 'video';
  }

  if (typeof info.Type === 'number' && Number.isFinite(info.Type)) {
    return NUMERIC_TYPE_BADGE[info.Type] ?? 'web';
  }

  return 'web';
}

function encodePackAssetUrl(id: string, relative: string): string {
  const segments = [id, ...relative.split(/[/\\]+/)].filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    throw new Error(`path traversal in wallpaper URL: ${relative}`);
  }
  return `/wallpapers/${segments.map(encodeURIComponent).join('/')}`;
}

export function entryUrl(id: string, fileName: string): string {
  return encodePackAssetUrl(id, fileName);
}

export function thumbnailUrl(id: string, thumbnail: string | null): string | null {
  return thumbnail ? encodePackAssetUrl(id, thumbnail) : null;
}

export function parseAudioEnabled(info: LivelyInfo): boolean {
  if (typeof info.Arguments === 'string') {
    const tokens = info.Arguments.trim().split(/\s+/).filter((token) => token.length > 0);
    if (tokens.includes('--audio')) return true;
  }
  if (typeof info.Type === 'string' && info.Type.toLowerCase() === 'webaudio') return true;
  if (typeof info.Type === 'number' && info.Type === 2) return true;
  return false;
}

export function resolveSelection(
  packs: readonly WallpaperPack[],
  storedId: string | null,
): string {
  if (storedId && packs.some((pack) => pack.id === storedId)) {
    return storedId;
  }
  if (packs.some((pack) => pack.id === DEFAULT_WALLPAPER_ID)) {
    return DEFAULT_WALLPAPER_ID;
  }
  return packs[0]?.id ?? '';
}

export const catalog: WallpaperPack[] = generatedCatalog;
