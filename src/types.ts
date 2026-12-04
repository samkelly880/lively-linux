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

export type LivelyPropertyEntry = Record<string, unknown>;

export type LivelyPropertiesSchema = Record<string, LivelyPropertyEntry>;

export interface WallpaperPack {
  id: string;
  title: string;
  badge: WallpaperBadge;
  entryUrl: string;
  thumbnailUrl: string | null;
  properties: LivelyPropertiesSchema;
  audioEnabled: boolean;
}
