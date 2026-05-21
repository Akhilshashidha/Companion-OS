import { app, Menu, Tray, nativeImage, dialog } from 'electron';
import path from 'path';
import Store from 'electron-store';
import type { CompanionController } from './controller';
import { PROVIDERS, isProviderAvailable } from '../shared/providers';
import { THEMES } from '../shared/themes';
import { screen } from 'electron';
import { getOpenClawConfig } from './sessions/openclaw';
import type { AgentProviderId, CharacterSizeId } from '../shared/types';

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

  const rebuild = () => {
    const store = new Store();
    const soundsOn = store.get('soundsEnabled') !== false;
    const currentProvider = controller.characters[0]?.provider ?? 'claude';
    const currentSize = controller.characters[0]?.size ?? 'large';
    const currentTheme = (store.get('selectedThemeName') as string) || 'Peach';

    const providerSubmenu: Electron.MenuItemConstructorOptions[] = PROVIDERS.map((p) => ({
      label: p.displayName,
      type: 'radio',
      checked: p.id === currentProvider,
      enabled: p.id === 'openclaw' ? true : isProviderAvailable(p.id),
      click: () => controller.setProviderAll(p.id),
    }));

    providerSubmenu.push({ type: 'separator' });
    providerSubmenu.push({
      label: 'Advanced Settings…',
      click: () => void showOpenClawSettings(controller),
    });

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

    const menu = Menu.buildFromTemplate([
      {
        label: 'Bruce',
        type: 'checkbox',
        checked: controller.characters[0]?.isManuallyVisible ?? true,
        click: () => {
          controller.toggleCharacter(0);
          rebuild();
        },
      },
      {
        label: 'Jazz',
        type: 'checkbox',
        checked: controller.characters[1]?.isManuallyVisible ?? true,
        click: () => {
          controller.toggleCharacter(1);
          rebuild();
        },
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
      { label: 'Quit', click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
  };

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
