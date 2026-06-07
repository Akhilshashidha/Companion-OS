import { BrowserWindow, screen } from 'electron';
import path from 'path';
import type { AgentSession, DockArea } from '../shared/types';
import { AgentProviderId } from '../shared/types';
import { createSession, PROVIDERS, isProviderAvailable } from '../shared/providers';
import { getTheme, withCharacterColor, type PopoverTheme } from '../shared/themes';
import { ROLES } from '../shared/roles';
import { parseActionFromResponse, type ActionIntent } from '../brain/actions';
import { loadMemory, saveSession, buildSystemPrompt } from '../brain/memory';
import { visualHeight, visualWidth, windowSize, safePosition, defaultPosition, type CharacterSizeId } from './scale-manager';
import { assetsPath, rendererPath } from './paths';
import type { CompanionController } from './controller';
import type Store from 'electron-store';

// ── v0.1 Feature flags ────────────────────────────────────────────────────────
const ENABLE_MEMORY = false; // Memory system gated for v0.1

const VIDEO_DURATION = 10;

const THINKING_PHRASES = [
  'hmm...', 'thinking...', 'one sec...', 'ok hold on', 'let me check', 'working on it',
  'almost...', 'bear with me', 'on it!', 'gimme a sec', 'brb', 'processing...',
  'hang tight', 'just a moment', 'figuring it out', 'crunching...', 'reading...',
  'looking...', 'cooking...', 'vibing...', 'digging in', 'connecting dots',
  "don't rush me", 'calculating...', 'assembling…',
];

const COMPLETION_PHRASES = [
  'done!', 'all set!', 'ready!', 'here you go', 'got it!', 'finished!', 'ta-da!', 'voila!',
  'boom!', 'there ya go!', 'check it out!',
];

const COMPLETION_SOUNDS = [
  ['ping-aa', 'mp3'], ['ping-bb', 'mp3'], ['ping-cc', 'mp3'], ['ping-dd', 'mp3'],
  ['ping-ee', 'mp3'], ['ping-ff', 'mp3'], ['ping-gg', 'mp3'], ['ping-hh', 'mp3'],
  ['ping-jj', 'm4a'],
] as const;

function movementPosition(videoTime: number, c: WalkerCharacter): number {
  const dIn = c.fullSpeedStart - c.accelStart;
  const dLin = c.decelStart - c.fullSpeedStart;
  const dOut = c.walkStop - c.decelStart;
  const v = 1 / (dIn / 2 + dLin + dOut / 2);
  if (videoTime <= c.accelStart) return 0;
  if (videoTime <= c.fullSpeedStart) {
    const t = videoTime - c.accelStart;
    return (v * t * t) / (2 * dIn);
  }
  if (videoTime <= c.decelStart) {
    const easeInDist = (v * dIn) / 2;
    return easeInDist + v * (videoTime - c.fullSpeedStart);
  }
  if (videoTime <= c.walkStop) {
    const easeInDist = (v * dIn) / 2;
    const linDist = v * dLin;
    const t = videoTime - c.decelStart;
    return easeInDist + linDist + v * (t - (t * t) / (2 * dOut));
  }
  return 1;
}

