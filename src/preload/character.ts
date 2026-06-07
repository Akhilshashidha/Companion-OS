import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('companion', {
  onPlay: (cb: () => void) => ipcRenderer.on('char:play', () => cb()),
  onPause: (cb: () => void) => ipcRenderer.on('char:pause', () => cb()),
  onSeekStart: (cb: () => void) => ipcRenderer.on('char:seek-start', () => cb()),
  onSetFlip: (cb: (goingRight: boolean) => void) => {
    ipcRenderer.on('char:set-flip', (_e, goingRight: boolean) => cb(goingRight));
  },
  click: (name: string) => ipcRenderer.send('char:click', name),
  videoReady: (name: string) => ipcRenderer.send('char:video-ready', name),
  /** Toggle click-through. ignore=true → events pass through to desktop. */
  setIgnoreMouse: (ignore: boolean) => ipcRenderer.send('char:ignore-mouse', ignore),
  contextMenu: (name: string) => ipcRenderer.send('char:context-menu', name),
  dragStart: (name: string, offsetX: number) => ipcRenderer.send('char:drag-start', name, offsetX),
  dragEnd: (name: string) => ipcRenderer.send('char:drag-end', name),
  reportError: (message: string, stack?: string) =>
    ipcRenderer.send('sentry:renderer-error', { message, stack }),
});
