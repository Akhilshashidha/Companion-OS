/* Popover terminal UI — companion-os v0.1 */

const ENABLE_TTS = false; // TTS gated for v0.1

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

interface QuickAction {
  label: string;
  prompt: string;
}

interface CharacterRole {
  title: string;
  actions: QuickAction[];
}

interface ProviderStatus {
  id: string;
  label: string;
  available: boolean;
  installInstructions: string;
}

interface InitState {
  name: string;
  provider: string;
  theme: Theme;
  characterColor?: string;
  onboarding?: boolean;
  welcome?: string;
  role?: CharacterRole | null;
  providerStatus?: ProviderStatus[];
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
      onApprovalRequest: (cb: (description: string) => void) => void;
      onActionDone: (cb: (description: string) => void) => void;
      onInstallProgress: (cb: (data: { id: string; status: string; message?: string }) => void) => void;
      approvalResponse: (approved: boolean) => void;
      sendMessage: (t: string) => void;
      slash: (c: string) => void;
      switchProvider: (id: string) => void;
      refresh: () => void;
      close: () => void;
      showProviderMenu: () => void;
      copyToClipboard: (text: string) => void;
      ready: () => void;
      setTheme: (name: string) => void;
      completeOnboarding: (providerId: string) => void;
      installProvider: (id: string) => void;
    };
  }
}

const terminal = document.getElementById('terminal')!;
const input = document.getElementById('input') as HTMLTextAreaElement;
const providerBtn = document.getElementById('provider-btn')!;
const shell = document.getElementById('shell')!;

let charName = '';
let lastAssistant = '';
let streaming = '';
let isStreaming = false;
let provider = 'claude';
let currentTheme: Theme | null = null;
let isOnboarding = false;
let currentRole: CharacterRole | null = null;
let quickActionsShown = false;
let hasActualMessages = false;
let runtimeProviders: ProviderStatus[] = [];

// ── Onboarding multi-step state ───────────────────────────────────────────────
let obStep = 1;
let obInitState: InitState | null = null;
let obSelectedProvider = 'claude';

// ── Thinking indicator ────────────────────────────────────────────────────────

const THINKING_PHRASES = [
  'thinking…', 'on it…', 'let me check…', 'hmm…', 'one sec…',
  'processing…', 'looking into that…',
];
let thinkingEl: HTMLElement | null = null;
let thinkingTimer: ReturnType<typeof setInterval> | null = null;

function showThinking(): void {
  if (thinkingEl) return;
  thinkingEl = document.createElement('div');
  thinkingEl.className = 'thinking-indicator';
  thinkingEl.textContent = THINKING_PHRASES[0]!;
  terminal.appendChild(thinkingEl);
  scrollBottom();
  let i = 0;
  thinkingTimer = setInterval(() => {
    i = (i + 1) % THINKING_PHRASES.length;
    if (thinkingEl) thinkingEl.textContent = THINKING_PHRASES[i]!;
  }, 1800);
}

function hideThinking(): void {
  if (thinkingTimer) { clearInterval(thinkingTimer); thinkingTimer = null; }
  thinkingEl?.remove();
  thinkingEl = null;
}

const quickActionsPanel = document.getElementById('quick-actions') as HTMLDivElement;

// ── Theme application ─────────────────────────────────────────────────────────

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
    case 'uppercase': return display.toUpperCase();
    case 'lowercaseTilde': return display.toLowerCase();
    default: return display;
  }
}

function displayName(id: string): string {
  const names: Record<string, string> = {
    claude: 'Claude', codex: 'Codex', copilot: 'Copilot',
    gemini: 'Gemini', opencode: 'OpenCode', openclaw: 'OpenClaw',
  };
  return names[id] || id.charAt(0).toUpperCase() + id.slice(1);
}

// ── DOM helpers ───────────────────────────────────────────────────────────────

function scrollBottom(): void {
  terminal.scrollTop = terminal.scrollHeight;
}

function appendHtml(html: string): void {
  terminal.insertAdjacentHTML('beforeend', html);
  scrollBottom();
}

function appendUser(text: string): void {
  hasActualMessages = true;
  if (quickActionsShown) hideQuickActions();
  appendHtml(`<div class="user-line"><span class="prompt">&gt; </span>${escapeHtml(text)}</div>`);
}

