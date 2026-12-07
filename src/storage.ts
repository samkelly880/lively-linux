export const SELECTED_WALLPAPER_KEY = 'lively.selectedWallpaper';

export function propertiesKey(id: string): string {
  return `lively.properties.${id}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function readSelected(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_WALLPAPER_KEY);
  } catch {
    return null;
  }
}

export function writeSelected(id: string): void {
  try {
    window.localStorage.setItem(SELECTED_WALLPAPER_KEY, id);
  } catch {
    // Selection still applies in memory; persistence is best-effort.
  }
}

export function readProperties(id: string): Record<string, unknown> | null {
  try {
    const raw = window.localStorage.getItem(propertiesKey(id));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeProperties(id: string, values: Record<string, unknown>): void {
  try {
    window.localStorage.setItem(propertiesKey(id), JSON.stringify(values));
  } catch {
    // Property values still apply in memory; persistence is best-effort.
  }
}