function formatToolInput(input: Record<string, unknown>): string {
  if (typeof input.command === 'string') return input.command;
  if (typeof input.file_path === 'string') return input.file_path;
  if (typeof input.pattern === 'string') return input.pattern;
  return Object.keys(input).slice(0, 3).join(', ');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export class WalkerCharacter {
  readonly name: string;
  readonly videoName: string;

  // Walk timing — per-character constants matching lil-agents exactly
  accelStart = 3;
  fullSpeedStart = 3.75;
  decelStart = 8;
  walkStop = 8.5;
  walkAmountRange: [number, number] = [0.4, 0.65];
  yOffset = 0;
  flipXOffset = 0;
  characterColor = '#888';
  positionProgress = 0.5;
  pauseEndTime = 0;

  // Owned BrowserWindows
  win!: BrowserWindow;
  popoverWin: BrowserWindow | null = null;
  bubbleWin: BrowserWindow | null = null;
  bubbleReady = false;

  controller!: CompanionController;
  store!: Store; // set by controller after construction

  // Walk state
  isWalking = false;
  isPaused = true;
  isIdleForPopover = false;
  isManuallyVisible = true;
  isOnboarding = false;
  goingRight = true;
  walkStartTime = 0;
  walkStartPos = 0;
  walkEndPos = 0;
  walkStartPixel = 0;
  walkEndPixel = 0;
  currentTravelDistance = 500;

  // Thinking bubble state
  currentPhrase = '';
  showingCompletion = false;
  completionBubbleExpiry = 0;
  lastPhraseUpdate = 0;
  private lastBubbleText = '';
  private lastBubbleCompletion: boolean | null = null;
  private lastSoundIndex = -1;

  // Environment hide state
  environmentHiddenAt: number | null = null;
  private wasPopoverVisible = false;
  private wasBubbleVisible = false;

  // Session
  session: AgentSession | null = null;
  private currentStreamingText = '';

  // Brain — pending action awaiting user approval
  pendingAction: ActionIntent | null = null;
  telegramCallback: ((text: string) => void) | null = null;

  // Popover readiness — prevents sending IPC before renderer page loads
  private popoverReady = false;
  private pendingPopoverOpen: (() => void) | null = null;

  // Drag state
  isDragging = false;
  dragOffsetX = 0;

  // Position deduplication
  private lastSetX = -9999;
  private lastSetY = -9999;

  // Flip deduplication
  private lastGoingRight: boolean | null = null;

  constructor(videoName: string, name: string) {
    this.videoName = videoName;
    this.name = name;
    this.pauseEndTime = performance.now() / 1000 + 2;
  }

  get provider(): AgentProviderId {
    return (this.store.get(`${this.name}Provider`) as AgentProviderId) ?? 'claude';
  }
  set provider(v: AgentProviderId) {
    this.store.set(`${this.name}Provider`, v);
  }

  get displayName(): string {
    return (this.store.get(`${this.name}DisplayName`) as string) || this.name;
  }
  set displayName(v: string) {
    const trimmed = v.trim();
    if (trimmed && trimmed !== this.name) {
      this.store.set(`${this.name}DisplayName`, trimmed);
    } else {
      this.store.delete(`${this.name}DisplayName`);
    }
  }

  get size(): CharacterSizeId {
    const raw = this.store.get(`${this.name}Size`) as string | undefined;
    if (raw === 'big') return 'large';
    return (raw as CharacterSizeId) ?? 'large';
  }
  set size(v: CharacterSizeId) {
    this.store.set(`${this.name}Size`, v);
    this.resizeWindow();
  }

  get displayHeight(): number { return visualHeight(this.size); }
  get displayWidth(): number { return visualWidth(this.size); }

  // ── Setup ──────────────────────────────────────────────────────────────────

  setup(): void {
    // Restore persisted visibility (default: visible)
    this.isManuallyVisible = (this.store.get(`${this.name}Visible`) as boolean | undefined) ?? true;

    // Restore persisted position progress (default: current value set by controller)
    const storedProgress = this.store.get(`${this.name}PosProgress`) as number | undefined;
    if (typeof storedProgress === 'number' && storedProgress >= 0 && storedProgress <= 1) {
      this.positionProgress = storedProgress;
    }

    const { w, h } = windowSize(this.size);
    const pos = defaultPosition(w, h, this.positionProgress > 0.5 ? 'right' : 'left');

    this.win = new BrowserWindow({
      width: w,
      height: h,
      x: pos.x,
      y: pos.y,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      focusable: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'character.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    this.win.setIgnoreMouseEvents(true, { forward: true });

    if (process.platform !== 'linux') {
      this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
    }

    const videoPath = assetsPath('videos', `${this.videoName}.webm`);
    this.win.loadFile(rendererPath('character/index.html'), {
      query: { video: videoPath, name: this.name },
    });

    this.win.once('ready-to-show', () => {
      if (this.isManuallyVisible) {
        this.win.showInactive();
      }
    });
  }

  private resizeWindow(): void {
    const { w, h } = windowSize(this.size);
    this.win.setSize(w, h);
  }

  resetPosition(): void {
    const { w, h } = windowSize(this.size);
    const side = this.positionProgress > 0.5 ? 'right' : 'left';
    const pos = defaultPosition(w, h, side);
    // Sync positionProgress so the tick loop doesn't snap the character back
    this.positionProgress = side === 'right' ? 0.9 : 0.1;
    this.walkStartPos = this.positionProgress;
    this.walkEndPos = this.positionProgress;
    this.isWalking = false;
    this.isPaused = true;
    this.pauseEndTime = performance.now() / 1000 + 3;
    this.win.setBounds({ x: pos.x, y: pos.y, width: w, height: h });
    this.lastSetX = pos.x;
    this.lastSetY = pos.y;
  }

  // ── Drag-to-reposition ─────────────────────────────────────────────────────

  startDrag(offsetX: number): void {
    this.isDragging = true;
    this.dragOffsetX = offsetX;
    this.isWalking = false;
    this.isPaused = true;
    this.sendToChar('pause');
  }

  endDrag(): void {
    this.isDragging = false;
    this.store.set(`${this.name}PosProgress`, this.positionProgress);
    this.pauseEndTime = performance.now() / 1000 + 3;
  }

  // ── Visibility ─────────────────────────────────────────────────────────────

  setManuallyVisible(visible: boolean): void {
    this.isManuallyVisible = visible;
    this.store.set(`${this.name}Visible`, visible);
    if (visible && !this.environmentHiddenAt) {
      this.win.showInactive();
    } else if (!visible) {
      this.win.hide();
      this.popoverWin?.hide();
      this.bubbleWin?.hide();
      this.sendToChar('pause');
    }
  }

  hideForEnvironment(): void {
    if (this.environmentHiddenAt !== null) return;
    this.environmentHiddenAt = performance.now() / 1000;
    this.wasPopoverVisible = this.popoverWin?.isVisible() ?? false;
    this.wasBubbleVisible = this.bubbleWin?.isVisible() ?? false;
    this.win.hide();
    this.popoverWin?.hide();
    this.bubbleWin?.hide();
    this.sendToChar('pause');
  }

  showForEnvironmentIfNeeded(): void {
    if (this.environmentHiddenAt === null) return;
    const hidden = performance.now() / 1000 - this.environmentHiddenAt;
    this.environmentHiddenAt = null;
    this.walkStartTime += hidden;
    this.pauseEndTime += hidden;
    this.completionBubbleExpiry += hidden;
    this.lastPhraseUpdate += hidden;
    if (!this.isManuallyVisible) return;
    this.win.showInactive();
    if (this.isWalking) this.sendToChar('play');
    if (this.isIdleForPopover && this.wasPopoverVisible) {
      this.updatePopoverPosition();
      this.popoverWin?.showInactive();
    }
    if (this.wasBubbleVisible) {
      this.updateThinkingBubble();
    }
  }

  // ── Click / Popover ────────────────────────────────────────────────────────

  handleClick(): void {
    if (this.isOnboarding) { this.openOnboardingPopover(); return; } // Clicking opens/reopens onboarding
    if (this.isIdleForPopover) this.closePopover();
    else this.openPopover();
  }

  openOnboardingPopover(): void {
    this.showingCompletion = false;
    this.hideBubble();
    this.isIdleForPopover = true;
    this.isWalking = false;
    this.isPaused = true;
    this.sendToChar('pause');
    this.sendToChar('seek-start');

    // Build provider status for the onboarding UI (only main 3)
    const providerStatus = PROVIDERS
      .filter(p => ['claude', 'copilot', 'gemini'].includes(p.id))
      .map(p => ({
        id: p.id,
        label: p.displayName,
        available: isProviderAvailable(p.id),
        installInstructions: p.installInstructions,
      }));

    this.ensurePopover();
    this.sendWhenReady(() => {
      this.popoverWin?.webContents.send('popover:init', {
        internalName: this.name,
        name: this.displayName,
        onboarding: true,
        welcome: 'onboarding-v1',
        provider: this.provider,
        theme: this.resolvedTheme(),
        characterColor: this.characterColor,
        providerStatus,
      });
      this.updatePopoverPosition();
      this.popoverWin?.showInactive();
      this.popoverWin?.focus();
    });
  }

  openPopover(): void {
    for (const sib of this.controller.characters) {
      if (sib !== this && sib.isIdleForPopover) sib.closePopover();
    }
    this.isIdleForPopover = true;
    this.isWalking = false;
    this.isPaused = true;
    this.sendToChar('pause');
    this.sendToChar('seek-start');
    this.showingCompletion = false;
    this.hideBubble();

    if (!this.session) {
      const memory = ENABLE_MEMORY ? loadMemory() : '';
      const sess = createSession(this.provider, buildSystemPrompt(memory));
      this.session = sess;
      this.wireSession(sess);
      sess.start();
    }

    const providerStatus = PROVIDERS
      .filter(p => ['claude', 'copilot', 'gemini', 'codex'].includes(p.id))
      .map(p => ({
        id: p.id,
        label: p.displayName,
        available: isProviderAvailable(p.id),
        installInstructions: p.installInstructions,
      }));

    this.ensurePopover();
    const history = this.session.history.slice();
    this.sendWhenReady(() => {
      if (history.length) {
        this.popoverWin?.webContents.send('popover:replay', history);
      }
      this.popoverWin?.webContents.send('popover:init', {
        internalName: this.name,
        name: this.displayName,
        provider: this.provider,
        theme: this.resolvedTheme(),
        characterColor: this.characterColor,
        role: ROLES[this.name] ?? null,
        providerStatus,
      });
      this.updatePopoverPosition();
      this.popoverWin?.show();
      this.popoverWin?.focus();
    });
  }

  closePopover(): void {
    if (!this.isIdleForPopover) return;
    if (this.isOnboarding) {
      // User dismissed onboarding without completing it.
      // Keep isOnboarding=true so clicking the character reopens it.
      // Do NOT call completeOnboarding() — store key stays unset so next
      // launch triggers onboarding again.
      console.log('[Onboarding] dismissed without completing — will reshow on next click/launch');
      this.popoverWin?.hide();
      this.isIdleForPopover = false;
      this.pauseEndTime = performance.now() / 1000 + 2 + Math.random() * 3;
      return;
    }

    // Save recent conversation to memory (gated for v0.1)
    if (ENABLE_MEMORY && this.session?.history.length) {
      const msgs = this.session.history
        .filter(m => m.role === 'user' || m.role === 'assistant')
        .slice(-6);
      if (msgs.length) {
        const summary = msgs.map(m => `${m.role}: ${m.text.slice(0, 200)}`).join('\n');
        saveSession(this.name, summary);
      }
    }

    this.popoverWin?.hide();
    this.isIdleForPopover = false;

    if (this.showingCompletion) {
      this.completionBubbleExpiry = performance.now() / 1000 + 3;
      this.showBubble(this.currentPhrase, true);
    } else if (this.session?.isBusy) {
      this.currentPhrase = '';
      this.lastPhraseUpdate = 0;
      this.updateThinkingPhrase();
      this.showBubble(this.currentPhrase, false);
    }
    this.pauseEndTime = performance.now() / 1000 + 2 + Math.random() * 3;
  }

  resetSession(): void {
    this.session?.terminate();
    this.session = null;
    this.currentStreamingText = '';
    this.pendingAction = null;
    this.showingCompletion = false;
    this.hideBubble();
    const memory = ENABLE_MEMORY ? loadMemory() : '';
    const sess = createSession(this.provider, buildSystemPrompt(memory));
    this.session = sess;
    this.wireSession(sess);
    sess.start();
    this.popoverWin?.webContents.send('popover:session-reset');
  }

  async askAi(text: string): Promise<string> {
    if (!this.session) {
      const memory = ENABLE_MEMORY ? loadMemory() : '';
      const sess = createSession(this.provider, buildSystemPrompt(memory));
      this.session = sess;
      this.wireSession(sess);
      sess.start();
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: string): void => {
        if (settled) return;
        settled = true;
        this.telegramCallback = null;
        resolve(result);
      };
      const timer = setTimeout(() => finish('(no response — timeout)'), 30000);
      this.telegramCallback = (r) => { clearTimeout(timer); finish(r); };
      this.session!.send(text);
    });
  }

  private wireSession(session: AgentSession): void {
    let turnText = '';
    session.wire({
      onText: (text) => {
        this.currentStreamingText += text;
        turnText += text;
        this.popoverWin?.webContents.send('popover:stream', text);
      },
      onTurnComplete: () => {
        this.popoverWin?.webContents.send('popover:stream-end');
        this.playCompletionSound();
        this.showCompletionBubble();

        // If Claude suggested an ACTION:, show the approval bubble
        const action = parseActionFromResponse(turnText);
        if (action) {
          this.pendingAction = action;
          this.popoverWin?.webContents.send('popover:approval-request', action.description);
        }

        // Deliver response to Telegram if a command is pending
        if (this.telegramCallback) {
          const cb = this.telegramCallback;
          this.telegramCallback = null;
          cb(turnText);
        }

        turnText = '';
      },
      onError: (text) => {
        this.popoverWin?.webContents.send('popover:error', text);
        if (this.telegramCallback) { const cb = this.telegramCallback; this.telegramCallback = null; cb(`Error: ${text}`); }
      },
      onToolUse: (toolName, input) => {
        this.popoverWin?.webContents.send('popover:tool-use', toolName, formatToolInput(input));
      },
      onToolResult: (summary, isError) =>
        this.popoverWin?.webContents.send('popover:tool-result', summary, isError),
      onProcessExit: () => {
        this.popoverWin?.webContents.send('popover:stream-end');
        this.popoverWin?.webContents.send('popover:error', `${this.provider} session ended. Close and reopen to reconnect.`);
        if (this.telegramCallback) { const cb = this.telegramCallback; this.telegramCallback = null; cb('(session ended)'); }
        // Null the session so openPopover() creates a fresh one on next open.
        this.session = null;
      },
    });
  }


  private ensurePopover(): void {
    if (this.popoverWin && !this.popoverWin.isDestroyed()) return;
    this.popoverReady = false;
    this.popoverWin = new BrowserWindow({
      width: 420,
      height: 360,
      show: false,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: true,
      focusable: true,
      webPreferences: {
        preload: path.join(__dirname, '..', 'preload', 'popover.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    if (process.platform !== 'linux') {
      this.popoverWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
    }
    this.popoverWin.loadFile(rendererPath('popover/index.html'));
    // Fire pending open callback once the renderer is ready to receive IPC
    this.popoverWin.webContents.once('did-finish-load', () => {
      this.popoverReady = true;
      if (this.pendingPopoverOpen) {
        this.pendingPopoverOpen();
        this.pendingPopoverOpen = null;
      }
    });
  }

  private sendWhenReady(fn: () => void): void {
    if (this.popoverReady) {
      fn();
    } else {
      this.pendingPopoverOpen = fn;
    }
  }

  resolvedTheme(): PopoverTheme {
    const themeName = this.store.get('selectedThemeName') as string | undefined;
    let t = getTheme(themeName);
    t = withCharacterColor(t, this.characterColor);
    return t;
  }

  updatePopoverPosition(): void {
    if (!this.popoverWin || !this.isIdleForPopover) return;
    const [cx, cy] = this.win.getPosition();
    const [cw] = this.win.getSize();
    const [pw, ph] = this.popoverWin.getSize();
    // Center horizontally over character; float above character window top with 8px gap
    let x = cx + Math.round(cw / 2) - Math.round(pw / 2);
    let y = cy - ph - 8;
    const display = screen.getDisplayMatching(this.win.getBounds());
    const wa = display.workArea;
    x = Math.max(wa.x + 4, Math.min(x, wa.x + wa.width - pw - 4));
    y = Math.max(wa.y + 4, Math.min(y, wa.y + wa.height - ph - 4));
    this.popoverWin.setPosition(Math.round(x), Math.round(y));
  }

  // ── Thinking Bubble ────────────────────────────────────────────────────────

  updateThinkingBubble(): void {
    const now = performance.now() / 1000;

    if (this.showingCompletion) {
      if (now >= this.completionBubbleExpiry) {
        this.showingCompletion = false;
        this.hideBubble();
        return;
      }
      if (!this.isIdleForPopover) this.showBubble(this.currentPhrase, true);
      else this.hideBubble();
      return;
    }

    if (this.session?.isBusy && !this.isIdleForPopover) {
      this.updateThinkingPhrase();
      this.showBubble(this.currentPhrase, false);
    } else if (!this.showingCompletion) {
      this.hideBubble();
    }
  }

  showCompletionBubble(): void {
    this.currentPhrase = COMPLETION_PHRASES[Math.floor(Math.random() * COMPLETION_PHRASES.length)]!;
    this.showingCompletion = true;
    // When popover is open keep showingCompletion alive until the user closes it
    this.completionBubbleExpiry = performance.now() / 1000 + (this.isIdleForPopover ? 9999 : 3);
    if (!this.isIdleForPopover) this.showBubble(this.currentPhrase, true);
  }

  private updateThinkingPhrase(): void {
    const now = performance.now() / 1000;
    if (!this.currentPhrase || now - this.lastPhraseUpdate > 3 + Math.random() * 2) {
      let next = THINKING_PHRASES[Math.floor(Math.random() * THINKING_PHRASES.length)]!;
      while (next === this.currentPhrase && THINKING_PHRASES.length > 1) {
        next = THINKING_PHRASES[Math.floor(Math.random() * THINKING_PHRASES.length)]!;
      }
      this.currentPhrase = next;
      this.lastPhraseUpdate = now;
    }
  }

  showBubble(text: string, isCompletion: boolean): void {
    // Only update if content actually changed — avoids expensive JS execution every tick
    if (text === this.lastBubbleText && isCompletion === this.lastBubbleCompletion) {
      // Content unchanged — just reposition
      this.repositionBubble();
      if (this.bubbleWin && !this.bubbleWin.isVisible()) {
        this.bubbleWin.showInactive();
      }
      return;
    }
    this.lastBubbleText = text;
    this.lastBubbleCompletion = isCompletion;

    const t = this.resolvedTheme();
    const charCount = text.length;
    const bubbleW = Math.max(Math.ceil(charCount * (t.bubbleFontSize * 0.58) + 32), 56);
    const bubbleH = 28;

    if (!this.bubbleWin || this.bubbleWin.isDestroyed()) {
      this.bubbleWin = new BrowserWindow({
        width: bubbleW,
        height: bubbleH,
        show: false,
        frame: false,
        transparent: true,
        alwaysOnTop: true,
        resizable: false,
        skipTaskbar: true,
        hasShadow: true,
        focusable: false,
        webPreferences: { nodeIntegration: false, contextIsolation: true },
      });
      if (process.platform !== 'linux') {
        this.bubbleWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      }
      // Load a minimal HTML page once; update content via executeJavaScript
      const border = isCompletion ? t.bubbleCompletionBorder : t.bubbleBorder;
      const color = isCompletion ? t.bubbleCompletionText : t.bubbleText;
      const html = this.bubbleHtml(text, bubbleW, bubbleH, t.bubbleBg, border, color, t.bubbleFontSize, t.bubbleFontFamily, t.bubbleCornerRadius);
      this.bubbleWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      this.bubbleWin.once('ready-to-show', () => {
        this.repositionBubble();
        this.bubbleWin?.showInactive();
      });
      return;
    }

    // Window exists — update content without reloading URL
    const border = isCompletion ? t.bubbleCompletionBorder : t.bubbleBorder;
    const color = isCompletion ? t.bubbleCompletionText : t.bubbleText;
    this.bubbleWin.setSize(bubbleW, bubbleH);
    this.repositionBubble();
    this.bubbleWin.webContents
      .executeJavaScript(
        `document.querySelector('.b').textContent=${JSON.stringify(text)};` +
        `document.querySelector('.b').style.borderColor=${JSON.stringify(border)};` +
        `document.querySelector('.b').style.color=${JSON.stringify(color)};`
      )
      .catch(() => {});
    if (!this.bubbleWin.isVisible()) {
      this.bubbleWin.showInactive();
    }
  }

  private repositionBubble(): void {
    if (!this.bubbleWin || this.bubbleWin.isDestroyed()) return;
    const [cx, cy] = this.win.getPosition();
    const [, ch] = this.win.getSize();
    const [bw, bh] = this.bubbleWin.getSize();
    const bx = Math.round(cx + this.displayWidth / 2 - bw / 2);
    const by = Math.round(cy + ch * 0.12 - bh);
    if (!Number.isFinite(bx) || !Number.isFinite(by)) return;
    this.bubbleWin.setPosition(bx, by);
  }

  private bubbleHtml(
    text: string, w: number, h: number,
    bg: string, border: string, color: string,
    fontSize: number, fontFamily: string, radius: number
  ): string {
    return [
      '<!DOCTYPE html><html><head><meta charset="UTF-8"><style>',
      '*{margin:0;padding:0;box-sizing:border-box}',
      'html,body{width:100%;height:100%;overflow:hidden;background:transparent}',
      `.b{width:100%;height:100%;display:flex;align-items:center;justify-content:center;`,
      `background:${bg};border:1.5px solid ${border};border-radius:${radius}px;`,
      `font:${fontSize}px ${fontFamily};font-weight:500;color:${color};`,
      `padding:0 14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`,
      '</style></head><body>',
      `<div class="b">${escapeHtml(text)}</div>`,
      '</body></html>',
    ].join('');
  }

  hideBubble(): void {
    if (this.bubbleWin?.isVisible()) {
      this.bubbleWin.hide();
    }
    this.lastBubbleText = '';
    this.lastBubbleCompletion = null;
  }

  // ── Sound ──────────────────────────────────────────────────────────────────

  playCompletionSound(): void {
    if (this.store.get('soundsEnabled') === false) return;
    let idx: number;
    do {
      idx = Math.floor(Math.random() * COMPLETION_SOUNDS.length);
    } while (idx === this.lastSoundIndex && COMPLETION_SOUNDS.length > 1);
    this.lastSoundIndex = idx;

    const [name, ext] = COMPLETION_SOUNDS[idx]!;
    const soundPath = assetsPath('sounds', `${name}.${ext}`).replace(/\\/g, '/');
    const filePrefix = soundPath.startsWith('/') ? 'file://' : 'file:///';
    this.win.webContents
      .executeJavaScript(`new Audio('${filePrefix}${soundPath}').play().catch(()=>{})`)
      .catch(() => {});
  }

  // ── Walking ────────────────────────────────────────────────────────────────

  startWalk(): void {
    this.isPaused = false;
    this.isWalking = true;
    this.walkStartTime = performance.now() / 1000;

    if (this.positionProgress > 0.85) this.goingRight = false;
    else if (this.positionProgress < 0.15) this.goingRight = true;
    else this.goingRight = Math.random() < 0.5;

    this.walkStartPos = this.positionProgress;
    const refW = 500;
    const walkPixels =
      (this.walkAmountRange[0] + Math.random() * (this.walkAmountRange[1] - this.walkAmountRange[0])) * refW;
    const walkAmount = this.currentTravelDistance > 0 ? walkPixels / this.currentTravelDistance : 0.3;
    this.walkEndPos = this.goingRight
      ? Math.min(this.walkStartPos + walkAmount, 1)
      : Math.max(this.walkStartPos - walkAmount, 0);

    this.walkStartPixel = this.walkStartPos * this.currentTravelDistance;
    this.walkEndPixel = this.walkEndPos * this.currentTravelDistance;

    // Sibling separation
    const minSep = 0.12;
    for (const sib of this.controller.characters) {
      if (sib === this) continue;
      const sibPos = sib.positionProgress;
      if (Math.abs(this.walkEndPos - sibPos) < minSep) {
        this.walkEndPos = this.goingRight
          ? Math.max(this.walkStartPos, sibPos - minSep)
          : Math.min(this.walkStartPos, sibPos + minSep);
      }
    }

    this.sendFlipIfChanged();
    this.sendToChar('play');
    this.sendToChar('seek-start');
  }

  enterPause(): void {
    this.isWalking = false;
    this.isPaused = true;
    this.sendToChar('pause');
    this.sendToChar('seek-start');
    this.pauseEndTime = performance.now() / 1000 + 5 + Math.random() * 7;
  }

  private sendFlipIfChanged(): void {
    if (this.goingRight !== this.lastGoingRight) {
      this.lastGoingRight = this.goingRight;
      this.win.webContents.send('char:set-flip', this.goingRight);
    }
  }

  private sendToChar(cmd: 'play' | 'pause' | 'seek-start'): void {
    if (!this.win.isDestroyed()) {
      this.win.webContents.send(`char:${cmd}`);
    }
  }

  // ── Frame Update ───────────────────────────────────────────────────────────

  update(dock: DockArea): void {
    this.currentTravelDistance = Math.max(dock.dockWidth - this.displayWidth, 0);
    const now = performance.now() / 1000;

    // ── Drag override — follow cursor ─────────────────────────────────────
    if (this.isDragging) {
      const cursor = screen.getCursorScreenPoint();
      const travel = this.currentTravelDistance;
      if (travel > 0) {
        const winLeft = cursor.x - this.dragOffsetX;
        this.positionProgress = Math.max(0, Math.min(1, (winLeft - dock.dockX) / travel));
      }
      this.setPosition(dock);
      return;
    }

    if (this.isIdleForPopover) {
      this.setPosition(dock);
      this.updatePopoverPosition();
      this.updateThinkingBubble();
      return;
    }

    if (this.isPaused) {
      if (now >= this.pauseEndTime) this.startWalk();
      else { this.setPosition(dock); return; }
    }

    if (this.isWalking) {
      const elapsed = now - this.walkStartTime;
      const videoTime = Math.min(elapsed, VIDEO_DURATION);
      const walkNorm = elapsed >= VIDEO_DURATION ? 1 : movementPosition(videoTime, this);
      const currentPixel = this.walkStartPixel + (this.walkEndPixel - this.walkStartPixel) * walkNorm;
      if (this.currentTravelDistance > 0) {
        this.positionProgress = Math.min(Math.max(currentPixel / this.currentTravelDistance, 0), 1);
      }
      if (elapsed >= VIDEO_DURATION) {
        this.walkEndPos = this.positionProgress;
        this.enterPause();
        return;
      }
      this.setPosition(dock);
    }

    this.updateThinkingBubble();
  }

  private setPosition(dock: DockArea): void {
    const travel = this.currentTravelDistance;
    const flipComp = this.goingRight ? 0 : this.flipXOffset;
    const x = Math.round(dock.dockX + travel * this.positionProgress + flipComp);
    const h = Math.round(this.displayHeight);
    const w = Math.round(this.displayWidth);
    const y = Math.round(dock.dockTopY - h + h * 0.15 + this.yOffset);

    // Validate position — if outside screen, reset to default
    const display = screen.getDisplayMatching(this.win.getBounds());
    const wa = display.workArea;
    if (x < wa.x - this.displayWidth || x > wa.x + wa.width + this.displayWidth ||
        y < wa.y - this.displayHeight || y > wa.y + wa.height + this.displayHeight * 2) {
      const pos = defaultPosition(w, h, this.positionProgress > 0.5 ? 'right' : 'left');
      // setBounds enforces size atomically with position, preventing DWM surface expansion
      this.win.setBounds({ x: pos.x, y: pos.y, width: w, height: h });
      this.lastSetX = pos.x;
      this.lastSetY = pos.y;
      return;
    }

    // Deduplicate — only call setBounds when pixel position changed
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x !== this.lastSetX || y !== this.lastSetY) {
      this.win.setBounds({ x, y, width: w, height: h });
      this.lastSetX = x;
      this.lastSetY = y;
    }

    this.sendFlipIfChanged();
  }
}
