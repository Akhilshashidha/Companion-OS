import { ipcMain, screen, BrowserWindow, clipboard, globalShortcut } from 'electron';
import { spawn } from 'child_process';
import path from 'path';
import Store from 'electron-store';
import { WalkerCharacter } from './walker-character';
import { computeDockArea, shouldShowOnDisplay, pickDisplay } from './dock-geometry';
import { detectAvailableProviders, firstAvailableProvider } from '../shared/providers';
import { registerHubIpc } from './hub';
import type { AgentProviderId } from '../shared/types';
import { detectIntent, executeAction, isActionAllowed, isSafeAction, ACTIONS, DESCRIPTIONS, type ActionIntent } from '../brain/actions';
import { TelegramBridge } from '../brain/telegram-bridge';
import { processEnvironment } from './shell-environment';
import { VoiceEngine } from '../brain/voice-engine';
import { capture } from './posthog';

// ── v0.1 Feature flags ────────────────────────────────────────────────────────
const ENABLE_VOICE = false; // Voice system gated for v0.1

const ONBOARDING_KEY = 'hasCompletedOnboarding';

export class CompanionController {
  characters: WalkerCharacter[] = [];
  pinnedScreenIndex = -1;
  readonly store = new Store();
  telegram: TelegramBridge | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private isHiddenForEnvironment = false;
  private voiceEngine: VoiceEngine | null = null;
  private claudeBinary: string | null = null;
  private idleSkip = 0;

  async start(): Promise<void> {
    await detectAvailableProviders();

    const sunny = new WalkerCharacter('walk-bruce-01', 'Sunny');
    const sinnu = new WalkerCharacter('walk-jazz-01', 'Sinnu');
    sunny.store = this.store;
    sinnu.store = this.store;

    if (!this.store.get(ONBOARDING_KEY)) {
      const first = firstAvailableProvider();
      sunny.provider = first;
      sinnu.provider = first;
    }

    sunny.accelStart = 3;
    sunny.fullSpeedStart = 3.75;
    sunny.decelStart = 8;
    sunny.walkStop = 8.5;
    sunny.walkAmountRange = [0.4, 0.65];
    sunny.yOffset = -3;
    sunny.flipXOffset = 0;
    sunny.characterColor = 'rgb(102, 184, 140)';
    sunny.positionProgress = 0.3;
    sunny.pauseEndTime = performance.now() / 1000 + (0.5 + Math.random() * 1.5);

    sinnu.accelStart = 3.9;
    sinnu.fullSpeedStart = 4.5;
    sinnu.decelStart = 8;
    sinnu.walkStop = 8.75;
    sinnu.walkAmountRange = [0.35, 0.6];
    sinnu.yOffset = -7;
    sinnu.flipXOffset = -9;
    sinnu.characterColor = 'rgb(255, 102, 0)';
    sinnu.positionProgress = 0.7;
    sinnu.pauseEndTime = performance.now() / 1000 + (8 + Math.random() * 6);

    sunny.setup();
    sinnu.setup();
    this.characters = [sunny, sinnu];
    for (const c of this.characters) c.controller = this;

    this.telegram = new TelegramBridge({
      store: this.store,
      onAiCommand: (charName, text) => {
        const char = this.characters.find(c => c.name === charName) ?? this.characters[0];
        if (!char) return Promise.resolve('(no character available)');
        return char.askAi(text);
      },
    });
    this.telegram.start();

    this.registerIpc();
    registerHubIpc(this);
    this.startTick();
    if (ENABLE_VOICE) this.startVoiceEngine();

    if (!this.store.get(ONBOARDING_KEY)) {
      console.log('[Onboarding] first launch detected — showing onboarding');
      this.triggerOnboarding();
    } else {
      console.log('[Onboarding] completed=true — skipping onboarding');
    }
  }

  private registerIpc(): void {
    ipcMain.on('char:click', (_e, name: string) => {
      const char = this.characters.find((c) => c.name === name);
      if (char && !char.isIdleForPopover) {
        capture('popover_opened', { agent_name: char.name, provider: char.provider });
      }
      char?.handleClick();
    });

    ipcMain.on('char:ignore-mouse', (e, ignore: boolean) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
    });

    ipcMain.on('char:drag-start', (_e, name: string, offsetX: number) => {
      this.characters.find((c) => c.name === name)?.startDrag(offsetX);
    });

