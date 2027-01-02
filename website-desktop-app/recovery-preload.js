const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronRecovery', {
  getState: () => ipcRenderer.invoke('recovery:get-state'),
  pickBackupAndRestore: () => ipcRenderer.invoke('recovery:pick-backup-and-restore'),
  initializeFreshDatabase: () => ipcRenderer.invoke('recovery:init-fresh'),
  retryStartup: () => ipcRenderer.invoke('recovery:retry-startup'),
  openServerConfig: () => ipcRenderer.invoke('recovery:open-server-config'),
});
