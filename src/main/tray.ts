import { app, Menu, Tray, nativeImage, dialog } from 'electron';
import path from 'path';
import Store from 'electron-store';
import type { CompanionController } from './controller';
import { PROVIDERS, isProviderAvailable } from '../shared/providers';
import { THEMES } from '../shared/themes';
import { screen } from 'electron';
import { getOpenClawConfig } from './sessions/openclaw';
import { openHub } from './hub';
import type { AgentProviderId, CharacterSizeId } from '../shared/types';

// ── Update-ready state ────────────────────────────────────────────────────────
let _updateReady = false;
let _onRestart: (() => void) | null = null;
let _rebuild: (() => void) | null = null;

export function markUpdateReady(onRestart: () => void): void {
  _updateReady = true;
  _onRestart = onRestart;
  _rebuild?.();
}

export function createTray(controller: CompanionController): Tray {
  const iconPath = path.join(__dirname, '..', '..', 'assets', 'tray-icon.png');
  let icon = nativeImage.createEmpty();
  icon = nativeImage.createFromPath(iconPath);
  if (icon.isEmpty()) {
    icon = nativeImage.createFromDataURL(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAIElEQVQ4T2NkYGD4z0ABYBwGxgRqYGRg+A8AhgMBAQ0KSwAAAABJRU5ErkJggg=='
    );
  }

  const tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('companion-os');

  const rebuild = (): void => {
    const store = new Store();
    const soundsOn = store.get('soundsEnabled') !== false;
    const currentProvider = controller.characters[0]?.provider ?? 'claude';
    const currentSize = controller.characters[0]?.size ?? 'large';
    const currentTheme = (store.get('selectedThemeName') as string) || 'Sunny Light';

    const mainProviders = PROVIDERS.filter(p =>
      ['claude', 'copilot', 'gemini', 'codex'].includes(p.id)
    );
    const providerSubmenu: Electron.MenuItemConstructorOptions[] = [
      ...mainProviders.map(p => ({
        label: isProviderAvailable(p.id) ? p.displayName : `${p.displayName} — not installed`,
        type: 'radio' as const,
        checked: currentProvider === p.id,
        enabled: isProviderAvailable(p.id),
        click: () => controller.setProviderAll(p.id),
      })),
      { type: 'separator' as const },
      {
        label: 'Advanced Settings…',
        click: () => void showOpenClawSettings(controller),
      },
    ];

    const sizeSubmenu: { label: string; type: 'radio'; checked: boolean; click: () => void }[] = [
      { label: 'Large', type: 'radio', checked: currentSize === 'large', click: () => controller.setSizeAll('large') },
      { label: 'Medium', type: 'radio', checked: currentSize === 'medium', click: () => controller.setSizeAll('medium') },
      { label: 'Small', type: 'radio', checked: currentSize === 'small', click: () => controller.setSizeAll('small') },
    ];

    const themeSubmenu = THEMES.map((t) => ({
      label: t.name,
      type: 'radio' as const,
      checked: t.name === currentTheme,
      click: () => controller.setTheme(t.name),
    }));

    const displays = screen.getAllDisplays();
    const displaySubmenu: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Auto (Primary Display)',
        type: 'radio',
        checked: controller.pinnedScreenIndex < 0,
        click: () => {
          controller.pinnedScreenIndex = -1;
          rebuild();
        },
      },
      { type: 'separator' },
      ...displays.map((d, i) => ({
        label: `Display ${i + 1} (${d.size.width}×${d.size.height})`,
        type: 'radio' as const,
        checked: controller.pinnedScreenIndex === i,
        click: () => {
          controller.pinnedScreenIndex = i;
          rebuild();
        },
      })),
    ];

    const updateItems: Electron.MenuItemConstructorOptions[] = _updateReady
      ? [
          {
            label: '⟳ Restart to install update',
            click: () => _onRestart?.(),
          },
          { type: 'separator' as const },
        ]
      : [];

    const menu = Menu.buildFromTemplate([
      ...updateItems,
      {
        label: 'Sunny',
        type: 'checkbox',
        checked: controller.characters[0]?.isManuallyVisible ?? true,
        click: () => {
          controller.toggleCharacter(0);
          rebuild();
        },
      },
      {
        label: 'Sinnu',
        type: 'checkbox',
        checked: controller.characters[1]?.isManuallyVisible ?? true,
        click: () => {
          controller.toggleCharacter(1);
          rebuild();
        },
      },
      { type: 'separator' },
      {
        label: 'Hide All',
        click: () => { controller.hideAll(); rebuild(); },
      },
      {
        label: 'Show All',
        click: () => { controller.showAll(); rebuild(); },
      },
      { type: 'separator' },
      {
        label: 'Companion Hub…',
        click: () => openHub(controller),
      },
      { type: 'separator' },
      {
        label: 'Sounds',
        type: 'checkbox',
        checked: soundsOn,
        click: (item) => {
          store.set('soundsEnabled', item.checked);
        },
      },
      { label: 'Provider', submenu: providerSubmenu },
      { label: 'Size', submenu: sizeSubmenu },
      { label: 'Style', submenu: themeSubmenu },
      { label: 'Display', submenu: displaySubmenu },
      { type: 'separator' },
      {
        label: 'Reset Onboarding…',
        click: () => { controller.resetOnboarding(); rebuild(); },
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
  };

  _rebuild = rebuild;

  tray.on('click', () => openHub(controller));

  rebuild();
  return tray;
}

async function showOpenClawSettings(controller: CompanionController): Promise<void> {
  const cfg = getOpenClawConfig();
  await dialog.showMessageBox({
    type: 'info',
    title: 'OpenClaw Connection',
    message: 'Configure via environment variables or edit the config file.',
    detail: `Current gateway: ${cfg.gatewayURL}\n\nSet OPENCLAW_GATEWAY_URL and OPENCLAW_GATEWAY_TOKEN in your environment, or use electron-store keys:\n  openClawGatewayURL\n  openClawAuthToken\n  openClawSessionPrefix\n  openClawAgentId`,
  });
  const { detectAvailableProviders } = await import('../shared/providers');
  await detectAvailableProviders();
  for (const c of controller.characters) {
    if (c.provider === 'openclaw') {
      c.session?.terminate();
      c.session = null;
    }
  }
}
