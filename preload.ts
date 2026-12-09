import { contextBridge, ipcRenderer } from 'electron';

const ALLOWED_APPS = new Set([
  'file_explorer',
  'chrome',
  'notepad',
  'calculator',
  'vscode',
]);

contextBridge.exposeInMainWorld('namelessDesktop', {
  isElectron: true as const,
  platform: process.platform,
  appVersion: '1.0.0',
  windowControls: {
    minimize: () => ipcRenderer.invoke('nameless:window:minimize'),
    maximizeToggle: () => ipcRenderer.invoke('nameless:window:maximize-toggle'),
    close: () => ipcRenderer.invoke('nameless:window:close'),
    isMaximized: () => ipcRenderer.invoke('nameless:window:is-maximized'),
  },
  actions: {
    openAllowlistedApp: (payload: { appId: string; targetUrl?: string }) => {
      if (!payload || !ALLOWED_APPS.has(payload.appId)) {
        return Promise.resolve({
          ok: false,
          message: 'Blocked by preload allowlist validation.',
        });
      }
      return ipcRenderer.invoke('nameless:action:open-app', {
        appId: payload.appId,
        targetUrl: typeof payload.targetUrl === 'string' ? payload.targetUrl : undefined,
      });
    },
    selectAndReadFile: (payload?: { suggestedExtensions?: string[] }) =>
      ipcRenderer.invoke('nameless:action:select-read-file', {
        suggestedExtensions: Array.isArray(payload?.suggestedExtensions)
          ? payload.suggestedExtensions
          : undefined,
      }),
    saveGeneratedFile: (payload: { filename: string; content: string }) =>
      ipcRenderer.invoke('nameless:action:save-file', {
        filename: String(payload?.filename || 'namelessai-output.txt'),
        content: String(payload?.content || ''),
      }),
    createPdfDocument: (payload: {
      title: string;
      filename: string;
      htmlContent: string;
    }) =>
      ipcRenderer.invoke('nameless:action:create-pdf', {
        title: String(payload?.title || 'NamelessAI Document'),
        filename: String(payload?.filename || 'namelessai-document.pdf'),
        htmlContent: String(payload?.htmlContent || ''),
      }),
  },
  system: {
    setLaunchOnStartup: (enabled: boolean) =>
      ipcRenderer.invoke('nameless:system:set-startup', Boolean(enabled)),
    setMinimizeToTray: (enabled: boolean) =>
      ipcRenderer.invoke('nameless:system:set-tray', Boolean(enabled)),
    showNotification: (title: string, body: string) =>
      ipcRenderer.invoke('nameless:system:notify', {
        title: String(title || 'NamelessAI'),
        body: String(body || ''),
      }),
    onGlobalShortcut: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on('nameless:global-shortcut', listener);
      return () => {
        ipcRenderer.removeListener('nameless:global-shortcut', listener);
      };
    },
  },
});
