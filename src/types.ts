export type WallpaperBadge = 'web' | 'shader' | 'video';

export interface LivelyInfo {
  Title?: unknown;
  FileName?: unknown;
  Desc?: unknown;
  Thumbnail?: unknown;
  Preview?: unknown;
  Author?: unknown;
  License?: unknown;
  Type?: unknown;
  Badge?: unknown;
  Tags?: unknown;
  Arguments?: unknown;
  AppVersion?: unknown;
  IsAbsolutePath?: unknown;
}

export interface WallpaperPack {
  id: string;
  title: string;
  badge: WallpaperBadge;
  entryUrl: string;
  thumbnailUrl: string | null;
}
