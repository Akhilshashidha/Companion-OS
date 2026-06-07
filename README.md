# companion-os

Cross-platform port of [lil-agents](https://github.com/ryanstephen/lil-agents) for **Windows** and **Linux** (and macOS), built with Electron.

**Sunny** and **Sinnu** walk above your taskbar. Click one to open a themed AI terminal popover. Same characters, walk animations, thinking bubbles, sounds, themes, and CLI providers as the original.

## Features (parity with lil-agents)

- Transparent **HTML5 `<video>`** walk loops (`walk-bruce-01.webm`, `walk-jazz-01.webm`)
- Sunny & Sinnu with per-character walk timing, colors, and collision avoidance
- AI terminals: **Claude**, **Codex**, **Copilot**, **Gemini**, **OpenCode**, **OpenClaw**
- Themes: **Peach**, **Midnight**, **Cloud**, **Moss**
- Character sizes: Large / Medium / Small
- Thinking & completion speech bubbles
- Completion sound effects (9 pings)
- First-run onboarding (`hi!` bubble + welcome popover)
- System tray: toggle characters, provider, size, style, display, sounds, quit
- Slash commands: `/clear`, `/copy`, `/help`

## Requirements

- Node.js 20+
- At least one supported CLI on your `PATH` (same as lil-agents)
- **Transparent video:** uses HEVC-with-alpha `.mov` files from lil-agents. Playback works best on **macOS**; on Windows you may need [HEVC Video Extensions](https://www.microsoft.com/store/productId/9NMZLZ57R3T7). For Linux, install `hevc` codecs or convert assets to WebM VP9+alpha (see below).

## Setup

```bash
cd companion-os
npm install
npm start
```

Videos and sounds are bundled under `assets/` (copied from the official lil-agents release).

## Build installers

```bash
npm run dist
```

Outputs under `release/`.

## Video on Windows / Linux

lil-agents ships **HEVC (H.265) with alpha** QuickTime movies. Electron uses Chromium’s `<video>` element:

| Platform | Typical support |
|----------|-----------------|
| macOS    | Native HEVC alpha |
| Windows  | HEVC extension or hardware decode |
| Linux    | Often needs `ffmpeg` + WebM fallback |

To add WebM fallbacks (optional):

```bash
ffmpeg -i assets/videos/walk-bruce-01.mov -c:v libvpx-vp9 -pix_fmt yuva420p assets/videos/walk-bruce-01.webm
```

Then extend `character/index.html` to prefer `.webm` when `.mov` fails.

## OpenClaw

Set `OPENCLAW_GATEWAY_URL` and `OPENCLAW_GATEWAY_TOKEN`, or use **Tray → Provider → Advanced Settings**.

## Attribution

Inspired by [lil-agents](https://github.com/ryanstephen/lil-agents) and extended into Companion OS with desktop agents, onboarding, providers, actions, analytics, updater system, and Windows-first UX. Animation assets (walk videos, sounds) are sourced from lil-agents and remain © ryanstephen / lil-agents contributors.

## License

MIT © 2026 Akhil — see [LICENSE](./LICENSE).
