import { PostHog } from 'posthog-node';
import { app } from 'electron';
import Store from 'electron-store';
import { randomUUID } from 'crypto';

const API_KEY = 'phc_q3rQQsHxGred3wvkA2TZZrxvLZhNpK6N3KogT6puDZmh';
const HOST = 'https://us.i.posthog.com';

const store = new Store();

function getDistinctId(): string {
  let id = store.get('analyticsId') as string | undefined;
  if (!id) {
    id = randomUUID();
    store.set('analyticsId', id);
    console.log('[PostHog] new distinct ID generated:', id);
  }
  return id;
}

let client: PostHog | null = null;
let distinctId: string;
let isDev = false;

export function initPostHog(): void {
  try {
    isDev = !app.isPackaged;
    distinctId = getDistinctId();

    console.log('[PostHog] initializing…');
    console.log('[PostHog] API key:', API_KEY.slice(0, 12) + '…');
    console.log('[PostHog] host:', HOST);
    console.log('[PostHog] distinctId:', distinctId);
    console.log('[PostHog] env:', isDev ? 'development' : 'production');

    client = new PostHog(API_KEY, {
      host: HOST,
      flushAt: 1,
      flushInterval: 1000, // 1 s timer — flushInterval:0 disables the timer entirely
    });

    if (isDev) client.debug(true);

    client.identify({
      distinctId,
      properties: {
        app_version: app.getVersion(),
        platform: process.platform,
        environment: isDev ? 'development' : 'production',
      },
    });

    // Hard verification event — fires on every startup so we can confirm delivery
    client.capture({
      distinctId,
      event: 'posthog_connected',
      properties: {
        test: true,
        environment: isDev ? 'development' : 'production',
        platform: process.platform,
        app_version: app.getVersion(),
      },
    });

    // Flush immediately so posthog_connected reaches the server before any
    // other app code runs
    void client.flush().then(() => {
      console.log('[PostHog] posthog_connected flushed ✓');
    });

    console.log('[PostHog] initialized ✓');
  } catch (err) {
    console.error('[PostHog] initialization failed:', err);
    client = null;
  }
}

export function capture(event: string, properties?: Record<string, unknown>): void {
  if (!client) return;
  try {
    console.log(`[PostHog] event sent: ${event}`, properties ?? '');
    client.capture({
      distinctId,
      event,
      properties: {
        platform: process.platform,
        app_version: app.getVersion(),
        environment: isDev ? 'development' : 'production',
        ...properties,
      },
    });
    // Flush immediately in dev so events appear in the dashboard right away.
    // In production the 1 s timer handles it.
    if (isDev) {
      void client.flush().then(() => {
        console.log(`[PostHog] flush success: ${event}`);
      }).catch((err: Error) => {
        console.error(`[PostHog] failed: ${err.message}`);
      });
    }
  } catch (err) {
    console.error('[PostHog] failed:', err);
  }
}

export function captureInstall(): void {
  if (!client) return;
  if (isDev) return;  // don't count dev runs as production installs
  if (store.get('analyticsInstalled')) {
    console.log('[PostHog] app_installed already fired — skipping');
    return;
  }
  store.set('analyticsInstalled', true);
  console.log('[PostHog] event sent: app_installed (first time on this device)');
  capture('app_installed');
}

export async function shutdownPostHog(): Promise<void> {
  if (!client) return;
  try {
    console.log('[PostHog] shutting down, flushing queued events…');
    await client.shutdown();
    console.log('[PostHog] shutdown complete ✓');
  } catch (err) {
    console.error('[PostHog] shutdown error:', err);
  } finally {
    client = null;
  }
}
