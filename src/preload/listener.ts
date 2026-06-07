import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('voice', {
  wakeWord: (charName: string) => ipcRenderer.send('voice:wake-word', charName),
  command: (charName: string, text: string) => ipcRenderer.send('voice:command', charName, text),
  timeout: (charName: string) => ipcRenderer.send('voice:timeout', charName),
  notAvailable: () => ipcRenderer.send('voice:not-available'),
  onForceListen: (cb: (charName: string) => void) => {
    ipcRenderer.on('voice:force-listen', (_e, charName: string) => cb(charName));
  },
  reportError: (message: string, stack?: string) =>
    ipcRenderer.send('sentry:renderer-error', { message, stack }),
});
