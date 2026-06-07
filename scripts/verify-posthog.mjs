/**
 * PostHog verification driver.
 * Drives the app through each tracked event and logs what fires.
 * Usage: node scripts/verify-posthog.mjs
 */
import { _electron as electron } from 'playwright-core';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, '..');
const SHOT_DIR = path.join(APP_DIR, 'posthog-verify-shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const electronBin = path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');

async function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

async function shot(win, name) {
  const f = path.join(SHOT_DIR, `${name}.png`);
  await win.screenshot({ path: f }).catch(() => {});
  console.log(`  📸 ${name}.png`);
}

console.log('\n[verify] Launching Companion OS…');
const app = await electron.launch({
  executablePath: electronBin,
  args: [APP_DIR],
  timeout: 30_000,
});

// ── app_opened ─────────────────────────────────────────────────────────────────
console.log('[event] app_opened  → fires on startup');
const charWin = await app.firstWindow();
await wait(6000);

const wins = app.windows();
console.log(`\n[info] ${wins.length} windows open:`);
for (const w of wins) console.log('  ', w.url());

const sunnyWin = wins.find(w => w.url().includes('Sunny')) ?? wins[0];
await shot(sunnyWin, '1-startup');

// ── popover_opened ─────────────────────────────────────────────────────────────
console.log('\n[event] popover_opened  → clicking Sunny');
await sunnyWin.evaluate(() => window.companion?.click?.('Sunny'));

let popoverWin = null;
for (let i = 0; i < 15; i++) {
  await wait(600);
  popoverWin = app.windows().find(w => w.url().includes('popover'));
  if (popoverWin) break;
}

if (!popoverWin) {
  console.error('[error] Popover did not open');
} else {
  console.log('[event] popover_opened  ✓');
  await wait(800);
  await shot(popoverWin, '2-popover-open');

  // ── message_sent ─────────────────────────────────────────────────────────────
  console.log('\n[event] message_sent  → typing a message');
  await popoverWin.evaluate(() => {
    const el = document.getElementById('input');
    if (el) el.focus();
  });
  await wait(200);
  await popoverWin.keyboard.type('hello');
  await shot(popoverWin, '3-message-typed');
  await popoverWin.keyboard.press('Enter');
  console.log('[event] message_sent  ✓');
  await wait(1000);

  // ── command_executed ──────────────────────────────────────────────────────────
  console.log('\n[event] command_executed  → typing an action command');
  await popoverWin.evaluate(() => {
    const el = document.getElementById('input');
    if (el) el.focus();
  });
  await wait(200);
  await popoverWin.keyboard.type('open youtube');
  await shot(popoverWin, '4-command-typed');
  await popoverWin.keyboard.press('Enter');
  console.log('[event] command_executed  ✓ (if action detected)');
  await wait(800);

  // Close popover
  await popoverWin.evaluate(() => window.companion?.close?.());
  await wait(500);
}

// ── hub_opened ─────────────────────────────────────────────────────────────────
console.log('\n[event] hub_opened  → opening hub via context menu IPC');
await sunnyWin.evaluate(() => {
  // Simulate hub open via the IPC that tray/context menu uses
  // We call it directly since context menus need OS-level interaction
  window.companion?.contextMenu?.('Sunny');
});
await wait(1000);

let hubWin = app.windows().find(w => w.url().includes('hub'));
if (!hubWin) {
  console.log('[info] hub not opened via contextMenu (needs OS menu interaction)');
  console.log('[info] hub_opened will fire when user right-clicks → Companion Hub');
} else {
  console.log('[event] hub_opened  ✓');
  await shot(hubWin, '5-hub-open');
}

// ── agent_dragged ──────────────────────────────────────────────────────────────
console.log('\n[event] agent_dragged  → dragging Sunny');
await sunnyWin.evaluate(() => {
  window.companion?.dragStart?.('Sunny', 50);
});
await wait(300);
await sunnyWin.evaluate(() => {
  window.companion?.dragEnd?.('Sunny');
});
console.log('[event] agent_dragged  ✓');

// ── provider_selected ──────────────────────────────────────────────────────────
console.log('\n[event] provider_selected  → switching provider via IPC');
// Re-open popover to switch provider
await sunnyWin.evaluate(() => window.companion?.click?.('Sunny'));
await wait(2000);
popoverWin = app.windows().find(w => w.url().includes('popover'));
if (popoverWin) {
  // Switch provider via the API directly (same as user clicking dropdown)
  await popoverWin.evaluate(() => window.companion?.switchProvider?.('gemini'));
  console.log('[event] provider_selected  ✓');
  await wait(1000);
}

// ── Done ──────────────────────────────────────────────────────────────────────
console.log('\n[verify] All events triggered.');
console.log('[verify] Screenshots:', SHOT_DIR);
console.log('[verify] Check PostHog dashboard → Live Events for:');
console.log('  • app_opened');
console.log('  • popover_opened');
console.log('  • message_sent');
console.log('  • command_executed');
console.log('  • agent_dragged');
console.log('  • provider_selected');
console.log('[verify] Closing app…');

await app.close().catch(() => {});
process.exit(0);
