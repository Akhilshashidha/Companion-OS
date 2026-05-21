import { screen, Display } from 'electron';
import type { DockArea } from '../shared/types';

/**
 * On macOS, lil-agents computes the dock icon strip by reading com.apple.dock
 * defaults to get tilesize + icon counts, then centers that area on screen.
 *
 * On Windows/Linux there's no equivalent dock, so characters walk the full
 * work area width. On macOS, we mimic the original dock-centering heuristic.
 */
function getDockIconArea(display: Display): { dockX: number; dockWidth: number } {
  const { workArea } = display;

  if (process.platform === 'darwin') {
    // Replicate lil-agents: read com.apple.dock prefs and compute dock strip
    try {
      const { execFileSync } = require('child_process') as typeof import('child_process');
      const raw = execFileSync('defaults', ['read', 'com.apple.dock', 'tilesize'], { encoding: 'utf8' });
      const tileSize = parseFloat(raw.trim()) || 48;
      const slotWidth = tileSize * 1.25;

      const appsRaw = execFileSync('defaults', ['read', 'com.apple.dock', 'persistent-apps'], { encoding: 'utf8' });
      const othersRaw = execFileSync('defaults', ['read', 'com.apple.dock', 'persistent-others'], { encoding: 'utf8' });
      const persistentApps = (appsRaw.match(/\{/g) || []).length;
      const persistentOthers = (othersRaw.match(/\{/g) || []).length;
      const showRecents = (() => {
        try {
          const r = execFileSync('defaults', ['read', 'com.apple.dock', 'show-recents'], { encoding: 'utf8' });
          return r.trim() !== '0';
        } catch { return true; }
      })();
      const recentApps = showRecents ? 3 : 0;
      const totalIcons = Math.max(persistentApps + persistentOthers + recentApps, 3);
      let dividers = 0;
      if (persistentApps > 0 && (persistentOthers > 0 || recentApps > 0)) dividers++;
      if (persistentOthers > 0 && recentApps > 0) dividers++;
      let dockWidth = slotWidth * totalIcons + dividers * 12;
      dockWidth *= 1.15;
      const dockX = workArea.x + (workArea.width - dockWidth) / 2;
      return { dockX, dockWidth: Math.min(dockWidth, workArea.width * 0.9) };
    } catch {
      // Fall through to full-width
    }
  }

  // Windows / Linux: characters walk the full work area
  return { dockX: workArea.x, dockWidth: workArea.width };
}

export function pickDisplay(pinnedIndex: number): Display {
  const displays = screen.getAllDisplays();
  if (pinnedIndex >= 0 && pinnedIndex < displays.length) {
    return displays[pinnedIndex];
  }
  return screen.getPrimaryDisplay();
}

export function computeDockArea(pinnedIndex: number): DockArea {
  const display = pickDisplay(pinnedIndex);
  const { workArea } = display;
  const { dockX, dockWidth } = getDockIconArea(display);
  const dockTopY = workArea.y + workArea.height;
  return {
    dockX,
    dockWidth,
    dockTopY,
    screenId: display.id,
  };
}

export function shouldShowOnDisplay(display: Display): boolean {
  const { bounds, workArea } = display;
  const hasReserved =
    workArea.x > bounds.x ||
    workArea.y > bounds.y ||
    workArea.x + workArea.width < bounds.x + bounds.width ||
    workArea.y + workArea.height < bounds.y + bounds.height;
  return hasReserved || display === screen.getPrimaryDisplay();
}
