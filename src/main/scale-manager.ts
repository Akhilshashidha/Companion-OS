import { screen } from 'electron';

/**
 * AgentScaleManager
 *
 * Normalizes character visual size across DPI settings (100%–200%).
 * lil-agents uses fixed 200/150/100pt sizes on macOS; Electron's BrowserWindow
 * takes logical pixels on Windows too, so the DPI factor is already applied by
 * the OS. However, we need to query scaleFactor so we can decide the correct
 * logical dimensions.
 *
 * Visual height targets (matching lil-agents exactly):
 *   large:  220px visual (clamped 180–280)
 *   medium: 160px visual
 *   small:  110px visual
 *
 * "Visual px" == logical px on macOS. On Windows at 125% DPI, logical px are
 * already device-independent, so we just use them directly.
 */

export type CharacterSizeId = 'large' | 'medium' | 'small';

const VISUAL_HEIGHT: Record<CharacterSizeId, number> = {
  large: 220,
  medium: 160,
  small: 110,
};

// Video source dimensions
const VIDEO_W = 1080;
const VIDEO_H = 1920;

const MIN_HEIGHT = 180;
const MAX_HEIGHT = 280;

export function visualHeight(size: CharacterSizeId): number {
  const h = VISUAL_HEIGHT[size];
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h));
}

export function visualWidth(size: CharacterSizeId): number {
  return visualHeight(size) * (VIDEO_W / VIDEO_H);
}

/** Returns the logical px dimensions for a BrowserWindow on the current display. */
export function windowSize(size: CharacterSizeId, displayId?: number): { w: number; h: number } {
  const h = visualHeight(size);
  const w = visualWidth(size);
  // Electron BrowserWindow uses logical pixels — no DPI division needed.
  // The OS scales them to physical pixels automatically.
  return { w: Math.round(w), h: Math.round(h) };
}

export function safePosition(
  x: number,
  y: number,
  w: number,
  h: number,
  displayId?: number
): { x: number; y: number } {
  const display = displayId
    ? screen.getAllDisplays().find((d) => d.id === displayId)
    : screen.getPrimaryDisplay();
  const wa = display?.workArea ?? screen.getPrimaryDisplay().workArea;

  // Clamp x so the window stays horizontally within the work area
  const safeX = Math.max(wa.x, Math.min(x, wa.x + wa.width - w));
  // Allow slight overlap with taskbar (bottom 15% of character height)
  const maxY = wa.y + wa.height - Math.round(h * 0.85);
  const safeY = Math.max(wa.y, Math.min(y, maxY));

  return { x: Math.round(safeX), y: Math.round(safeY) };
}

/** Default bottom-right position for a character window. */
export function defaultPosition(
  w: number,
  h: number,
  side: 'left' | 'right' = 'right'
): { x: number; y: number } {
  const display = screen.getPrimaryDisplay();
  const wa = display.workArea;
  const margin = 40;
  const x = side === 'right' ? wa.x + wa.width - w - margin : wa.x + margin;
  const y = wa.y + wa.height - Math.round(h * 0.85);
  return { x: Math.round(x), y: Math.round(y) };
}
