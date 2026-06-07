import { autoUpdater } from 'electron-updater';
import { app, Notification } from 'electron';
import { markUpdateReady } from './tray';

export function setupUpdater(): void {
  if (!app.isPackaged) {
    console.log('[Updater] disabled in development');
    return;
  }

  // Suppress electron-updater's own verbose logger in production
  autoUpdater.logger = null;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    console.log('[Updater] checking for update…');
  });

  autoUpdater.on('update-not-available', () => {
    console.log('[Updater] up to date');
  });

  autoUpdater.on('update-available', (info) => {
    console.log('[Updater] update available:', info.version);
    try {
      new Notification({
        title: 'companion-os',
        body: `v${info.version} is downloading in the background…`,
      }).show();
    } catch {
      // Notification not available on this OS config — silent
    }
  });

  autoUpdater.on('download-progress', (p) => {
    console.log(`[Updater] downloading: ${Math.round(p.percent)}%`);
  });

  autoUpdater.on('update-downloaded', (info) => {
    console.log('[Updater] update downloaded:', info.version);

    // Tell the tray to show the "Restart to install" CTA
    markUpdateReady(() => {
      autoUpdater.quitAndInstall(false, true);
    });

    try {
      const n = new Notification({
        title: 'companion-os',
        body: 'Update ready — right-click the tray icon to restart and install',
      });
      n.show();
    } catch {
      // silent
    }
  });

  autoUpdater.on('error', (err) => {
    // Log but never throw — a failed update check must not crash the app
    console.log('[Updater] error (non-fatal):', err.message);
  });

  // Delay check by 10 s so it never races with app startup
  setTimeout(() => {
    autoUpdater.checkForUpdates().catch((err: Error) => {
      console.log('[Updater] check failed (non-fatal):', err.message);
    });
  }, 10_000);
}