function appendError(text: string): void {
  appendHtml(`<div class="err">${escapeHtml(text)}</div>`);
}

function renderMarkdown(text: string): string {
  let out = escapeHtml(text);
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

// ── Quick actions panel ───────────────────────────────────────────────────────

function renderQuickActions(role: CharacterRole): void {
  quickActionsPanel.innerHTML = '';
  const subtitle = document.createElement('div');
  subtitle.id = 'role-subtitle';
  subtitle.textContent = role.title;
  quickActionsPanel.appendChild(subtitle);

  const grid = document.createElement('div');
  grid.id = 'actions-grid';
  for (const action of role.actions) {
    const btn = document.createElement('button');
    btn.className = 'action-btn';
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      input.value = action.prompt;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      autoResize();
    });
    grid.appendChild(btn);
  }
  quickActionsPanel.appendChild(grid);
}

function showQuickActions(): void {
  quickActionsShown = true;
  quickActionsPanel.style.display = 'block';
  terminal.style.display = 'none';
}

function hideQuickActions(): void {
  quickActionsShown = false;
  quickActionsPanel.style.display = 'none';
  terminal.style.display = '';
}

// ── Onboarding UI (5-step) ────────────────────────────────────────────────────

function renderOnboarding(state: InitState): void {
  obInitState = state;
  obStep = 1;
  obSelectedProvider = state.provider ?? 'claude';
  renderObStep();
}

function renderObStep(): void {
  terminal.innerHTML = '';
  quickActionsPanel.style.display = 'none';
  input.disabled = true;
  input.style.display = 'none';
  shell.classList.add('onboarding-mode');

  // Progress dots
  const prog = document.createElement('div');
  prog.className = 'ob-progress';
  for (let i = 1; i <= 5; i++) {
    const dot = document.createElement('span');
    dot.className = i === obStep ? 'ob-dot ob-dot-active' : 'ob-dot';
    prog.appendChild(dot);
  }
  terminal.appendChild(prog);

  switch (obStep) {
    case 1: renderObWelcome(); break;
    case 2: renderObInteractions(); break;
    case 3: renderObProviders(); break;
    case 4: renderObCommands(); break;
    default: renderObDone(); break;
  }
  scrollBottom();
}

function appendObNextBtn(label: string): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'onboarding-start-btn ob-nav-btn';
  btn.textContent = label;
  btn.addEventListener('click', () => {
    obStep = Math.min(obStep + 1, 5);
    renderObStep();
  });
  terminal.appendChild(btn);
}

function renderObWelcome(): void {
  appendHtml(`
    <div class="onboarding-header">
      <div class="onboarding-title">Welcome to Companion OS</div>
      <div class="onboarding-sub">Meet Sunny &amp; Sinnu — your AI companions that live on your desktop.</div>
    </div>
    <div class="onboarding-features">
      <span>✦ Chat with AI</span>
      <span>✦ Open apps &amp; websites</span>
      <span>✦ Search the web</span>
      <span>✦ Run commands</span>
    </div>
  `);
  appendObNextBtn('Get started →');
}

function renderObInteractions(): void {
  appendHtml(`
    <div class="onboarding-header">
      <div class="onboarding-title">How it works</div>
    </div>
    <div class="ob-interactions">
      <div class="ob-interaction">
        <span class="ob-icon">🖱️</span>
        <div><strong>Left Click</strong><br><span class="dim">Open companion chat</span></div>
      </div>
      <div class="ob-interaction">
        <span class="ob-icon">🖱️</span>
        <div><strong>Right Click</strong><br><span class="dim">More actions &amp; settings</span></div>
      </div>
      <div class="ob-interaction">
        <span class="ob-icon">✋</span>
        <div><strong>Drag</strong><br><span class="dim">Move companion anywhere</span></div>
      </div>
    </div>
  `);
  appendObNextBtn('Next →');
}

