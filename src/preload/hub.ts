import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('hub', {
  getState: () => ipcRenderer.invoke('hub:get-state'),
  action: (name: string, action: string) => ipcRenderer.invoke('hub:action', name, action),
  setGlobal: (key: string, value: unknown) => ipcRenderer.send('hub:set-global', key, value),
  setCharacter: (name: string, key: string, value: unknown) =>
    ipcRenderer.send('hub:set-character', name, key, value),
  close: () => ipcRenderer.send('hub:close'),
  onThemeChanged: (cb: (theme: string) => void) =>
    ipcRenderer.on('hub:theme-changed', (_e, t) => cb(t as string)),
  getTelegram: () => ipcRenderer.invoke('hub:get-telegram'),
  setTelegram: (token: string, chatId: string) =>
    ipcRenderer.send('hub:set-telegram', token, chatId),
  telegramFetchChatId: () => ipcRenderer.invoke('hub:telegram-fetch-chat-id'),
  reportError: (message: string, stack?: string) =>
    ipcRenderer.send('sentry:renderer-error', { message, stack }),
});
