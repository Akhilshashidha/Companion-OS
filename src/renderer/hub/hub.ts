export {};

interface HubState {
  global: {
    launchOnStartup: boolean;
    theme: string;
    soundsEnabled: boolean;
  };
  themes: string[];
  providers: { id: string; label: string }[];
  characters: CharState[];
}

interface CharState {
  name: string;
  displayName: string;
  role: string;
  provider: string;
  size: string;
  visible: boolean;
}

declare global {
  interface Window {
    hub: {
      getState: () => Promise<HubState>;
      action: (name: string, action: string) => Promise<{ ok: boolean }>;
      setGlobal: (key: string, value: unknown) => void;
      setCharacter: (name: string, key: string, value: unknown) => void;
      close: () => void;
      onThemeChanged: (cb: (theme: string) => void) => void;
      getTelegram: () => Promise<{ token: string; chatId: string }>;
      setTelegram: (token: string, chatId: string) => void;
      telegramFetchChatId: () => Promise<string | null>;
    };
  }
}

const CHAR_EMOJI: Record<string, string> = { Sunny: '☀️', Sinnu: '🌙' };

// ── Component helpers ─────────────────────────────────────────────────────────

function mkToggle(on: boolean, onChange: (v: boolean) => void): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = `toggle${on ? ' on' : ''}`;
  const thumb = document.createElement('span');
  thumb.className = 'thumb';
  btn.appendChild(thumb);
  btn.addEventListener('click', () => {
    const next = !btn.classList.contains('on');
    btn.classList.toggle('on', next);
    onChange(next);
  });
  return btn;
}

function mkRow(labelText: string, control: HTMLElement): HTMLDivElement {
  const r = document.createElement('div');
  r.className = 'setting-row';
  const l = document.createElement('span');
  l.className = 'setting-label';
  l.textContent = labelText;
  r.appendChild(l);
  r.appendChild(control);
  return r;
}

