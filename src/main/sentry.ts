import * as Sentry from '@sentry/electron/main';
import { app, ipcMain } from 'electron';

const DSN = 'https://436abcaa1dc1db64fd56919b212db69d@o4511471552364544.ingest.us.sentry.io/4511471555051520';

export function initSentry(): void {
  const isDev = !app.isPackaged;

  Sentry.init({
    dsn: DSN,
    environment: isDev ? 'development' : 'production',
    debug: isDev,
    release: `companion-os@${app.getVersion()}`,
  });

  Sentry.setTag('app_version', app.getVersion());
  Sentry.setTag('os_platform', process.platform);
  Sentry.setTag('environment', isDev ? 'development' : 'production');
  Sentry.setTag('agent_name', 'Sunny,Sinnu');

  // Renderer process crash (BrowserWindow crash, render-process-gone)
  app.on('render-process-gone', (_, webContents, details) => {
    if (details.reason === 'clean-exit') return;
    Sentry.captureMessage(`Renderer crash: ${details.reason}`, {
      level: 'fatal',
      tags: { crash_type: 'render_process_gone', reason: details.reason },
      extra: { exitCode: details.exitCode, url: webContents.getURL() },
    });
  });

  // GPU process, network service, utility process crashes
  app.on('child-process-gone', (_, details) => {
    if (details.reason === 'clean-exit') return;
    Sentry.captureMessage(`Child process gone: ${details.type} (${details.reason})`, {
      level: details.reason === 'crashed' ? 'fatal' : 'error',
      tags: {
        crash_type: 'child_process_gone',
        process_type: details.type,
        reason: details.reason,
      },
      extra: { exitCode: details.exitCode },
    });
  });

  // Renderer-side JS errors forwarded via IPC
  ipcMain.on('sentry:renderer-error', (_, info: { message: string; stack?: string }) => {
    const err = new Error(info.message);
    if (info.stack) err.stack = info.stack;
    Sentry.captureException(err, {
      tags: { crash_type: 'renderer_js_error', source: 'renderer' },
    });
  });

}

export function captureException(err: unknown): void {
  Sentry.captureException(err);
}

export function captureMessage(msg: string, level: 'fatal' | 'error' | 'warning' | 'info' = 'error'): void {
  Sentry.captureMessage(msg, { level });
}
