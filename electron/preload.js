const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('__FLOWR_DESKTOP__', true);

contextBridge.exposeInMainWorld('flowrDesktop', {
  // Real filesystem path of a dropped File (Electron 32+ only exposes webUtils.getPathForFile).
  pathForFile: (file) => {
    try {
      return webUtils && typeof webUtils.getPathForFile === 'function' ? webUtils.getPathForFile(file) : '';
    } catch {
      return '';
    }
  },
  onFullscreenChange: (callback) => {
    const listener = (_, isFullscreen) => callback(isFullscreen);
    ipcRenderer.on('window:fullscreen-change', listener);
    return () => ipcRenderer.removeListener('window:fullscreen-change', listener);
  },
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  // Interface zoom percent (90–125); Electron applies setZoomFactor(pct / 100).
  setZoom: (pct) => ipcRenderer.invoke('window:set-zoom', pct),
  // Real OS notification (Settings → Notifications: test button, task reminders, AI finished).
  notify: (opts) => ipcRenderer.invoke('notify:show', opts),
  // Reveal a file or folder inside the vault in the OS file manager.
  revealItem: (targetPath) => ipcRenderer.invoke('shell:reveal', targetPath),
  // Native folder picker → { canceled, path }.
  pickFolder: (opts) => ipcRenderer.invoke('dialog:pickFolder', opts),
  // Embedded browser preferences (zoom/cookies/permissions) + clearing cookies/site data.
  browserSetSettings: (settings) => ipcRenderer.invoke('browser:set-settings', settings),
  browserClearData: () => ipcRenderer.invoke('browser:clear-data'),
  // flowr:// deep links ("Open in Flowr" on shared pages): macOS open-url / argv hand-off.
  onDeepLink: (callback) => {
    const listener = (_, url) => callback(url);
    ipcRenderer.on('flowr:deep-link', listener);
    return () => ipcRenderer.removeListener('flowr:deep-link', listener);
  },
});

contextBridge.exposeInMainWorld('flowrPdf', {
  exportPdf: (options) => ipcRenderer.invoke('pdf:export', options),
});

contextBridge.exposeInMainWorld('flowrUpdater', {
  checkForUpdates: () => ipcRenderer.invoke('updater:checkForUpdates'),
  installUpdate: () => ipcRenderer.invoke('updater:installUpdate'),
  /** Apply the saved Settings → About update preferences (auto-download, channel). */
  configure: (opts) => ipcRenderer.invoke('updater:configure', opts),
  onUpdateAvailable: (callback) => {
    const listener = (_, info) => callback(info);
    ipcRenderer.on('updater:update-available', listener);
    return () => ipcRenderer.removeListener('updater:update-available', listener);
  },
  onUpdateDownloaded: (callback) => {
    const listener = (_, info) => callback(info);
    ipcRenderer.on('updater:update-downloaded', listener);
    return () => ipcRenderer.removeListener('updater:update-downloaded', listener);
  },
  onDownloadProgress: (callback) => {
    const listener = (_, progress) => callback(progress);
    ipcRenderer.on('updater:download-progress', listener);
    return () => ipcRenderer.removeListener('updater:download-progress', listener);
  },
  onError: (callback) => {
    const listener = (_, err) => callback(err);
    ipcRenderer.on('updater:error', listener);
    return () => ipcRenderer.removeListener('updater:error', listener);
  }
});
