import { ipcMain, screen, BrowserWindow, clipboard } from 'electron';
import Store from 'electron-store';
import { WalkerCharacter } from './walker-character';
import { computeDockArea, shouldShowOnDisplay, pickDisplay } from './dock-geometry';
import { detectAvailableProviders, firstAvailableProvider } from '../shared/providers';
import type { AgentProviderId } from '../shared/types';

const ONBOARDING_KEY = 'hasCompletedOnboarding';

export class CompanionController {
  characters: WalkerCharacter[] = [];
  pinnedScreenIndex = -1;
  private tickTimer: NodeJS.Timeout | null = null;
  private isHiddenForEnvironment = false;
  private store = new Store();

  async start(): Promise<void> {
    await detectAvailableProviders();

    const bruce = new WalkerCharacter('walk-bruce-01', 'Bruce');
    const jazz = new WalkerCharacter('walk-jazz-01', 'Jazz');
    bruce.store = this.store;
    jazz.store = this.store;

    if (!this.store.get(ONBOARDING_KEY)) {
      const first = firstAvailableProvider();
      bruce.provider = first;
      jazz.provider = first;
    }

    bruce.accelStart = 3;
    bruce.fullSpeedStart = 3.75;
    bruce.decelStart = 8;
    bruce.walkStop = 8.5;
    bruce.walkAmountRange = [0.4, 0.65];
    bruce.yOffset = -3;
    bruce.flipXOffset = 0;
    bruce.characterColor = 'rgb(102, 184, 140)';
    bruce.positionProgress = 0.3;
    bruce.pauseEndTime = performance.now() / 1000 + (0.5 + Math.random() * 1.5);

    jazz.accelStart = 3.9;
    jazz.fullSpeedStart = 4.5;
    jazz.decelStart = 8;
    jazz.walkStop = 8.75;
    jazz.walkAmountRange = [0.35, 0.6];
    jazz.yOffset = -7;
    jazz.flipXOffset = -9;
    jazz.characterColor = 'rgb(255, 102, 0)';
    jazz.positionProgress = 0.7;
    jazz.pauseEndTime = performance.now() / 1000 + (8 + Math.random() * 6);

    bruce.setup();
    jazz.setup();
    this.characters = [bruce, jazz];
    for (const c of this.characters) c.controller = this;

    this.registerIpc();
    this.startTick();

    if (!this.store.get(ONBOARDING_KEY)) {
      this.triggerOnboarding();
    }
  }

  private registerIpc(): void {
    ipcMain.on('char:click', (_e, name: string) => {
      this.characters.find((c) => c.name === name)?.handleClick();
    });

    // Click-through toggling: renderer reports whether mouse is over opaque area
    ipcMain.on('char:ignore-mouse', (e, ignore: boolean) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
    });

    ipcMain.on('popover:close', (_e, name: string) => {
      this.characters.find((c) => c.name === name)?.closePopover();
    });

    ipcMain.on('clipboard:write', (_e, text: string) => {
      clipboard.writeText(text);
    });

    for (const char of this.characters) {
      ipcMain.on(`popover:send:${char.name}`, (_e, text: string) => char.session?.send(text));
      ipcMain.on(`popover:slash:${char.name}`, (_e, cmd: string) => {
        if (cmd === '/clear') char.resetSession();
      });
      ipcMain.on(`popover:refresh:${char.name}`, () => char.resetSession());
      ipcMain.on(`popover:provider-switch:${char.name}`, (_e, id: AgentProviderId) => {
        if (id === char.provider) return;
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
    }
  }

  private triggerOnboarding(): void {
    const bruce = this.characters[0];
    if (!bruce) return;
    bruce.isOnboarding = true;
    setTimeout(() => {
      bruce.currentPhrase = 'hi!';
      bruce.showingCompletion = true;
      bruce.completionBubbleExpiry = performance.now() / 1000 + 600;
      bruce.showBubble('hi!', true);
      bruce.playCompletionSound();
    }, 2000);
  }

  completeOnboarding(): void {
    this.store.set(ONBOARDING_KEY, true);
    for (const c of this.characters) c.isOnboarding = false;
  }

  private startTick(): void {
    this.tickTimer = setInterval(() => this.tick(), 1000 / 60);
    screen.on('display-metrics-changed', () => this.tick());
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    for (const c of this.characters) c.session?.terminate();
  }

  tick(): void {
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
}
