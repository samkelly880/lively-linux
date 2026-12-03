export const SELECTED_WALLPAPER_KEY = 'lively.selectedWallpaper';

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
