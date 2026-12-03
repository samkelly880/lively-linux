export const SELECTED_WALLPAPER_KEY = 'lively.selectedWallpaper';

export function readSelected(): string | null {
  try {
    return window.localStorage.getItem(SELECTED_WALLPAPER_KEY);
  } catch {
    return null;
  }
}

export function writeSelected(id: string): void {
  window.localStorage.setItem(SELECTED_WALLPAPER_KEY, id);
}
