# Companion OS — Phase 1 Status

## What This Is

Cross-platform Electron port of lil-agents. Two animated desktop characters (Sunny and Sinnu)
walk above the Windows taskbar. Transparent BrowserWindow per character, VP8-alpha WebM video,
system tray control, thinking-bubble overlays, and a popover terminal for AI sessions.

---

## Fixes Completed (this session)

### Architecture (src/main/walker-character.ts — full rewrite)
- **Shared store reference**: `store` is injected by the controller once; no more `new Store()` on every property access
- **Bubble window**: created once, content updated via `executeJavaScript()` — eliminates per-tick `loadURL()` reload
- **Position deduplication**: `win.setPosition()` only called when x or y actually changed (`lastSetX`/`lastSetY`)
- **Flip deduplication**: `char:set-flip` IPC only sent when `goingRight` changes (`lastGoingRight` guard)
- **Off-screen reset**: `setPosition()` validates coords against `display.workArea`; resets to `defaultPosition()` if out of bounds
- **`window` → `win`**: renamed to avoid JS reserved-word shadowing
- **`popoverWindow` → `popoverWin`**: consistent naming, all controller references updated
- **`Number.isFinite` guards**: `repositionBubble()` and `setPosition()` skip the native call on NaN/Infinity

### New module (src/main/scale-manager.ts)
- `visualHeight()` / `visualWidth()` with min 180px / max 280px clamp
- `windowSize()` returns logical pixels (Electron BrowserWindow uses logical px — no explicit DPI division)
- `safePosition()` clamps any x/y to the display work area
- `defaultPosition()` places character at bottom-right (or left) with 40px margin

### Controller (src/main/controller.ts)
- Injects `sunny.store = this.store` and `sinnu.store = this.store` before any property access
- Updated all `char.window` → `char.win` and `char.popoverWindow` → `char.popoverWin` references

### Renderer (src/renderer/character/index.html)
- Simplified video loader: always tries `.webm` first with correct `file:///` prefix for Windows paths
- MOV fallback retained for future macOS HEVC alpha support

### Videos (assets/videos/)
- `walk-bruce-01.webm` and `walk-jazz-01.webm` re-encoded with VP8 alpha (yuva420p, libvpx)
- Alpha extracted via ffmpeg `alphaextract + alphamerge` pipeline from original HEVC MOV sources

---

## Verification

- `pnpm run build` passes cleanly (zero TypeScript errors)
- App starts without crashes; stable past the 2-second onboarding trigger
- No entries in `%APPDATA%\companion-os\crash.log` after 20+ seconds of runtime

---

## Known Issues

1. **Video transparency not visually confirmed** — VP8 alpha encoding was verified by file size increase
   and ffmpeg output, but the rendered window transparency should be verified manually on screen.
   If characters appear with a black background, the video source needs to be re-checked for proper
   yuva420p encoding (run `ffprobe -show_streams` and confirm `pix_fmt=yuva420p`).

2. **MOV source files present but unused on Windows** — `walk-bruce-01.mov` and `walk-jazz-01.mov`
   are in `assets/videos/` but are only relevant for a future macOS HEVC-alpha path. They can be
   removed to reduce package size.

3. **Total Electron RAM ~600–800 MB** — Electron spawns 5–6 processes (main, 2 renderers, GPU,
   utility). This exceeds the <300 MB target. Mitigation options: use `--js-flags=--max-old-space-size=128`
   per renderer, or reduce renderer process count by sharing a single overlay window (architectural change).

4. **CPU % not verified at idle** — The <5% idle CPU target has not been measured. The 60 Hz tick
   loop is active even when characters are paused; a future optimization would throttle to 10 Hz
   during idle-pause states.

5. **macOS untested** — All testing was Windows-only. The dock-geometry macOS path (reading
   `com.apple.dock` defaults) is implemented but not verified.

6. **AI session providers untested** — Phase 1 build focuses on the visual layer. Claude/Codex/
   Gemini session integration exists but has not been run end-to-end in this session.

---

## Next Priorities

### P0 — Must verify before release
- [ ] Confirm VP8 alpha transparency renders correctly (characters float, no black box)
- [ ] Measure idle CPU with both characters walking for 5 minutes
- [ ] Test tray menu: toggle Sunny/Sinnu, change size, change theme

### P1 — Polish
- [ ] Remove `.mov` files from assets (save ~60 MB in packaged build)
- [ ] Add `--js-flags=--max-old-space-size=128` to renderer BrowserWindow `additionalArguments`
      to cap per-renderer heap and reduce total RAM
- [ ] Throttle tick to 10 Hz while all characters are paused/idle (no walking, no open popover)

### P2 — Feature parity gaps vs lil-agents
- [ ] Completion sounds play in character window via `executeJavaScript` — verify audio path on Windows
- [ ] Per-character size setting (tray currently sets all characters to the same size)
- [ ] Multi-monitor: pinned display index wires through correctly but needs testing
- [ ] Linux: `setVisibleOnAllWorkspaces` is skipped; dock area falls back to workArea — verify

---

## Architecture Constraints (do not change)

- One `BrowserWindow` per character — NOT a fullscreen overlay
- `<video>` element only for animation — NO canvas, NO pixel keying
- Strict IPC separation: main owns all windows; renderer only fires events
- `electron-store` for all persistent settings
- `scale-manager.ts` owns all size/position math — nothing else should hardcode pixel values
