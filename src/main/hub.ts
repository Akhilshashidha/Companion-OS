import { BrowserWindow, ipcMain, app, dialog, Menu } from 'electron';
import path from 'path';
import type { CompanionController } from './controller';
import { THEMES } from '../shared/themes';
import { PROVIDERS } from '../shared/provider-meta';
import { rendererPath } from './paths';
import type { AgentProviderId } from '../shared/types';
import type { CharacterSizeId } from './scale-manager';
import { ROLES } from '../shared/roles';
import { capture } from './posthog';

let hubWin: BrowserWindow | null = null;

export function openHub(controller: CompanionController): void {
  if (hubWin && !hubWin.isDestroyed()) {
    hubWin.show();
    hubWin.focus();
    capture('hub_opened');
    return;
  }

  hubWin = new BrowserWindow({
    width: 460,
    height: 580,
    show: false,
    frame: false,
    center: true,
    resizable: false,
    skipTaskbar: false,
    backgroundColor: '#000000',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'hub.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  hubWin.loadFile(rendererPath('hub/index.html'));

  hubWin.once('ready-to-show', () => {
    hubWin?.show();
    hubWin?.focus();
    capture('hub_opened');
  });

  // Minimize to tray on close (Discord/Slack behavior) instead of destroying
  hubWin.on('close', (e) => {
    if (!(app as unknown as { isQuitting?: boolean }).isQuitting) {
      e.preventDefault();
      hubWin?.hide();
    }
  });
}

export function registerHubIpc(controller: CompanionController): void {
  // ── Two-way: renderer invokes to get state ──────────────────────────────
  ipcMain.handle('hub:get-state', () => buildHubState(controller));

  // ── Two-way: actions that need a result or confirmation ─────────────────
  ipcMain.handle('hub:action', async (_e, name: string, action: string) => {
    if (action === 'remove') {
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        buttons: ['Remove', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Remove Companion',
        message: `Remove ${name} from desktop?`,
        detail: 'They will be hidden. You can restore them from the tray or Companion Hub.',
      });
      if (response !== 0) return { ok: false };
      const char = controller.characters.find((c) => c.name === name);
      if (char) char.setManuallyVisible(false);
      return { ok: true };
    }
    if (action === 'reset-position') {
      controller.resetCharacterPosition(name);
      return { ok: true };
    }
    return { ok: false };
  });

  // ── Fire-and-forget: global settings ────────────────────────────────────
  ipcMain.on('hub:set-global', (_e, key: string, value: unknown) => {
    switch (key) {
      case 'launchOnStartup':
        app.setLoginItemSettings({ openAtLogin: value as boolean });
        break;
      case 'theme':
        controller.setTheme(value as string);
        hubWin?.webContents.send('hub:theme-changed', value);
        break;
      case 'soundsEnabled':
        controller.store.set('soundsEnabled', value);
        break;
      // notificationsEnabled and autoUpdate removed for v0.1 (not implemented)
    }
  });

  // ── Fire-and-forget: per-character settings ──────────────────────────────
  ipcMain.on('hub:set-character', (_e, name: string, key: string, value: unknown) => {
    const char = controller.characters.find((c) => c.name === name);
    if (!char) return;
    switch (key) {
      case 'displayName':
        char.displayName = value as string;
        break;
      case 'provider': {
        const pid = value as AgentProviderId;
        if (pid === char.provider) break;
        char.provider = pid;
        char.session?.terminate();
        char.session = null;
        if (char.popoverWin && !char.popoverWin.isDestroyed()) {
          char.popoverWin.close();
          char.popoverWin = null;
        }
        break;
      }
      case 'size':
        char.size = value as CharacterSizeId;
        break;
      case 'visible':
        char.setManuallyVisible(value as boolean);
        break;
    }
  });

  ipcMain.on('hub:close', () => {
    hubWin?.close();
  });

  // ── Telegram settings ────────────────────────────────────────────────────
  ipcMain.handle('hub:get-telegram', () => ({
    token: (controller.store.get('telegramToken') as string) || '',
    chatId: String(controller.store.get('telegramChatId') || ''),
  }));

  ipcMain.on('hub:set-telegram', (_e, token: string, chatId: string) => {
    controller.store.set('telegramToken', token);
    controller.store.set('telegramChatId', chatId);
    controller.telegram?.reload();
  });

  ipcMain.handle('hub:telegram-fetch-chat-id', async () => {
    return controller.telegram?.fetchChatId() ?? null;
  });


  // ── Right-click context menu ─────────────────────────────────────────────
  ipcMain.on('char:context-menu', (_e, name: string) => {
    const char = controller.characters.find((c) => c.name === name);
    if (!char) return;
    const menu = Menu.buildFromTemplate([
      {
        label: 'Open Chat',
        click: () => {
          if (!char.isIdleForPopover) char.handleClick();
        },
      },
      {
        label: 'Companion Hub',
        click: () => openHub(controller),
      },
      { type: 'separator' },
      {
        label: 'Reset Position',
        click: () => controller.resetCharacterPosition(name),
      },
      {
        label: char.isManuallyVisible ? 'Hide' : 'Show',
        click: () => char.setManuallyVisible(!char.isManuallyVisible),
      },
    ]);
    menu.popup();
  });
}

function buildHubState(controller: CompanionController) {
  return {
    global: {
      launchOnStartup: app.getLoginItemSettings().openAtLogin,
      theme: (controller.store.get('selectedThemeName') as string) || 'Sunny Light',
      soundsEnabled: controller.store.get('soundsEnabled') !== false,
    },
    themes: THEMES.map((t) => t.name),
    providers: PROVIDERS.map((p) => ({ id: p.id, label: p.displayName })),
    characters: controller.characters.map((c) => ({
      name: c.name,
      displayName: c.displayName,
      role: ROLES[c.name]?.title ?? '',
      provider: c.provider,
      size: c.size,
      visible: c.isManuallyVisible,
    })),
  };
}
