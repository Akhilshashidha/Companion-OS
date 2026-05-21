import { cpSync, mkdirSync, readdirSync } from 'fs';
import { dirname, join, extname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Copy renderer HTML + CSS (JS is compiled by tsc)
const rendererDirs = ['character', 'popover'];
for (const dir of rendererDirs) {
  const src = join(root, 'src', 'renderer', dir);
  const dest = join(root, 'dist', 'renderer', dir);
  mkdirSync(dest, { recursive: true });
  for (const file of ['index.html', 'styles.css']) {
    try {
      cpSync(join(src, file), join(dest, file));
    } catch {
      /* optional */
    }
  }
}

// Assets are served directly from /assets — no copy needed for dev.
// The electron-builder "extraResources" handles packaging.
