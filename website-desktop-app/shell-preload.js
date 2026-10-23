const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('shellAPI', {
  switchTab: (tabId) => ipcRenderer.send('shell:switch-tab', tabId),
  setSplitAggregator: (agg) => ipcRenderer.send('shell:set-split-aggregator', agg),
  reloadCurrentView: () => ipcRenderer.send('shell:reload-current'),
  popoutAggregator: (agg) => ipcRenderer.send('shell:popout', agg),
  selectPrinter: () => ipcRenderer.send('shell:select-printer'),
  openPosSettings: () => ipcRenderer.send('shell:open-settings'),
  openServerConfig: () => ipcRenderer.send('shell:open-server-config'),
  toggleFullscreen: () => ipcRenderer.send('shell:toggle-fullscreen'),
  onServerStatus: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('server-status', handler);
    return () => ipcRenderer.removeListener('server-status', handler);
  },
  onPrinterChange: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('printer-changed', handler);
    return () => ipcRenderer.removeListener('printer-changed', handler);
  },
  onOrderAlert: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('order-alert', handler);
    return () => ipcRenderer.removeListener('order-alert', handler);
  },
  onTabChanged: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('tab-changed', handler);
    return () => ipcRenderer.removeListener('tab-changed', handler);
  },
  onFullscreenChange: (callback) => {
    const handler = (event, isFull) => callback(isFull);
    ipcRenderer.on('fullscreen-changed', handler);
    return () => ipcRenderer.removeListener('fullscreen-changed', handler);
  },
  getInitialState: () => ipcRenderer.invoke('shell:get-initial-state'),
});
