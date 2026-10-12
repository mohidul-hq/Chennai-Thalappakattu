const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  saveServerUrl: (url) => ipcRenderer.send('save-server-url', url),
  getServerUrl: () => ipcRenderer.invoke('get-server-url'),
  connectToServer: (url) => ipcRenderer.send('connect-to-server', url),
});
