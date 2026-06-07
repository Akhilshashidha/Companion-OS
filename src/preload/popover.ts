import { contextBridge, ipcRenderer } from 'electron';

let charName = '';

contextBridge.exposeInMainWorld('companion', {
  onInit: (cb: (state: Record<string, unknown>) => void) => {
    ipcRenderer.on('popover:init', (_e, state) => {
      charName = (state.internalName as string) || (state.name as string) || '';
      cb(state);
    });
  },
  onStream: (cb: (text: string) => void) => ipcRenderer.on('popover:stream', (_e, t) => cb(t)),
  onStreamEnd: (cb: () => void) => ipcRenderer.on('popover:stream-end', () => cb()),
  onError: (cb: (t: string) => void) => ipcRenderer.on('popover:error', (_e, t) => cb(t)),
  onToolUse: (cb: (name: string, summary: string) => void) =>
    ipcRenderer.on('popover:tool-use', (_e, name, summary) => cb(name, summary)),
  onToolResult: (cb: (summary: string, isError: boolean) => void) =>
    ipcRenderer.on('popover:tool-result', (_e, summary, isError) => cb(summary, isError)),
  onReplay: (cb: (messages: unknown[]) => void) => ipcRenderer.on('popover:replay', (_e, m) => cb(m)),
  onSessionReset: (cb: () => void) => ipcRenderer.on('popover:session-reset', () => cb()),
  onProviderMenu: (cb: (providers: { id: string; label: string; active: boolean }[]) => void) =>
    ipcRenderer.on('popover:provider-list', (_e, list) => cb(list)),
  onInstallProgress: (cb: (data: { id: string; status: string; message?: string }) => void) =>
    ipcRenderer.on('popover:install-progress', (_e, data) => cb(data)),
  sendMessage: (text: string) => ipcRenderer.send(`popover:send:${charName}`, text),
  slash: (cmd: string) => ipcRenderer.send(`popover:slash:${charName}`, cmd),
  switchProvider: (id: string) => ipcRenderer.send(`popover:provider-switch:${charName}`, id),
  refresh: () => ipcRenderer.send(`popover:refresh:${charName}`),
  close: () => ipcRenderer.send('popover:close', charName),
  showProviderMenu: () => ipcRenderer.send(`popover:request-provider-menu:${charName}`),
  ready: () => ipcRenderer.send('popover:ready'),
  copyToClipboard: (text: string) => ipcRenderer.send('clipboard:write', text),
  onApprovalRequest: (cb: (description: string) => void) =>
    ipcRenderer.on('popover:approval-request', (_e, description: string) => cb(description)),
  onActionDone: (cb: (description: string) => void) =>
    ipcRenderer.on('popover:action-done', (_e, description: string) => cb(description)),
  approvalResponse: (approved: boolean) =>
    ipcRenderer.send(`popover:approval-response:${charName}`, approved),
  setTheme: (name: string) => ipcRenderer.send(`popover:set-theme:${charName}`, name),
  completeOnboarding: (providerId: string) =>
    ipcRenderer.send(`popover:onboarding-done:${charName}`, providerId),
  installProvider: (id: string) =>
    ipcRenderer.send(`popover:install-provider:${charName}`, id),
  reportError: (message: string, stack?: string) =>
    ipcRenderer.send('sentry:renderer-error', { message, stack }),
});
