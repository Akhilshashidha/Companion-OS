/* Popover terminal UI — mirrors lil-agents TerminalView */

interface Theme {
  name: string;
  popoverBg: string;
  popoverBorder: string;
  popoverBorderWidth: number;
  popoverCornerRadius: number;
  titleBarBg: string;
  titleText: string;
  titleFontFamily: string;
  titleFontSize: number;
  titleFontWeight: number;
  titleFormat: string;
  separatorColor: string;
  fontFamily: string;
  fontSize: number;
  accentColor: string;
  errorColor: string;
  successColor: string;
  textPrimary: string;
  textDim: string;
  inputBg: string;
  inputCornerRadius: number;
}

interface InitState {
  name: string;
  provider: string;
  theme: Theme;
  characterColor?: string;
  onboarding?: boolean;
  welcome?: string;
}

export {};

declare global {
  interface Window {
    companion: {
      onInit: (cb: (s: InitState) => void) => void;
      onStream: (cb: (t: string) => void) => void;
      onStreamEnd: (cb: () => void) => void;
      onError: (cb: (t: string) => void) => void;
      onToolUse: (cb: (n: string, s: string) => void) => void;
      onToolResult: (cb: (s: string, e: boolean) => void) => void;
      onReplay: (cb: (m: { role: string; text: string }[]) => void) => void;
      onSessionReset: (cb: () => void) => void;
      sendMessage: (t: string) => void;
      slash: (c: string) => void;
      switchProvider: (id: string) => void;
      refresh: () => void;
      close: () => void;
      showProviderMenu: () => void;
      copyToClipboard: (text: string) => void;
      ready: () => void;
    };
  }
}

const terminal = document.getElementById('terminal')!;
const input = document.getElementById('input') as HTMLInputElement;
const providerBtn = document.getElementById('provider-btn')!;
const shell = document.getElementById('shell')!;

let charName = '';
let lastAssistant = '';
let streaming = '';
let isStreaming = false;
let provider = 'claude';
let currentTheme: Theme | null = null;
let isOnboarding = false;

function applyTheme(t: Theme): void {
  currentTheme = t;
  const r = document.documentElement.style;
  r.setProperty('--bg', t.popoverBg);
  r.setProperty('--border', t.popoverBorder);
  r.setProperty('--border-width', `${t.popoverBorderWidth}px`);
  r.setProperty('--radius', `${t.popoverCornerRadius}px`);
  r.setProperty('--title-bg', t.titleBarBg);
  r.setProperty('--title-text', t.titleText);
  r.setProperty('--title-weight', String(t.titleFontWeight));
  r.setProperty('--separator', t.separatorColor);
  r.setProperty('--font-size', `${t.fontSize}px`);
  r.setProperty('--text', t.textPrimary);
  r.setProperty('--text-dim', t.textDim);
  r.setProperty('--accent', t.accentColor);
  r.setProperty('--error', t.errorColor);
  r.setProperty('--success', t.successColor);
  r.setProperty('--input-bg', t.inputBg);
  r.setProperty('--input-radius', `${t.inputCornerRadius}px`);
  document.body.style.fontFamily = t.fontFamily;
  providerBtn.style.fontFamily = t.titleFontFamily;
  providerBtn.style.fontSize = `${t.titleFontSize}px`;
}

function titleForProvider(display: string, format: string): string {
  switch (format) {
    case 'uppercase':
      return display.toUpperCase();
    case 'lowercaseTilde':
      return display.toLowerCase();
    default:
      return display;
  }
}

function displayName(id: string): string {
  const names: Record<string, string> = {
    claude: 'Claude', codex: 'Codex', copilot: 'Copilot',
    gemini: 'Gemini', opencode: 'OpenCode', openclaw: 'OpenClaw',
  };
  return names[id] || id.charAt(0).toUpperCase() + id.slice(1);
}

function scrollBottom(): void {
  terminal.scrollTop = terminal.scrollHeight;
}

function appendHtml(html: string): void {
  terminal.insertAdjacentHTML('beforeend', html);
  scrollBottom();
}

function appendUser(text: string): void {
  appendHtml(`<div class="user-line"><span class="prompt">&gt; </span>${escapeHtml(text)}</div>`);
}

function appendError(text: string): void {
  appendHtml(`<div class="err">${escapeHtml(text)}</div>`);
}

