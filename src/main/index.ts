import { app, BrowserWindow } from 'electron';
import { CompanionController } from './controller';
import { createTray } from './tray';
import { resolveShellEnv } from './shell-environment';
import fs from 'fs';
import path from 'path';

let controller: CompanionController | null = null;

// Catch unhandled errors and write to log
process.on('uncaughtException', (err) => {
  const logPath = path.join(app.getPath('userData'), 'crash.log');
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] UNCAUGHT: ${err.stack || err.message}\n`);
  console.error('Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  const logPath = path.join(app.getPath('userData'), 'crash.log');
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] UNHANDLED REJECTION: ${String(reason)}\n`);
  console.error('Unhandled rejection:', reason);
});

if (process.platform === 'win32') {
  app.setAppUserModelId('app.companion-os');
}

// Prevent hardware acceleration issues on some systems
app.commandLine.appendSwitch('disable-gpu-sandbox');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    try {
      await resolveShellEnv();
      controller = new CompanionController();
      await controller.start();
      createTray(controller);
    } catch (err) {
      const logPath = path.join(app.getPath('userData'), 'crash.log');
      fs.appendFileSync(logPath, `[${new Date().toISOString()}] STARTUP ERROR: ${String(err)}\n`);
      console.error('Startup error:', err);
    }

    app.on('second-instance', () => {
      // Focus any visible window if secondary instance launched
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.isVisible() && !win.isMinimized()) {
          win.focus();
          break;
        }
      }
    });
  });

  app.on('window-all-closed', () => {
    // Keep app running in tray — do NOT quit on last window close
  });

  app.on('before-quit', () => {
    controller?.stop();
  });
}