function renderObProviders(): void {
  appendHtml(`<div class="onboarding-prompt">Choose your AI to get started:</div>`);
  const providers = obInitState?.providerStatus ?? [];
  const grid = document.createElement('div');
  grid.className = 'onboarding-grid';

  for (const p of providers) {
    const card = document.createElement('button') as HTMLButtonElement;
    card.type = 'button';
    card.dataset.id = p.id;
    if (p.available) {
      card.className = `provider-card available${obSelectedProvider === p.id ? ' selected' : ''}`;
      card.innerHTML = `
        <span class="provider-card-name">${escapeHtml(p.label)}</span>
        <span class="provider-card-status">✓ Ready</span>
      `;
      card.addEventListener('click', () => {
        obSelectedProvider = p.id;
        document.querySelectorAll('.provider-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
      });
    } else {
      card.className = 'provider-card coming-soon';
      card.disabled = true;
      card.innerHTML = `
        <span class="provider-card-name">${escapeHtml(p.label)}</span>
        <span class="provider-card-status">Not installed</span>
      `;
    }
    grid.appendChild(card);
  }
  terminal.appendChild(grid);
  appendObNextBtn('Next →');
}

function renderObCommands(): void {
  appendHtml(`
    <div class="onboarding-header">
      <div class="onboarding-title">Try these commands</div>
      <div class="onboarding-sub">Type anything in the chat:</div>
    </div>
    <div class="ob-examples">
      <div class="ob-example">"Open YouTube"</div>
      <div class="ob-example">"Launch VS Code"</div>
      <div class="ob-example">"Search startup ideas"</div>
      <div class="ob-example">"Explain MCP servers"</div>
    </div>
  `);
  appendObNextBtn("Let's go →");
}

function renderObDone(): void {
  appendHtml(`
    <div class="onboarding-header">
      <div class="onboarding-title">You're all set! ✦</div>
      <div class="onboarding-sub">Sunny &amp; Sinnu are ready. Click them anytime to chat or give commands.</div>
    </div>
  `);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'onboarding-start-btn ob-nav-btn';
  btn.textContent = 'Start chatting →';
  btn.addEventListener('click', () => window.companion.completeOnboarding(obSelectedProvider));
  terminal.appendChild(btn);
}

function handleProviderCardClick(p: ProviderStatus): void {
  if (p.available) {
    document.querySelectorAll('.provider-card').forEach(c => c.classList.remove('selected'));
    document.querySelector(`.provider-card[data-id="${p.id}"]`)?.classList.add('selected');
    setTimeout(() => window.companion.completeOnboarding(p.id), 300);
  } else {
    showInstallCard(p);
  }
}

function showInstallCard(p: ProviderStatus): void {
  document.getElementById('install-card')?.remove();

  const card = document.createElement('div');
  card.id = 'install-card';
  card.className = 'install-card';

  const title = document.createElement('div');
  title.className = 'install-title';
  title.textContent = `We couldn't find ${p.label} yet.`;
  card.appendChild(title);

  const btns = document.createElement('div');
  btns.className = 'install-btns';

  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = 'install-btn-auto';
  autoBtn.textContent = 'Install Claude';

  const manualBtn = document.createElement('button');
  manualBtn.type = 'button';
  manualBtn.className = 'install-btn-manual';
  manualBtn.textContent = 'Show Steps';

  btns.appendChild(autoBtn);
  btns.appendChild(manualBtn);
  card.appendChild(btns);

  const progress = document.createElement('div');
  progress.className = 'install-progress';
  progress.style.display = 'none';
  card.appendChild(progress);

  const manualSteps = document.createElement('pre');
  manualSteps.className = 'install-steps';
  manualSteps.style.display = 'none';
  manualSteps.textContent = p.installInstructions;
  card.appendChild(manualSteps);

  autoBtn.addEventListener('click', () => {
    autoBtn.disabled = true;
    autoBtn.textContent = 'Installing…';
    progress.textContent = 'Installing Claude, please wait…';
    progress.style.display = 'block';
    window.companion.installProvider(p.id);
  });

  manualBtn.addEventListener('click', () => {
    manualSteps.style.display = manualSteps.style.display === 'none' ? 'block' : 'none';
  });

  terminal.appendChild(card);
  scrollBottom();
}

window.companion.onInstallProgress((data) => {
  const card = document.getElementById('install-card');
  if (!card) return;
  const progress = card.querySelector('.install-progress') as HTMLElement;
  const autoBtn = card.querySelector('.install-btn-auto') as HTMLButtonElement;

  if (data.status === 'done') {
    progress.style.display = 'block';
    progress.textContent = `✓ ${displayName(data.id)} is ready!`;
    autoBtn.disabled = false;
    autoBtn.textContent = 'Start Chatting →';
    const provCard = document.querySelector(`.provider-card[data-id="${data.id}"]`);
    if (provCard) {
      provCard.classList.remove('missing');
      provCard.classList.add('available');
      const statusEl = provCard.querySelector('.provider-card-status');
      if (statusEl) statusEl.textContent = '✓ Ready';
    }
    autoBtn.onclick = () => window.companion.completeOnboarding(data.id);
  } else if (data.status === 'error') {
    progress.style.display = 'block';
    progress.textContent = data.message ?? 'Something went wrong. Try the manual steps below.';
    autoBtn.disabled = false;
    autoBtn.textContent = 'Retry';
  }
});

// ── Slash commands ────────────────────────────────────────────────────────────

const THEME_NAMES = ['Sunny Light', 'Midnight', 'Moss', 'Peach'];

function handleSlash(cmd: string): boolean {
  const c = cmd.toLowerCase().trim();

  if (c === '/clear') {
    terminal.innerHTML = '';
    streaming = '';
    lastAssistant = '';
    window.companion.slash('/clear');
    return true;
  }

  if (c === '/reset') {
    window.companion.refresh();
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
      <div><strong style="color:var(--accent)">companion-os commands</strong></div>
      <div><strong>/clear</strong><span class="dim"> — clear chat history</span></div>
      <div><strong>/reset</strong><span class="dim"> — start a new session</span></div>
      <div><strong>/copy</strong><span class="dim"> — copy last response to clipboard</span></div>
      <div><strong>/provider [id]</strong><span class="dim"> — switch AI (claude, copilot, gemini)</span></div>
      <div><strong>/theme [name]</strong><span class="dim"> — switch theme (sunny light, midnight, moss, peach)</span></div>
      <div><strong>/help</strong><span class="dim"> — show this message</span></div>
    </div>`);
    return true;
  }

  if (c === '/provider') {
    appendHtml(`<div class="help-block"><strong>current:</strong> ${displayName(provider)}<br><strong>/provider [id]</strong> — claude · copilot · gemini · codex</div>`);
    return true;
  }

  if (c.startsWith('/provider ')) {
    const id = cmd.slice('/provider '.length).trim().toLowerCase();
    const valid = ['claude', 'copilot', 'gemini', 'codex', 'opencode', 'openclaw'];
    if (valid.includes(id)) {
      appendHtml(`<div class="ok dim">  switching to ${displayName(id)}…</div>`);
      window.companion.switchProvider(id);
    } else {
      appendHtml(`<div class="err">  unknown provider. Try: /provider claude</div>`);
    }
    return true;
  }

  if (c === '/theme') {
    appendHtml(`<div class="help-block"><strong>/theme [name]</strong> — ${THEME_NAMES.join(' · ')}</div>`);
    return true;
  }

  if (c.startsWith('/theme ')) {
    const nameInput = cmd.slice('/theme '.length).trim();
    const matched = THEME_NAMES.find(t => t.toLowerCase() === nameInput.toLowerCase());
    if (matched) {
      appendHtml(`<div class="ok dim">  switching to ${matched}…</div>`);
      window.companion.setTheme(matched);
    } else {
      appendHtml(`<div class="err">  unknown theme. Try: /theme midnight</div>`);
    }
    return true;
  }

  appendHtml(`<div class="err">  unknown command: ${escapeHtml(cmd)} &nbsp;(try /help)</div>`);
  return true;
}

// ── Provider dropdown ─────────────────────────────────────────────────────────

let providerDropdownOpen = false;

function showProviderDropdown(): void {
  if (providerDropdownOpen) { closeProviderDropdown(); return; }
  providerDropdownOpen = true;

  const dropdown = document.createElement('div');
  dropdown.id = 'provider-dropdown';
  dropdown.style.cssText = `
    position:absolute;top:28px;left:0;
    background:var(--title-bg);border:var(--border-width) solid var(--border);
    border-top:none;border-radius:0 0 8px 8px;z-index:1000;
    min-width:160px;box-shadow:0 4px 12px rgba(0,0,0,0.15);overflow:hidden;
  `;

  const list = runtimeProviders.length > 0
    ? runtimeProviders
    : [{ id: 'claude', label: 'Claude', available: true, installInstructions: '' }];

  for (const p of list) {
    if (p.available) {
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = p.label;
      item.style.cssText = `
        display:block;width:100%;text-align:left;padding:7px 14px;
        border:none;background:transparent;font:inherit;font-size:var(--font-size);
        color:${p.id === provider ? 'var(--accent)' : 'var(--text)'};
        font-weight:${p.id === provider ? '700' : '400'};cursor:pointer;
      `;
      item.addEventListener('mouseenter', () => { item.style.background = 'var(--input-bg)'; });
      item.addEventListener('mouseleave', () => { item.style.background = 'transparent'; });
      item.addEventListener('click', () => {
        if (p.id !== provider) window.companion.switchProvider(p.id);
        closeProviderDropdown();
      });
      dropdown.appendChild(item);
    } else {
      const item = document.createElement('div');
      item.style.cssText = `
        padding:7px 14px;font:inherit;font-size:var(--font-size);
        color:var(--text-dim);opacity:0.5;cursor:not-allowed;
        display:flex;justify-content:space-between;align-items:center;
      `;
      item.innerHTML = `<span>${p.label}</span><span style="font-size:10px;font-style:italic">not installed</span>`;
      dropdown.appendChild(item);
    }
  }

  const titlebar = document.getElementById('titlebar')!;
  titlebar.style.position = 'relative';
  titlebar.appendChild(dropdown);
  setTimeout(() => { document.addEventListener('click', outsideDropdownClick, true); }, 0);
}

function outsideDropdownClick(e: MouseEvent): void {
  const dd = document.getElementById('provider-dropdown');
  if (dd && !dd.contains(e.target as Node) && e.target !== providerBtn) closeProviderDropdown();
}

function closeProviderDropdown(): void {
  providerDropdownOpen = false;
  document.removeEventListener('click', outsideDropdownClick, true);
  document.getElementById('provider-dropdown')?.remove();
}

// ── Textarea auto-resize ──────────────────────────────────────────────────────

function autoResize(): void {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 80) + 'px';
}

input.addEventListener('input', autoResize);

// ── Input handling ────────────────────────────────────────────────────────────

input.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (providerDropdownOpen) { closeProviderDropdown(); }
    else { window.companion.close(); }
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    autoResize();
    if (text.startsWith('/')) { handleSlash(text); return; }
    if (isOnboarding) return;
    appendUser(text);
    isStreaming = true;
    streaming = '';
    showThinking();
    window.companion.sendMessage(text);
  }
  // Shift+Enter: textarea handles natively (adds a newline)
});

// Click-outside to close popover
document.addEventListener('click', (e) => {
  if (isOnboarding) return; // keep popover open during onboarding step transitions
  if (!(e.target as Element).closest('#shell') && !providerDropdownOpen) {
    window.companion.close();
  }
});

// Titlebar controls
document.getElementById('copy-btn')!.addEventListener('click', () => handleSlash('/copy'));
document.getElementById('refresh-btn')!.addEventListener('click', () => {
  if (!isOnboarding) window.companion.refresh();
});
providerBtn.addEventListener('click', () => {
  if (!isOnboarding) showProviderDropdown();
});

// ── Main IPC handlers ─────────────────────────────────────────────────────────

window.companion.onInit((state) => {
  charName = state.name;
  provider = state.provider;
  isOnboarding = !!state.onboarding;
  currentRole = state.role ?? null;
  if (state.providerStatus) runtimeProviders = state.providerStatus as ProviderStatus[];
  applyTheme(state.theme);

  const dName = displayName(provider);
  const format = state.theme.titleFormat;
  providerBtn.textContent = titleForProvider(`${charName} · ${dName}`, format);
  input.placeholder = isOnboarding ? '' : `Ask ${charName} anything… (Shift+Enter for newline)`;

  if (isOnboarding && state.welcome === 'onboarding-v1') {
    renderOnboarding(state);
  } else if (isOnboarding && state.welcome) {
    // Legacy fallback
    input.disabled = true;
    input.style.display = 'none';
    terminal.innerHTML = '';
    quickActionsPanel.style.display = 'none';
    const lines = String(state.welcome).split('\n');
    for (const line of lines) {
      if (line.trim()) appendHtml(`<div class="welcome-line">${escapeHtml(line)}</div>`);
      else appendHtml(`<div class="spacer"></div>`);
    }
  } else {
    input.disabled = false;
    input.style.display = '';
    shell.classList.remove('onboarding-mode');
    if (currentRole && !hasActualMessages) {
      renderQuickActions(currentRole);
      showQuickActions();
    } else {
      hideQuickActions();
      if (terminal.childElementCount === 0) {
        appendHtml(`<div class="session-start">  ✦ new session</div>`);
      }
    }
    setTimeout(() => input.focus(), 50);
  }
});

window.companion.onStream((text) => {
  hideThinking();
  streaming += text;
  const span = document.createElement('span');
  span.innerHTML = renderMarkdown(text);
  terminal.appendChild(span);
  scrollBottom();
});

window.companion.onStreamEnd(() => {
  hideThinking();
  if (streaming) {
    lastAssistant = streaming;
    if (ENABLE_TTS && lastAssistant.length <= 120) speak(lastAssistant);
  }
  streaming = '';
  isStreaming = false;
  // Subtle completion signal on the input field
  input.classList.add('completion-pulse');
  setTimeout(() => input.classList.remove('completion-pulse'), 600);
});

window.companion.onError((msg) => { hideThinking(); appendError(msg); });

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
  hasActualMessages = messages.length > 0;
  hideQuickActions();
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
  hasActualMessages = false;
  input.disabled = false;
  input.style.display = '';
  isOnboarding = false;
  shell.classList.remove('onboarding-mode');
  autoResize();
  if (currentRole) {
    renderQuickActions(currentRole);
    showQuickActions();
  } else {
    hideQuickActions();
    appendHtml(`<div class="session-start">  ✦ new session</div>`);
  }
  setTimeout(() => input.focus(), 50);
});

// ── Approval bubble ───────────────────────────────────────────────────────────

function showApproval(description: string): void {
  const div = document.createElement('div');
  div.className = 'approval-bubble';

  const msg = document.createElement('div');
  msg.className = 'approval-msg';
  msg.innerHTML = `About to: <strong>${escapeHtml(description)}</strong>`;
  div.appendChild(msg);

  const btns = document.createElement('div');
  btns.className = 'approval-btns';

  const yes = document.createElement('button');
  yes.className = 'approval-yes';
  yes.textContent = '✓ Do it';
  yes.addEventListener('click', () => {
    window.companion.approvalResponse(true);
    div.innerHTML = `<div class="ok">✓ Executing: ${escapeHtml(description)}</div>`;
  });

  const no = document.createElement('button');
  no.className = 'approval-no';
  no.textContent = '✗ Cancel';
  no.addEventListener('click', () => {
    window.companion.approvalResponse(false);
    div.innerHTML = `<div class="err">✗ Cancelled</div>`;
  });

  btns.appendChild(yes);
  btns.appendChild(no);
  div.appendChild(btns);
  terminal.appendChild(div);
  scrollBottom();
}

window.companion.onApprovalRequest(showApproval);

window.companion.onActionDone((description) => {
  isStreaming = false;
  appendHtml(`<div class="ok">✓ ${escapeHtml(description)}</div>`);
  input.classList.add('completion-pulse');
  setTimeout(() => input.classList.remove('completion-pulse'), 600);
});

// ── TTS (gated for v0.1) ──────────────────────────────────────────────────────

function speak(text: string): void {
  if (!ENABLE_TTS || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  if (charName === 'Sinnu') {
    utt.rate = 0.88;
    utt.pitch = 0.9;
  } else {
    utt.rate = 1.1;
    utt.pitch = 1.15;
  }
  window.speechSynthesis.speak(utt);
}

window.companion.ready();
