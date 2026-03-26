const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  win: {
    minimize: () => ipcRenderer.invoke('win-minimize'),
    maximize: () => ipcRenderer.invoke('win-maximize'),
    close: () => ipcRenderer.invoke('win-close'),
  },
  getDrives: () => ipcRenderer.invoke('get-drives'),
  getFirstLevelFolders: (p) => ipcRenderer.invoke('get-first-level-folders', p),
  startSearch: (opts) => ipcRenderer.invoke('start-search', opts),
  stopSearch: () => ipcRenderer.invoke('stop-search'),
  onSearchProgress: (cb) => ipcRenderer.on('search-progress', (_, d) => cb(d)),
  onSearchError: (cb) => ipcRenderer.on('search-error', (_, m) => cb(m)),
  removeSearchListeners: () => {
    ipcRenderer.removeAllListeners('search-progress');
    ipcRenderer.removeAllListeners('search-error');
  },
  readFile: (p) => ipcRenderer.invoke('read-file', p),
  openFile: (p) => ipcRenderer.invoke('open-file', p),
  showInExplorer: (p) => ipcRenderer.invoke('show-in-explorer', p),
  exportResults: (d) => ipcRenderer.invoke('export-results', d),
  updateHistoryCount: (d) => ipcRenderer.invoke('update-history-count', d),
  db: {
    getSettings: () => ipcRenderer.invoke('db-get-settings'),
    saveSetting: (k, v) => ipcRenderer.invoke('db-save-setting', { key: k, value: v }),
    getHistory: () => ipcRenderer.invoke('db-get-history'),
    getExcluded: () => ipcRenderer.invoke('db-get-excluded'),
    addExcluded: (n) => ipcRenderer.invoke('db-add-excluded', n),
    removeExcluded: (id) => ipcRenderer.invoke('db-remove-excluded', id),
    getPresets: () => ipcRenderer.invoke('db-get-presets'),
    savePreset: (n, e) => ipcRenderer.invoke('db-save-preset', { name: n, extensions: e }),
    deletePreset: (id) => ipcRenderer.invoke('db-delete-preset', id),
  }
});
