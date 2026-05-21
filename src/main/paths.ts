import { app } from 'electron';
import path from 'path';

export function assetsPath(...parts: string[]): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'assets', ...parts);
  }
  return path.join(app.getAppPath(), 'assets', ...parts);
}

export function rendererPath(sub: string): string {
  return path.join(__dirname, '..', 'renderer', sub);
}