    ipcMain.on('char:drag-end', (_e, name: string) => {
      const char = this.characters.find((c) => c.name === name);
      if (char) capture('agent_dragged', { agent_name: char.name, provider: char.provider });
      char?.endDrag();
    });

    ipcMain.on('popover:close', (_e, name: string) => {
      this.characters.find((c) => c.name === name)?.closePopover();
    });

    ipcMain.on('clipboard:write', (_e, text: string) => {
      clipboard.writeText(text);
    });

    for (const char of this.characters) {
      ipcMain.on(`popover:send:${char.name}`, (_e, text: string) => {
        const intent = detectIntent(text);
        if (intent && isActionAllowed(char.name, intent.action)) {
          if (isSafeAction(intent.action)) {
            capture('command_used', { command_name: intent.action, agent_name: char.name, provider: char.provider });
            executeAction(intent);
            char.playCompletionSound();
            char.popoverWin?.webContents.send('popover:action-done', intent.description);
          } else {
            char.pendingAction = intent;
            char.popoverWin?.webContents.send('popover:approval-request', intent.description);
          }
          return;
        }
        capture('message_sent', { agent_name: char.name, provider: char.provider });
        char.session?.send(text);
      });

      ipcMain.on(`popover:approval-response:${char.name}`, (_e, approved: boolean) => {
        const action = char.pendingAction;
        char.pendingAction = null;
        if (!approved || !action) return;
        executeAction(action);
        char.playCompletionSound();
        char.popoverWin?.webContents.send('popover:action-done', action.description);
      });

      ipcMain.on(`popover:slash:${char.name}`, (_e, cmd: string) => {
        capture('command_used', { command_name: cmd, agent_name: char.name });
        if (cmd === '/clear') char.resetSession();
      });
      ipcMain.on(`popover:refresh:${char.name}`, () => char.resetSession());

      ipcMain.on(`popover:provider-switch:${char.name}`, (_e, id: AgentProviderId) => {
        if (id === char.provider) return;
        capture('provider_selected', { agent_name: char.name, provider: id });
        char.provider = id;
        char.session?.terminate();
        char.session = null;
        if (char.popoverWin) {
          char.popoverWin.close();
          char.popoverWin = null;
        }
        char.openPopover();
      });

      ipcMain.on(`popover:request-provider-menu:${char.name}`, () => {
        // Provider switching is handled inline in the renderer's own dropdown
      });

      // ── Onboarding ─────────────────────────────────────────────────────────
      ipcMain.on(`popover:onboarding-done:${char.name}`, (_e, id: AgentProviderId) => {
        capture('onboarding_completed', { provider: id });
        for (const c of this.characters) c.provider = id;
        char.isOnboarding = false;   // clear flag before close so normal path runs
        this.completeOnboarding();   // persist to store
        char.closePopover();
      });

      // ── Provider install ────────────────────────────────────────────────────
      ipcMain.on(`popover:install-provider:${char.name}`, (_e, id: AgentProviderId) => {
        void this.runInstall(id, char);
      });

      // ── Theme switching from popover ────────────────────────────────────────
      ipcMain.on(`popover:set-theme:${char.name}`, (_e, name: string) => {
        this.setTheme(name);
      });
    }
  }

  private async runInstall(id: AgentProviderId, char: WalkerCharacter): Promise<void> {
    const installCmds: Partial<Record<AgentProviderId, string[]>> = {
      claude: ['npm', 'install', '-g', '@anthropic-ai/claude-code'],
      copilot: ['npm', 'install', '-g', '@github/copilot-cli'],
      gemini: ['npm', 'install', '-g', '@google/gemini-cli'],
      codex: ['npm', 'install', '-g', '@openai/codex'],
      opencode: ['npm', 'install', '-g', 'opencode'],
    };

    const cmdArgs = installCmds[id];
    if (!cmdArgs) {
      char.popoverWin?.webContents.send('popover:install-progress', {
        id, status: 'error', message: 'No automatic installer for this provider.',
      });
      return;
    }

    char.popoverWin?.webContents.send('popover:install-progress', { id, status: 'installing' });

    const proc = spawn(cmdArgs[0], cmdArgs.slice(1), {
      env: processEnvironment(),
      shell: process.platform === 'win32',
    });

    proc.on('close', async (code) => {
      if (code === 0) {
        await detectAvailableProviders();
        char.popoverWin?.webContents.send('popover:install-progress', { id, status: 'done' });
      } else {
        char.popoverWin?.webContents.send('popover:install-progress', {
          id, status: 'error', message: 'Installation failed — try the manual steps below.',
        });
      }
    });

    proc.on('error', () => {
      char.popoverWin?.webContents.send('popover:install-progress', {
        id, status: 'error', message: 'Could not run installer. Try the manual steps below.',
      });
    });
  }

  private triggerOnboarding(): void {
    const sunny = this.characters[0];
    if (!sunny) return;
    sunny.isOnboarding = true;
    capture('onboarding_started');
    console.log('[Onboarding] onboarding shown');
    // Auto-open onboarding popover after a short delay so characters have time to appear
    setTimeout(() => {
      sunny.openOnboardingPopover();
    }, 1500);
  }

  completeOnboarding(): void {
    this.store.set(ONBOARDING_KEY, true);
    console.log('[Onboarding] completed=true — persisted to store');
    for (const c of this.characters) c.isOnboarding = false;
  }

  resetOnboarding(): void {
    this.store.delete(ONBOARDING_KEY);
    const sunny = this.characters[0];
    if (!sunny) return;
    // Hard close any open popover before reopening
    if (sunny.popoverWin && !sunny.popoverWin.isDestroyed()) {
      sunny.popoverWin.close();
      sunny.popoverWin = null;
    }
    sunny.isIdleForPopover = false;
    sunny.isOnboarding = true;
    setTimeout(() => sunny.openOnboardingPopover(), 120);
  }

  private startTick(): void {
    this.tickTimer = setInterval(() => this.tick(), 1000 / 60);
    screen.on('display-metrics-changed', () => this.tick());
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    this.telegram?.stop();
    globalShortcut.unregisterAll();
    this.voiceEngine?.stop();
    for (const c of this.characters) c.session?.terminate();
  }

  // ── Always-on voice engine (disabled in v0.1 via ENABLE_VOICE flag) ──────────

  private startVoiceEngine(): void {
    if (!ENABLE_VOICE) return;

    this.voiceEngine = new VoiceEngine({
      onWakeWord: (charName) => {
        const char = this.characters.find(c => c.name === charName);
        if (char) char.showBubble('👂 Listening...', false);
      },
      onCommand: (charName, text) => {
        const char = this.characters.find(c => c.name === charName) ?? this.characters[0];
        if (!char) return;
        char.hideBubble();
        void this.processVoiceCommand(char, text);
      },
      onTimeout: (charName) => {
        const char = this.characters.find(c => c.name === charName);
        char?.hideBubble();
      },
      onNotAvailable: () => {
        console.log('[controller] voice engine unavailable');
      },
    });

    this.voiceEngine.start();

    // Ctrl+Space: force command mode for Sunny
    const registered = globalShortcut.register('Control+Space', () => {
      const char = this.characters[0];
      if (char) char.showBubble('👂 Listening...', false);
      this.voiceEngine?.forceListen(char?.name ?? 'Sunny');
    });
    console.log('[controller] Ctrl+Space registered:', registered);
  }

  private async processVoiceCommand(char: WalkerCharacter, text: string): Promise<void> {
    let intent = detectIntent(text);
    if (!intent) intent = await this.parseNaturalLanguage(text);

    if (intent && isActionAllowed(char.name, intent.action)) {
      char.pendingAction = intent;
      if (!char.isIdleForPopover) char.openPopover();
      setTimeout(() => {
        char.popoverWin?.webContents.send('popover:approval-request', intent!.description);
      }, 600);
      return;
    }

    if (!char.isIdleForPopover) char.openPopover();
    setTimeout(() => { char.session?.send(text); }, 600);
  }

  private async parseNaturalLanguage(text: string): Promise<ActionIntent | null> {
    const actionList = Object.keys(ACTIONS).join(', ');
    const systemPrompt = 'You are a JSON-only computer action parser. Output ONLY a JSON object — no other text.';
    const userContent = `If this is a computer action command, return: {"action":"action_name","args":["arg"]}\nIf not, return: {"action":"chat","args":[]}\nAvailable actions: ${actionList}\nCommand: ${text}`;
    const stdinPayload = JSON.stringify({
      type: 'user',
      message: { role: 'user', content: userContent },
    });

    return new Promise((resolve) => {
      let out = '';
      const proc = spawn('claude', [
        '-p',
        '--output-format', 'stream-json',
        '--input-format', 'stream-json',
        '--verbose',
        '--dangerously-skip-permissions',
        '--system-prompt', systemPrompt,
      ], {
        env: processEnvironment(),
        shell: process.platform === 'win32',
        stdio: ['pipe', 'pipe', 'ignore'],
        timeout: 15000,
      });
      proc.stdout.on('data', (d: Buffer) => { out += d.toString(); });
      proc.on('close', () => {
        try {
          for (const line of out.split('\n')) {
            if (!line.includes('"type":"result"') && !line.includes('"type":"assistant"')) continue;
            try {
              const obj = JSON.parse(line);
              const resultText: string =
                obj.result ||
                obj.message?.content?.find((b: { type: string }) => b.type === 'text')?.text ||
                '';
              if (!resultText) continue;
              const m = resultText.match(/\{[\s\S]*?\}/);
              if (!m) continue;
              const parsed = JSON.parse(m[0]) as { action: string; args?: string[] };
              if (!parsed.action || parsed.action === 'chat' || !ACTIONS[parsed.action]) { resolve(null); return; }
              const args = Array.isArray(parsed.args) ? parsed.args.filter(Boolean) : [];
              resolve({
                action: parsed.action,
                args,
                description: DESCRIPTIONS[parsed.action]?.(...args) ?? parsed.action,
              });
              return;
            } catch { continue; }
          }
          resolve(null);
        } catch { resolve(null); }
      });
      proc.on('error', () => resolve(null));
      try {
        proc.stdin.write(stdinPayload + '\n');
        proc.stdin.end();
      } catch { resolve(null); }
    });
  }

  tick(): void {
    // Adaptive throttle: skip 5 of every 6 ticks (~10fps) when fully idle.
    // Walking, open popover, or busy session all reset to full 60fps.
    const anyActive = this.characters.some(
      (c) => c.isWalking || c.isIdleForPopover || (c.session?.isBusy ?? false) || c.showingCompletion
    );
    if (!anyActive) {
      if (++this.idleSkip % 6 !== 0) return;
    } else {
      this.idleSkip = 0;
    }

    const display = pickDisplay(this.pinnedScreenIndex);
    if (!shouldShowOnDisplay(display) && this.pinnedScreenIndex < 0) {
      if (!this.isHiddenForEnvironment) {
        this.isHiddenForEnvironment = true;
        for (const c of this.characters) c.hideForEnvironment();
      }
      return;
    }
    if (this.isHiddenForEnvironment) {
      this.isHiddenForEnvironment = false;
      for (const c of this.characters) c.showForEnvironmentIfNeeded();
    }

    const dock = computeDockArea(this.pinnedScreenIndex);
    const active = this.characters.filter((c) => c.isManuallyVisible && !c.environmentHiddenAt);
    const now = performance.now() / 1000;
    const anyWalking = active.some((c) => c.isWalking);
    for (const char of active) {
      if (char.isIdleForPopover) continue;
      if (char.isPaused && now >= char.pauseEndTime && anyWalking) {
        char.pauseEndTime = now + (5 + Math.random() * 5);
      }
    }
    for (const char of active) char.update(dock);
    const sorted = [...active].sort((a, b) => a.positionProgress - b.positionProgress);
    sorted.forEach((char, i) => {
      char.win.setAlwaysOnTop(true, 'screen-saver', i);
    });
  }

  setProviderAll(id: AgentProviderId): void {
    for (const c of this.characters) {
      if (c.provider === id) continue;
      c.provider = id;
      c.session?.terminate();
      c.session = null;
      c.popoverWin?.close();
      c.popoverWin = null;
      c.hideBubble();
    }
  }

  setSizeAll(size: import('../shared/types').CharacterSizeId): void {
    for (const c of this.characters) c.size = size;
  }

  setTheme(name: string): void {
    this.store.set('selectedThemeName', name);
    for (const c of this.characters) {
      const wasOpen = c.isIdleForPopover;
      if (c.popoverWin) {
        c.popoverWin.close();
        c.popoverWin = null;
      }
      if (wasOpen) c.openPopover();
    }
  }

  toggleCharacter(index: number): boolean {
    const c = this.characters[index];
    if (!c) return false;
    c.setManuallyVisible(!c.isManuallyVisible);
    return c.isManuallyVisible;
  }

  hideAll(): void {
    for (const c of this.characters) c.setManuallyVisible(false);
  }

  showAll(): void {
    for (const c of this.characters) c.setManuallyVisible(true);
  }

  resetCharacterPosition(name: string): void {
    this.characters.find((c) => c.name === name)?.resetPosition();
  }
}