function renderMarkdown(text: string): string {
  let out = escapeHtml(text);
  // Code blocks first to prevent inner processing
  out = out.replace(/```[\s\S]*?```/g, (m) => {
    const code = m.slice(3, -3).replace(/^[^\n]*\n/, '');
    return `<pre><code>${code}</code></pre>`;
  });
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/^### (.+)$/gm, '<strong style="color:var(--accent)">$1</strong>');
  out = out.replace(/^## (.+)$/gm, '<strong style="color:var(--accent)">$1</strong>');
  out = out.replace(/^# (.+)$/gm, '<strong style="color:var(--accent);font-size:1.1em">$1</strong>');
  out = out.replace(/^[-*] (.+)$/gm, '  • $1');
  return out.replace(/\n/g, '<br>');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function handleSlash(cmd: string): boolean {
  const c = cmd.toLowerCase().trim();
  if (c === '/clear') {
    terminal.innerHTML = '';
    streaming = '';
    lastAssistant = '';
    window.companion.slash('/clear');
    return true;
  }
  if (c === '/copy') {
    const text = lastAssistant || streaming || 'nothing to copy yet';
    window.companion.copyToClipboard(text);
    appendHtml(`<div class="ok dim">  ✓ copied to clipboard</div>`);
    return true;
  }
  if (c === '/help') {
    appendHtml(`<div class="help-block">
      <div><strong style="color:var(--accent)">companion-os — slash commands</strong></div>
      <div><strong>/clear</strong><span class="dim"> — clear chat history</span></div>
      <div><strong>/copy</strong><span class="dim"> — copy last response</span></div>
      <div><strong>/help</strong><span class="dim"> — show this message</span></div>
    </div>`);
    return true;
  }
  appendHtml(`<div class="err">  unknown command: ${escapeHtml(cmd)} (try /help)</div>`);
  return true;
}

// ── Provider dropdown ────────────────────────────────────────────────────
// We show an inline dropdown menu within the popover itself

let providerDropdownOpen = false;

function showProviderDropdown(): void {
  if (providerDropdownOpen) {
    closeProviderDropdown();
    return;
  }
  providerDropdownOpen = true;

  const PROVIDERS = [
    { id: 'claude', label: 'Claude' },
    { id: 'codex', label: 'Codex' },
    { id: 'copilot', label: 'Copilot' },
    { id: 'gemini', label: 'Gemini' },
    { id: 'opencode', label: 'OpenCode' },
    { id: 'openclaw', label: 'OpenClaw' },
  ];

  const dropdown = document.createElement('div');
  dropdown.id = 'provider-dropdown';
  dropdown.style.cssText = `
    position: absolute;
    top: 28px;
    left: 0;
    background: var(--title-bg);
    border: var(--border-width) solid var(--border);
    border-top: none;
    border-radius: 0 0 8px 8px;
    z-index: 1000;
    min-width: 140px;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
    overflow: hidden;
  `;

  for (const p of PROVIDERS) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = p.label;
    item.style.cssText = `
      display: block; width: 100%; text-align: left;
      padding: 7px 14px; border: none; background: transparent;
      font: inherit; font-size: var(--font-size);
      color: ${p.id === provider ? 'var(--accent)' : 'var(--text)'};
      font-weight: ${p.id === provider ? '700' : '400'};
      cursor: pointer;
    `;
    item.addEventListener('mouseenter', () => { item.style.background = 'var(--input-bg)'; });
    item.addEventListener('mouseleave', () => { item.style.background = 'transparent'; });
    item.addEventListener('click', () => {
      if (p.id !== provider) {
        window.companion.switchProvider(p.id);
      }
      closeProviderDropdown();
    });
    dropdown.appendChild(item);
  }

  const titlebar = document.getElementById('titlebar')!;
  titlebar.style.position = 'relative';
  titlebar.appendChild(dropdown);

  // Close on outside click
  setTimeout(() => {
    document.addEventListener('click', outsideDropdownClick, true);
  }, 0);
}

function outsideDropdownClick(e: MouseEvent): void {
  const dd = document.getElementById('provider-dropdown');
  if (dd && !dd.contains(e.target as Node) && e.target !== providerBtn) {
    closeProviderDropdown();
  }
}

function closeProviderDropdown(): void {
  providerDropdownOpen = false;
  document.removeEventListener('click', outsideDropdownClick, true);
  const dd = document.getElementById('provider-dropdown');
  if (dd) dd.remove();
}

// ── Input handling ───────────────────────────────────────────────────────

input.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (providerDropdownOpen) {
      closeProviderDropdown();
    } else {
      window.companion.close();
    }
    return;
  }
  if (e.key === 'Enter') {
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    if (text.startsWith('/')) {
      handleSlash(text);
      return;
    }
    if (isOnboarding) return; // Onboarding doesn't allow messages
    appendUser(text);
    isStreaming = true;
    streaming = '';
    window.companion.sendMessage(text);
  }
});

