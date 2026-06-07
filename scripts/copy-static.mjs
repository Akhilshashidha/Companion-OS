import { cpSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Copy renderer HTML + CSS (JS is compiled by tsc)
const rendererDirs = ['character', 'popover', 'hub', 'listener'];
for (const dir of rendererDirs) {
  const src = join(root, 'src', 'renderer', dir);
  const dest = join(root, 'dist', 'renderer', dir);
  mkdirSync(dest, { recursive: true });
  // hub uses hub.css; others use styles.css
  const cssFile = dir === 'hub' ? 'hub.css' : 'styles.css';
  for (const file of ['index.html', cssFile]) {
    try {
      cpSync(join(src, file), join(dest, file));
    } catch {
      /* optional */
    }
  }
}

// Copy PowerShell voice worker to dist/brain/
mkdirSync(join(root, 'dist', 'brain'), { recursive: true });
cpSync(
  join(root, 'src', 'brain', 'voice-worker.ps1'),
  join(root, 'dist', 'brain', 'voice-worker.ps1'),
);

// Assets are served directly from /assets — no copy needed for dev.
// The electron-builder "extraResources" handles packaging.
