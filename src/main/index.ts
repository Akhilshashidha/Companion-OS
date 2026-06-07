import { app, BrowserWindow, session } from 'electron';
import { CompanionController } from './controller';
import { createTray } from './tray';
import { resolveShellEnv } from './shell-environment';
import { initSentry, captureException } from './sentry';
import { initPostHog, capture, captureInstall, shutdownPostHog } from './posthog';
import { setupUpdater } from './updater';
import fs from 'fs';
import path from 'path';

// Initialize Sentry before any other setup so crashes are captured from the start
initSentry();
initPostHog();

let controller: CompanionController | null = null;

// Catch unhandled errors: write to log AND send to Sentry
process.on('uncaughtException', (err) => {
  captureException(err);
  const logPath = path.join(app.getPath('userData'), 'crash.log');
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] UNCAUGHT: ${err.stack || err.message}\n`);
  console.error('Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  captureException(reason instanceof Error ? reason : new Error(String(reason)));
  const logPath = path.join(app.getPath('userData'), 'crash.log');
  fs.appendFileSync(logPath, `[${new Date().toISOString()}] UNHANDLED REJECTION: ${String(reason)}\n`);
  console.error('Unhandled rejection:', reason);
});

if (process.platform === 'win32') {
  app.setAppUserModelId('app.companion-os');
}

// Prevent hardware acceleration issues on some systems
app.commandLine.appendSwitch('disable-gpu-sandbox');

// Enable Web Speech API
app.commandLine.appendSwitch('enable-features', 'SpeechRecognition');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.whenReady().then(async () => {
    // Grant media (microphone) permission for Web Speech API (always-on voice listener)
    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
      // 'media' covers microphone access used by SpeechRecognition
      callback(permission === 'media');
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
      return (permission as string) === 'media' || (permission as string) === 'audiocapture';
    });

    try {
      await resolveShellEnv();
      controller = new CompanionController();
      await controller.start();
      createTray(controller);
      setupUpdater();
      captureInstall();
      capture('app_started');
    } catch (err) {
      captureException(err);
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

  app.on('before-quit', (e) => {
    (app as unknown as { isQuitting: boolean }).isQuitting = true;
    controller?.stop();
    // Prevent quit until PostHog drains, then re-trigger
    if ((app as unknown as { _phFlushed?: boolean })._phFlushed) return;
    e.preventDefault();
    (app as unknown as { _phFlushed: boolean })._phFlushed = true;
    void shutdownPostHog().finally(() => app.quit());
  });
}