// Click-outside to close popover
document.addEventListener('click', (e) => {
  if (!(e.target as Element).closest('#shell') && !providerDropdownOpen) {
    window.companion.close();
  }
});

// Title bar controls
document.getElementById('copy-btn')!.addEventListener('click', () => handleSlash('/copy'));
document.getElementById('refresh-btn')!.addEventListener('click', () => {
  if (!isOnboarding) window.companion.refresh();
});

providerBtn.addEventListener('click', () => {
  if (!isOnboarding) showProviderDropdown();
});

// ── Main IPC handlers ────────────────────────────────────────────────────

window.companion.onInit((state) => {
  charName = state.name;
  provider = state.provider;
  isOnboarding = !!state.onboarding;
  applyTheme(state.theme);

  const dName = displayName(provider);
  const format = state.theme.titleFormat;
  providerBtn.textContent = titleForProvider(dName, format);
  input.placeholder = isOnboarding ? '' : `Ask ${dName}...`;

  if (state.onboarding && state.welcome) {
    input.disabled = true;
    input.style.display = 'none';
    terminal.innerHTML = '';
    // Render welcome text with line breaks
    const lines = (state.welcome as string).split('\n');
    for (const line of lines) {
      if (line.trim()) {
        appendHtml(`<div class="welcome-line">${escapeHtml(line)}</div>`);
      } else {
        appendHtml(`<div class="spacer"></div>`);
      }
    }
  } else {
    input.disabled = false;
    input.style.display = '';
    if (terminal.childElementCount === 0) {
      appendHtml(`<div class="session-start">  ✦ new session</div>`);
    }
    // Focus input
    setTimeout(() => input.focus(), 50);
  }
});

window.companion.onStream((text) => {
  streaming += text;
  // Append text node directly to avoid re-rendering entire buffer
  const span = document.createElement('span');
  span.innerHTML = renderMarkdown(text);
  terminal.appendChild(span);
  scrollBottom();
});

window.companion.onStreamEnd(() => {
  if (streaming) {
    lastAssistant = streaming;
  }
  streaming = '';
  isStreaming = false;
});

window.companion.onError(appendError);

window.companion.onToolUse((name, summary) => {
  appendHtml(
    `<div class="tool-use">` +
    `<span class="tool-name">${escapeHtml(name)}</span>` +
    `<span class="tool-summary dim"> ${escapeHtml(summary)}</span>` +
    `</div>`
  );
});

window.companion.onToolResult((summary, isError) => {
  const cls = isError ? 'err' : 'ok';
  const prefix = isError ? '✗' : '✓';
  appendHtml(`<div class="${cls} tool-result">${prefix} <span class="dim">${escapeHtml(summary)}</span></div>`);
});

window.companion.onReplay((messages) => {
  terminal.innerHTML = '';
  streaming = '';
  lastAssistant = '';
  for (const m of messages) {
    if (m.role === 'user') {
      appendUser(m.text);
    } else if (m.role === 'assistant') {
      const div = document.createElement('div');
      div.className = 'assistant-block';
      div.innerHTML = renderMarkdown(m.text);
      terminal.appendChild(div);
      lastAssistant = m.text;
    } else if (m.role === 'error') {
      appendError(m.text);
    } else if (m.role === 'toolUse') {
      appendHtml(`<div class="tool-use dim">${escapeHtml(m.text)}</div>`);
    } else if (m.role === 'toolResult') {
      appendHtml(`<div class="ok dim">${escapeHtml(m.text)}</div>`);
    }
  }
  scrollBottom();
});

window.companion.onSessionReset(() => {
  terminal.innerHTML = '';
  streaming = '';
  lastAssistant = '';
  isStreaming = false;
  appendHtml(`<div class="session-start">  ✦ new session</div>`);
  input.disabled = false;
  input.style.display = '';
  isOnboarding = false;
  setTimeout(() => input.focus(), 50);
});

window.companion.ready();