function mkSelect(
  options: { value: string; label: string }[],
  current: string,
  onChange: (v: string) => void
): HTMLSelectElement {
  const sel = document.createElement('select');
  sel.className = 'setting-select';
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    opt.selected = o.value === current;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

// ── Telegram section ──────────────────────────────────────────────────────────

async function renderTelegram(): Promise<void> {
  const container = document.getElementById('telegram-section')!;
  container.innerHTML = '';
  const { token, chatId } = await window.hub.getTelegram();

  const section = document.createElement('div');
  section.className = 'settings-section';

  const lbl = document.createElement('div');
  lbl.className = 'section-label';
  lbl.textContent = 'TELEGRAM';
  section.appendChild(lbl);

  // Token input
  const tokenInput = document.createElement('input');
  tokenInput.className = 'tg-input';
  tokenInput.type = 'text';
  tokenInput.value = token;
  tokenInput.placeholder = 'Bot token (from @BotFather)';
  tokenInput.spellcheck = false;
  section.appendChild(mkRow('Bot token', tokenInput));

  // Chat ID row with auto-detect button
  const chatInput = document.createElement('input');
  chatInput.className = 'tg-input';
  chatInput.type = 'text';
  chatInput.value = chatId;
  chatInput.placeholder = 'Your chat ID';
  chatInput.spellcheck = false;

  const fetchBtn = document.createElement('button');
  fetchBtn.className = 'action-btn';
  fetchBtn.textContent = 'Auto-detect';
  fetchBtn.style.cssText = 'font-size:11px;padding:3px 8px;flex-shrink:0;';
  fetchBtn.addEventListener('click', async () => {
    fetchBtn.disabled = true;
    fetchBtn.textContent = '…';
    const id = await window.hub.telegramFetchChatId();
    fetchBtn.disabled = false;
    fetchBtn.textContent = 'Auto-detect';
    if (id) {
      chatInput.value = id;
      window.hub.setTelegram(tokenInput.value.trim(), id);
    } else {
      const orig = fetchBtn.textContent;
      fetchBtn.textContent = 'Not found';
      setTimeout(() => { fetchBtn.textContent = orig; }, 2000);
    }
  });

  const chatControls = document.createElement('div');
  chatControls.style.cssText = 'display:flex;gap:6px;align-items:center;';
  chatControls.appendChild(chatInput);
  chatControls.appendChild(fetchBtn);
  section.appendChild(mkRow('Chat ID', chatControls));

  function save(): void {
    window.hub.setTelegram(tokenInput.value.trim(), chatInput.value.trim());
  }
  tokenInput.addEventListener('blur', save);
  chatInput.addEventListener('blur', save);

  container.appendChild(section);
}

// ── Global section ────────────────────────────────────────────────────────────

function renderGlobal(s: HubState): void {
  const container = document.getElementById('global-section')!;
  container.innerHTML = '';

  const sectionEl = document.createElement('div');
  sectionEl.className = 'settings-section';

  const lbl = document.createElement('div');
  lbl.className = 'section-label';
  lbl.textContent = 'GLOBAL';
  sectionEl.appendChild(lbl);

  sectionEl.appendChild(mkRow('Launch on startup',
    mkToggle(s.global.launchOnStartup, v => window.hub.setGlobal('launchOnStartup', v))));

  sectionEl.appendChild(mkRow('Theme',
    mkSelect(s.themes.map(t => ({ value: t, label: t })), s.global.theme,
      v => window.hub.setGlobal('theme', v))));

  sectionEl.appendChild(mkRow('Completion sounds',
    mkToggle(s.global.soundsEnabled, v => window.hub.setGlobal('soundsEnabled', v))));

  container.appendChild(sectionEl);
}

// ── Character section ─────────────────────────────────────────────────────────

function renderChar(char: CharState, providers: HubState['providers']): HTMLElement {
  const section = document.createElement('div');
  section.className = 'settings-section';

  // ── Header: emoji + editable name + role + visibility toggle ──────────────
  const hdr = document.createElement('div');
  hdr.className = 'char-header';

  const em = document.createElement('span');
  em.className = 'char-emoji';
  em.textContent = CHAR_EMOJI[char.name] ?? '●';

  const info = document.createElement('div');
  info.className = 'char-info';

  const nameInput = document.createElement('input');
  nameInput.className = 'char-name-input';
  nameInput.value = char.displayName;
  nameInput.maxLength = 24;
  nameInput.spellcheck = false;
  nameInput.placeholder = char.name;

  let renameDebounce: ReturnType<typeof setTimeout>;
  nameInput.addEventListener('input', () => {
    clearTimeout(renameDebounce);
    renameDebounce = setTimeout(() => {
      const v = nameInput.value.trim() || char.name;
      window.hub.setCharacter(char.name, 'displayName', v);
    }, 600);
  });
  nameInput.addEventListener('blur', () => {
    if (!nameInput.value.trim()) nameInput.value = char.name;
  });

  const roleDiv = document.createElement('div');
  roleDiv.className = 'char-role-label';
  roleDiv.textContent = char.role;

  info.append(nameInput, roleDiv);

  const visToggle = mkToggle(char.visible, v =>
    window.hub.setCharacter(char.name, 'visible', v));
  visToggle.title = char.visible ? 'Visible — click to hide' : 'Hidden — click to show';

  hdr.append(em, info, visToggle);
  section.appendChild(hdr);

  // ── Provider ───────────────────────────────────────────────────────────────
  section.appendChild(mkRow('Provider',
    mkSelect(providers.map(p => ({ value: p.id, label: p.label })), char.provider,
      v => window.hub.setCharacter(char.name, 'provider', v))));

  // ── Size ───────────────────────────────────────────────────────────────────
  const sizeGroup = document.createElement('div');
  sizeGroup.className = 'size-group';
  for (const sz of ['small', 'medium', 'large'] as const) {
    const lbl = document.createElement('label');
    lbl.className = 'size-opt';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = `${char.name}-size`;
    radio.value = sz;
    radio.checked = char.size === sz;
    radio.addEventListener('change', () => {
      if (radio.checked) window.hub.setCharacter(char.name, 'size', sz);
    });
    lbl.append(radio, document.createTextNode(sz[0].toUpperCase() + sz.slice(1)));
    sizeGroup.appendChild(lbl);
  }
  section.appendChild(mkRow('Size', sizeGroup));

  // ── Action buttons ─────────────────────────────────────────────────────────
  const actionRow = document.createElement('div');
  actionRow.className = 'action-row';

  const resetBtn = document.createElement('button');
  resetBtn.className = 'action-btn';
  resetBtn.textContent = 'Reset Position';
  resetBtn.addEventListener('click', async () => {
    resetBtn.disabled = true;
    await window.hub.action(char.name, 'reset-position');
    setTimeout(() => { resetBtn.disabled = false; }, 1200);
  });

  const removeBtn = document.createElement('button');
  removeBtn.className = 'action-btn danger';
  removeBtn.textContent = 'Remove';
  removeBtn.addEventListener('click', () => showConfirm(char.name));

  actionRow.append(resetBtn, removeBtn);
  section.appendChild(actionRow);

  return section;
}

// ── Confirm modal ─────────────────────────────────────────────────────────────

let pendingRemove = '';

function showConfirm(name: string): void {
  pendingRemove = name;
  (document.getElementById('modal-msg') as HTMLElement).textContent =
    `Remove ${name} from desktop? They can be restored from the tray menu or Companion Hub.`;
  document.getElementById('confirm-modal')!.classList.remove('hidden');
}

document.getElementById('modal-cancel')!.addEventListener('click', () => {
  document.getElementById('confirm-modal')!.classList.add('hidden');
});

document.getElementById('modal-confirm')!.addEventListener('click', async () => {
  document.getElementById('confirm-modal')!.classList.add('hidden');
  const { ok } = await window.hub.action(pendingRemove, 'remove');
  if (ok) await refresh();
});

// ── Render all ────────────────────────────────────────────────────────────────

function renderAll(s: HubState): void {
  renderGlobal(s);
  // Telegram hidden for v0.1 — uncomment renderTelegram() to restore in V2
  const cc = document.getElementById('characters-container')!;
  cc.innerHTML = '';
  for (const char of s.characters) {
    cc.appendChild(renderChar(char, s.providers));
  }
}

async function refresh(): Promise<void> {
  const s = await window.hub.getState();
  renderAll(s);
}

// ── Wire static elements ──────────────────────────────────────────────────────

document.getElementById('close-btn')!.addEventListener('click', () => window.hub.close());

window.hub.onThemeChanged(async () => {
  const s = await window.hub.getState();
  renderGlobal(s);
});

// ── Boot ──────────────────────────────────────────────────────────────────────

refresh();
