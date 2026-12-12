const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  sqliteHealth: () => ipcRenderer.invoke('sqlite:health'),
  sqliteQuery: (sql, params) => ipcRenderer.invoke('sqlite:query', { sql, params }),
  sqliteRun: (sql, params) => ipcRenderer.invoke('sqlite:run', { sql, params }),
  sqliteTransaction: (operations) => ipcRenderer.invoke('sqlite:transaction', { operations }),
  sqliteBackup: () => ipcRenderer.invoke('sqlite:backup'),
  prepareSafeUpdate: () => ipcRenderer.invoke('updates:prepare-safe-update'),
  printTcpRaw: (host, port, dataBase64) => ipcRenderer.invoke('print:tcp-raw', { host, port, dataBase64 }),
  saveServerUrl: (url) => ipcRenderer.send('save-server-url', url),
  getServerUrl: () => ipcRenderer.invoke('get-server-url'),
  connectToServer: (url) => ipcRenderer.send('connect-to-server', url),
  printHtml: (html, options) => ipcRenderer.invoke('print-html', { html, ...options }),
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  setPrinter: (name) => ipcRenderer.send('set-printer', name),
  launchOfflineMode: () => ipcRenderer.send('launch-offline-mode'),
  switchTab: (tabId) => ipcRenderer.send('shell:switch-tab', tabId),
  popoutSwiggy: () => ipcRenderer.send('shell:popout', 'swiggy'),
  onServerStatus: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('server-status', handler);
    return () => ipcRenderer.removeListener('server-status', handler);
  },
});

// Intercept window.print in the renderer world to completely eliminate popup dialogs
window.addEventListener('DOMContentLoaded', () => {
  window.print = () => {
    ipcRenderer.send('print-window-silent');
  };
  if (typeof window.prompt !== 'function' || window.prompt.toString().includes('[native code]')) {
    window.prompt = (message, defaultVal) => {
      return defaultVal || 'Confirmed';
    };
  }
});
