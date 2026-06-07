import { exec } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import { shell } from 'electron';

const isWin = process.platform === 'win32';
const isLinux = process.platform === 'linux';

// ── Local app detection (Windows) ─────────────────────────────────────────────

function expandEnv(p: string): string {
  return p
    .replace(/%LOCALAPPDATA%/gi, process.env.LOCALAPPDATA || '')
    .replace(/%APPDATA%/gi, process.env.APPDATA || '')
    .replace(/%PROGRAMFILES\(X86\)%/gi, process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)')
    .replace(/%PROGRAMFILES%/gi, process.env.PROGRAMFILES || 'C:\\Program Files')
    .replace(/%USERPROFILE%/gi, process.env.USERPROFILE || '');
}

const APP_PATHS: Record<string, string[]> = {
  'brave': [
    '%LOCALAPPDATA%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    '%PROGRAMFILES%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    '%PROGRAMFILES(X86)%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  ],
  'chrome': [
    '%PROGRAMFILES%\\Google\\Chrome\\Application\\chrome.exe',
    '%PROGRAMFILES(X86)%\\Google\\Chrome\\Application\\chrome.exe',
    '%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe',
  ],
  'firefox': [
    '%PROGRAMFILES%\\Mozilla Firefox\\firefox.exe',
    '%PROGRAMFILES(X86)%\\Mozilla Firefox\\firefox.exe',
  ],
  'edge': [
    '%PROGRAMFILES(X86)%\\Microsoft\\Edge\\Application\\msedge.exe',
    '%PROGRAMFILES%\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
  'telegram': [
    '%APPDATA%\\Telegram Desktop\\Telegram.exe',
    '%USERPROFILE%\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe',
    '%PROGRAMFILES%\\Telegram Desktop\\Telegram.exe',
  ],
  'slack': [
    '%LOCALAPPDATA%\\slack\\slack.exe',
    '%APPDATA%\\Slack\\slack.exe',
  ],
  'zoom': [
    '%APPDATA%\\Zoom\\bin\\Zoom.exe',
    '%LOCALAPPDATA%\\Zoom\\bin\\Zoom.exe',
    '%PROGRAMFILES%\\Zoom\\bin\\Zoom.exe',
    '%PROGRAMFILES(X86)%\\Zoom\\bin\\Zoom.exe',
  ],
  'notion': ['%LOCALAPPDATA%\\Programs\\Notion\\Notion.exe'],
  'figma': ['%LOCALAPPDATA%\\Figma\\Figma.exe'],
  'spotify': ['%APPDATA%\\Spotify\\Spotify.exe'],
  'obsidian': ['%LOCALAPPDATA%\\Programs\\obsidian\\Obsidian.exe'],
  'vlc': [
    '%PROGRAMFILES%\\VideoLAN\\VLC\\vlc.exe',
    '%PROGRAMFILES(X86)%\\VideoLAN\\VLC\\vlc.exe',
  ],
  'steam': [
    '%PROGRAMFILES(X86)%\\Steam\\steam.exe',
    '%PROGRAMFILES%\\Steam\\steam.exe',
  ],
  'postman': ['%LOCALAPPDATA%\\Postman\\Postman.exe'],
};

function findDiscord(): string | null {
  const dir = expandEnv('%LOCALAPPDATA%\\Discord');
  if (!existsSync(dir)) return null;
  try {
    const { readdirSync } = require('fs') as typeof import('fs');
    const entries = (readdirSync(dir) as string[]).filter((e: string) => e.startsWith('app-')).sort();
    const latest = entries[entries.length - 1];
    if (latest) {
      const exe = path.join(dir, latest, 'Discord.exe');
      if (existsSync(exe)) return exe;
    }
  } catch { /* */ }
  return null;
}

const APP_FINDERS: Partial<Record<string, () => string | null>> = {
  discord: findDiscord,
};

// ── Start Menu dynamic scanner ────────────────────────────────────────────────

let _startMenuIndex: Map<string, string> | null = null;

function scanLnkDir(dir: string, index: Map<string, string>): void {
  const fs = require('fs') as typeof import('fs');
  const { shell: electronShell } = require('electron') as typeof import('electron');
  try {
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      try {
        if (fs.statSync(full).isDirectory()) {
          scanLnkDir(full, index);
        } else if (entry.toLowerCase().endsWith('.lnk')) {
          try {
            const info = electronShell.readShortcutLink(full);
            if (info.target && existsSync(info.target)) {
              index.set(path.basename(entry, '.lnk').toLowerCase(), info.target);
            }
          } catch { /* bad .lnk */ }
        }
      } catch { /* permission */ }
    }
  } catch { /* dir unreadable */ }
}

function getStartMenuIndex(): Map<string, string> {
  if (_startMenuIndex) return _startMenuIndex;
  _startMenuIndex = new Map();
  const dirs = [
    expandEnv('%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs'),
    expandEnv('%PROGRAMDATA%\\Microsoft\\Windows\\Start Menu\\Programs'),
    expandEnv('%USERPROFILE%\\Desktop'),
    expandEnv('%PUBLIC%\\Desktop'),
  ];
  for (const dir of dirs) {
    if (existsSync(dir)) scanLnkDir(dir, _startMenuIndex);
  }
  return _startMenuIndex;
}

function findInStartMenu(query: string): string | null {
  const index = getStartMenuIndex();
  // Exact match
  if (index.has(query)) return index.get(query)!;
  // Partial: key contains query OR query contains key (minimum 3 chars to avoid noise)
  if (query.length >= 3) {
    for (const [key, exe] of index) {
      if (key.includes(query) || query.includes(key)) return exe;
    }
  }
  return null;
}

function findLocalApp(name: string): string | null {
  if (process.platform !== 'win32') return null;
  const lower = name.toLowerCase();
  const finder = APP_FINDERS[lower];
  if (finder) {
    const result = finder();
    if (result) return result;
  }
  const paths = APP_PATHS[lower];
  if (paths) {
    for (const p of paths) {
      const expanded = expandEnv(p);
      if (existsSync(expanded)) return expanded;
    }
  }
  // Dynamic discovery via Start Menu / Desktop shortcuts
  return findInStartMenu(lower);
}

// ── Universal domain map — add new sites here, no new code needed ─────────────
const SITE_MAP: Record<string, string> = {
  'linkedin jobs': 'https://linkedin.com/jobs',
  'linkedin': 'https://linkedin.com',
  'twitter': 'https://x.com',
  'instagram': 'https://instagram.com',
  'reddit': 'https://reddit.com',
  'notion': 'https://notion.so',
  'figma': 'https://figma.com',
  'canva': 'https://canva.com',
  'netflix': 'https://netflix.com',
  'amazon': 'https://amazon.com',
  'perplexity': 'https://perplexity.ai',
  'discord': 'https://discord.com',
  'slack': 'https://slack.com',
  'zoom': 'https://zoom.us',
  'linear': 'https://linear.app',
  'vercel': 'https://vercel.com',
  'supabase': 'https://supabase.com',
  'tailwind': 'https://tailwindcss.com',
  'shadcn': 'https://ui.shadcn.com',
  'stackoverflow': 'https://stackoverflow.com',
  'stack overflow': 'https://stackoverflow.com',
  'producthunt': 'https://producthunt.com',
  'product hunt': 'https://producthunt.com',
  'x.com': 'https://x.com',
};

// Longest-key-first word-boundary match
function siteMapLookup(text: string): { key: string; url: string } | null {
  const lower = text.toLowerCase();
  const keys = Object.keys(SITE_MAP).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    if (new RegExp(`\\b${esc}\\b`, 'i').test(lower)) return { key, url: SITE_MAP[key]! };
  }
  return null;
}

function spawnTerminal(command: string): void {
  const escaped = command.replace(/"/g, '\\"');
  if (isWin) {
    exec(command ? `start cmd /k "${escaped}"` : 'start cmd');
  } else if (isLinux) {
    exec(command
      ? `x-terminal-emulator -e bash -c "${escaped}; exec bash"`
      : 'x-terminal-emulator');
  } else {
    const script = command
      ? `osascript -e 'tell app "Terminal" to do script "${escaped}"'`
      : `osascript -e 'tell app "Terminal" to activate'`;
    exec(script);
  }
}

export interface ActionIntent {
  action: string;
  args: string[];
  description: string;
}

type ActionFn = (...args: string[]) => void;

export const ACTIONS: Record<string, ActionFn> = {
  open_vscode:     () => exec('code .'),
  open_browser:    (url = 'https://google.com') => shell.openExternal(url),
  open_youtube:    () => shell.openExternal('https://youtube.com'),
  search_web:      (q) => shell.openExternal(`https://google.com/search?q=${encodeURIComponent(q ?? '')}`),
  open_terminal:   () => spawnTerminal(''),
  run_dev_server:  () => spawnTerminal('npm run dev'),
  run_npm_install: () => spawnTerminal('npm install'),
  run_command:     (cmd) => spawnTerminal(cmd ?? ''),
  open_folder:     (p = '.') => shell.openPath(p),
  open_github:     () => shell.openExternal('https://github.com'),
  play_lofi:       () => shell.openExternal('https://www.youtube.com/results?search_query=lofi+music'),
  open_chatgpt:    () => shell.openExternal('https://chat.openai.com'),
  open_spotify:    () => shell.openExternal('https://open.spotify.com'),
  open_cursor:     () => exec('cursor .'),
  open_claude:     () => shell.openExternal('https://claude.ai'),
  open_downloads:  () => { const home = process.env.USERPROFILE || process.env.HOME || ''; shell.openPath(`${home}/Downloads`); },
  open_gmail:      () => shell.openExternal('https://mail.google.com'),
  open_local_app:  (exePath: string) => { if (exePath) exec(`"${exePath.replace(/"/g, '\\"')}"`); },
};

export const DESCRIPTIONS: Record<string, (...a: string[]) => string> = {
  open_vscode:     () => 'open VS Code',
  open_browser:    (u) => `open ${u || 'browser'}`,
  open_youtube:    () => 'open YouTube',
  search_web:      (q) => `search Google for "${q}"`,
  open_terminal:   () => 'open a terminal',
  run_dev_server:  () => 'run the dev server (npm run dev)',
  run_npm_install: () => 'run npm install',
  run_command:     (c) => `run command: ${c}`,
  open_folder:     (p) => `open folder ${p || '.'}`,
  open_github:     () => 'open GitHub',
  play_lofi:       () => 'play lofi music on YouTube',
  open_chatgpt:    () => 'open ChatGPT',
  open_spotify:    () => 'open Spotify',
  open_cursor:     () => 'open Cursor',
  open_claude:     () => 'open Claude.ai',
  open_downloads:  () => 'open Downloads folder',
  open_gmail:      () => 'open Gmail',
  open_local_app:  (p) => `open ${path.basename(p, '.exe')}`,
};

// Actions that auto-execute with no approval popup
export const SAFE_ACTIONS = new Set([
  'open_vscode', 'open_browser', 'open_youtube', 'open_github',
  'open_chatgpt', 'open_spotify', 'open_cursor', 'open_claude',
  'open_downloads', 'open_terminal', 'open_folder', 'play_lofi',
  'search_web', 'open_gmail', 'open_local_app',
]);

export function isSafeAction(action: string): boolean {
  return SAFE_ACTIONS.has(action);
}

export function executeAction(intent: ActionIntent): void {
  ACTIONS[intent.action]?.(...intent.args);
}

export function describeAction(intent: ActionIntent): string {
  return DESCRIPTIONS[intent.action]?.(...intent.args) ?? intent.action;
}

// Strip polite/filler prefixes so natural speech routes correctly
function normalize(text: string): string {
  return text
    .toLowerCase()
    .trim()
    // Strip wake-word / name prefixes
    .replace(/^(hey\s+\w+,?\s*|sunny,?\s*|sinnu,?\s*)/i, '')
    // Strip polite filler
    .replace(/^(can you\s+|could you\s+|please\s+|would you\s+|will you\s+|i\s+want\s+you\s+to\s+)/i, '')
    // Strip "I want to / I need to / I need a / let's"
    .replace(/^(i\s+want\s+to\s+|i\s+need\s+to\s+|i\s+need\s+a\s+|let'?s\s+)/i, '')
    // Rephrase navigation phrases to "open"
    .replace(/^(take me to\s+|show me\s+|bring up\s+|pull up\s+|i\s+wanna\s+see\s+)/i, 'open ')
    .replace(/^(launch\s+|start\s+up\s+)/i, 'open ')
    .replace(/^(go to\s+|navigate to\s+|get me to\s+)/i, 'open ')
    .trim();
}

export function detectIntent(text: string): ActionIntent | null {
  const t = normalize(text);

  // ── VS Code ───────────────────────────────────────────────────────────────
  if (/open\s+vs\s*code|open\s+editor|open\s+vscode/i.test(t))
    return { action: 'open_vscode', args: [], description: 'open VS Code' };

  // ── npm install ───────────────────────────────────────────────────────────
  if (/npm\s+install|install\s+(packages?|deps?|dependencies)/i.test(t))
    return { action: 'run_npm_install', args: [], description: 'run npm install' };

  // ── dev server ────────────────────────────────────────────────────────────
  if (/dev\s+server|npm\s+run\s+dev|pnpm\s+dev|yarn\s+dev|start\s+(the\s+)?(dev|server|app)|run\s+(the\s+)?(dev|server)/i.test(t))
    return { action: 'run_dev_server', args: [], description: 'run the dev server' };

  // ── terminal ──────────────────────────────────────────────────────────────
  if (/open\s+(a\s+)?terminal|new\s+terminal|(open|show)\s+console|^terminal$|^cmd$|^command\s+prompt$/i.test(t))
    return { action: 'open_terminal', args: [], description: 'open a terminal' };

  // ── Local installed app (check before URL patterns so "open brave" → app) ─
  if (/^(?:open|launch|start)\s/i.test(t)) {
    const target = t
      .replace(/^(?:open|launch|start)\s+/i, '')
      .replace(/^(?:my|the|a|an)\s+/i, '')
      .trim()
      .toLowerCase();
    const localPath = findLocalApp(target);
    if (localPath)
      return { action: 'open_local_app', args: [localPath], description: `open ${target}` };
  }

  // ── YouTube (require "open" prefix or bare word) ──────────────────────────
  if (/open\s+youtube\b|^youtube$/i.test(t))
    return { action: 'open_youtube', args: [], description: 'open YouTube' };

  // ── GitHub ────────────────────────────────────────────────────────────────
  if (/open\s+github\b|^github$/i.test(t))
    return { action: 'open_github', args: [], description: 'open GitHub' };

  // ── Spotify ───────────────────────────────────────────────────────────────
  if (/open\s+spotify\b|^spotify$/i.test(t))
    return { action: 'open_spotify', args: [], description: 'open Spotify' };

  // ── Claude.ai ─────────────────────────────────────────────────────────────
  if (/\bclaude\.ai\b|open\s+claude(?!\s+code)\b|^claude$/i.test(t))
    return { action: 'open_claude', args: [], description: 'open Claude.ai' };

  // ── ChatGPT ───────────────────────────────────────────────────────────────
  if (/open\s+chat\s*gpt\b|^chat\s*gpt$/i.test(t))
    return { action: 'open_chatgpt', args: [], description: 'open ChatGPT' };

  // ── Gmail ─────────────────────────────────────────────────────────────────
  if (/open\s+gmail\b|^gmail$/i.test(t))
    return { action: 'open_gmail', args: [], description: 'open Gmail' };

  // ── Cursor (tightened) ────────────────────────────────────────────────────
  if (/open\s+cursor\b|^cursor$/i.test(t))
    return { action: 'open_cursor', args: [], description: 'open Cursor' };

  // ── Downloads folder ──────────────────────────────────────────────────────
  if (/open\s+downloads?\b|^downloads?$/i.test(t))
    return { action: 'open_downloads', args: [], description: 'open Downloads folder' };

  // ── Lofi / music ──────────────────────────────────────────────────────────
  if (/\b(lofi|lo-fi|chill\s+music|coding\s+music|study\s+music|background\s+music)\b/i.test(t))
    return { action: 'play_lofi', args: [], description: 'play lofi music' };

  // ── Search — many patterns ────────────────────────────────────────────────
  const searchM = t.match(
    /(?:search(?:\s+(?:for|on|the\s+web|google))?\s+|google\s+|look\s+up\s+|find\s+(?:info(?:rmation)?\s+(?:on|about)\s+)?)(.+)/i
  );
  if (searchM?.[1])
    return { action: 'search_web', args: [searchM[1].trim()], description: `search Google for "${searchM[1].trim()}"` };

  // ── Open URL ──────────────────────────────────────────────────────────────
  const urlMatch = text.match(/https?:\/\/[^\s]+/);
  if (urlMatch && /open|go\s+to|browse|visit/i.test(t))
    return { action: 'open_browser', args: [urlMatch[0]], description: `open ${urlMatch[0]}` };

  // ── Open folder by name ───────────────────────────────────────────────────
  const folderM = t.match(/open\s+(?:my\s+)?(?:the\s+)?(.+?)\s+(?:repo|folder|directory|project)/i);
  if (folderM?.[1]) {
    const name = folderM[1].toLowerCase().replace(/\s+/g, '-');
    const home = process.env.HOME || process.env.USERPROFILE || '';
    const knownFolders: Record<string, string> = {
      'companion': `${home}/companion-os`,
      'companion-os': `${home}/companion-os`,
    };
    const p = knownFolders[name] || `${home}/${name}`;
    return { action: 'open_folder', args: [p], description: `open folder ${p}` };
  }

  // ── Run command ───────────────────────────────────────────────────────────
  const runM = t.match(/^run\s+(.+)/i);
  if (runM?.[1])
    return { action: 'run_command', args: [runM[1].trim()], description: `run command: ${runM[1].trim()}` };

  // ── Site map: only fires with explicit action intent or exact keyword match ─
  {
    const siteHit = siteMapLookup(t);
    if (siteHit) {
      const hasActionPrefix = /^(?:open|launch|start)\s/i.test(t);
      const isBareKeyword = t.trim().toLowerCase() === siteHit.key;
      if (hasActionPrefix || isBareKeyword)
        return { action: 'open_browser', args: [siteHit.url], description: `open ${siteHit.key}` };
    }
  }

  // ── Generic "open/launch/start X" → Google search fallback — never fail ──
  const genericM = t.match(/^(?:open|launch|start)\s+(?:my\s+|the\s+|a\s+)?(.+?)(?:\s+(?:website|site|page|app))?$/i);
  if (genericM?.[1]) {
    const target = genericM[1].trim();
    return { action: 'search_web', args: [target], description: `search Google for "${target}"` };
  }

  return null;
}

// ── Role-based action gating ──────────────────────────────────────────────────

// Sinnu is a research companion — she only handles browser/search actions.
// Sunny is an execution companion — she handles everything.
const SINNU_ALLOWED = new Set([
  'search_web', 'open_browser', 'open_youtube', 'open_github', 'play_lofi',
  'open_chatgpt', 'open_spotify', 'open_claude', 'open_cursor', 'open_downloads',
  'open_gmail', 'open_local_app',
]);

export function isActionAllowed(charName: string, action: string): boolean {
  if (charName === 'Sinnu') return SINNU_ALLOWED.has(action);
  return true;
}

// Parse ACTION:name:arg from Claude response text
export function parseActionFromResponse(text: string): ActionIntent | null {
  const m = text.match(/\bACTION:(\w+):?(.*?)(?:\n|$)/);
  if (!m) return null;
  const action = m[1]!;
  if (!ACTIONS[action]) return null;
  const arg = m[2]?.trim() ?? '';
  const args = arg ? [arg] : [];
  return { action, args, description: DESCRIPTIONS[action]?.(...args) ?? action };
}
