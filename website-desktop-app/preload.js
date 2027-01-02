const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  saveServerUrl: (url) => ipcRenderer.send('save-server-url', url),
  getServerUrl: () => ipcRenderer.invoke('get-server-url'),
  connectToServer: (url) => ipcRenderer.send('connect-to-server', url),
  printHtml: (html, options) => ipcRenderer.invoke('print-html', { html, ...options }),
  getPrinters: () => ipcRenderer.invoke('get-printers'),
  setPrinter: (name) => ipcRenderer.send('set-printer', name),
  launchOfflineMode: () => ipcRenderer.send('launch-offline-mode'),
  switchTab: (tabId) => ipcRenderer.send('shell:switch-tab', tabId),
  popoutSwiggy: () => ipcRenderer.send('shell:popout', 'swiggy'),
  sqliteHealth: () => ipcRenderer.invoke('sqlite:health'),
  sqliteSaveOfflineOrder: (order) => ipcRenderer.invoke('sqlite:save-offline-order', { order }),
  sqliteGetPendingSync: (limit) => ipcRenderer.invoke('sqlite:get-pending-sync', { limit }),
  sqliteGetPendingServerSync: (limit) => ipcRenderer.invoke('sqlite:get-pending-server-sync', { limit }),
  sqliteAcknowledgeSync: (eventId, remoteId) => ipcRenderer.invoke('sqlite:ack-sync', { eventId, remoteId }),
  sqliteMarkSyncRetry: (eventId, error) => ipcRenderer.invoke('sqlite:retry-sync', { eventId, error }),
  sqliteGetQuarantinedSync: (limit) => ipcRenderer.invoke('sqlite:get-quarantined-sync', { limit }),
  sqliteRequeueSync: (eventId) => ipcRenderer.invoke('sqlite:requeue-sync', { eventId }),
  // Server-specific sync handlers (sync_outbox_server table)
  sqliteAcknowledgeServerSync: (eventId) => ipcRenderer.invoke('sqlite:ack-sync-server', { eventId }),
  sqliteMarkServerSyncRetry: (eventId, error) => ipcRenderer.invoke('sqlite:retry-sync-server', { eventId, error }),
  sqliteGetQuarantinedServerSync: (limit) => ipcRenderer.invoke('sqlite:get-quarantined-sync-server', { limit }),
  sqliteRequeueServerSync: (eventId) => ipcRenderer.invoke('sqlite:requeue-sync-server', { eventId }),
  sqliteEnqueuePrint: (job) => ipcRenderer.invoke('sqlite:enqueue-print', { job }),
  sqliteMarkPrint: (jobId, state, error) => ipcRenderer.invoke('sqlite:mark-print', { jobId, state, error }),
  sqliteGetRecoverablePrint: (limit) => ipcRenderer.invoke('sqlite:get-recoverable-print', { limit }),
  sqliteBackup: () => ipcRenderer.invoke('sqlite:backup'),
  sqliteGetBackupQueueStatus: (summaryOnly = false) => ipcRenderer.invoke('sqlite:get-backup-queue-status', { summaryOnly }),
  sqliteMarkBackupSynced: (orderIds, reportDateKeys, orderUpdates, reportUpdates) =>
    ipcRenderer.invoke('sqlite:mark-backup-synced', { orderIds, reportDateKeys, orderUpdates, reportUpdates }),
  sqliteManualSync: () => ipcRenderer.invoke('sqlite:manual-sync'),
  printTcpRaw: (host, port, dataBase64) => ipcRenderer.invoke('print:tcp-raw', { host, port, dataBase64 }),
  // New SQLite-first POS operations
  sqliteGetActiveOrders: (options) => ipcRenderer.invoke('sqlite:get-active-orders', options),
  sqliteSettleOrder: (payload) => ipcRenderer.invoke('sqlite:settle-order', { payload }),
  sqliteUpdateOrder: (payload) => ipcRenderer.invoke('sqlite:update-order', { payload }),
  sqliteReopenOrder: (payload) => ipcRenderer.invoke('sqlite:reopen-order', { payload }),
  sqliteCancelOrder: (payload) => ipcRenderer.invoke('sqlite:cancel-order', { payload }),
  sqliteTransferOrder: (payload) => ipcRenderer.invoke('sqlite:transfer-order', { payload }),
  sqliteRenameOrderCustomer: (payload) => ipcRenderer.invoke('sqlite:rename-order-customer', { payload }),
  sqliteMergeTableOrders: (payload) => ipcRenderer.invoke('sqlite:merge-table-orders', { payload }),
  sqliteUpdateOrderStatus: (payload) => ipcRenderer.invoke('sqlite:update-order-status', { payload }),
  sqlitePeekNextToken: () => ipcRenderer.invoke('sqlite:peek-next-token'),
  sqliteGetNextToken: () => ipcRenderer.invoke('sqlite:get-next-token'),
  sqlitePeekNextInvoice: () => ipcRenderer.invoke('sqlite:peek-next-invoice'),
  sqliteGetNextInvoice: () => ipcRenderer.invoke('sqlite:get-next-invoice'),
  sqliteGetDailySales: (dateKey) => ipcRenderer.invoke('sqlite:get-daily-sales', { dateKey }),
  sqliteGetHistoricalZReports: (limit) => ipcRenderer.invoke('sqlite:get-historical-z-reports', { limit }),
  sqliteGetOrdersByDate: (dateKey, limit) => ipcRenderer.invoke('sqlite:get-orders-by-date', { dateKey, limit }),
  sqliteUpsertRemoteOrders: (orders) => ipcRenderer.invoke('sqlite:upsert-remote-orders', { orders }),
  sqliteSyncCatalog: (payload) => ipcRenderer.invoke('sqlite:sync-catalog', payload),
  sqliteSettleOrderInBackground: (payload) => ipcRenderer.invoke('sqlite:settle-order', { payload }),
  sqliteUpdateOrderInBackground: (payload) => ipcRenderer.invoke('sqlite:update-order', { payload }),
  sqliteCancelOrderInBackground: (payload) => ipcRenderer.invoke('sqlite:cancel-order', { payload }),
  sqliteGetTableSeats: () => ipcRenderer.invoke('sqlite:get-table-seats'),
  sqliteSetTableSeat: (payload) => ipcRenderer.invoke('sqlite:set-table-seat', { payload }),
  sqliteReleaseTableSeat: (payload) => ipcRenderer.invoke('sqlite:release-table-seat', { payload }),
  sqliteGetArchivedInvoices: (limit) => ipcRenderer.invoke('sqlite:get-archived-invoices', { limit }),
  // Sync outbox server to MongoDB
  sqliteSyncOutboxServer: (events, outletId) => ipcRenderer.invoke('sqlite:sync-outbox-server', { events, outletId }),
  // Auto-update APIs
  getElectronVersion: () => ipcRenderer.invoke('get-electron-version'),
  checkForUpdate: () => ipcRenderer.invoke('updates:check'),
  downloadUpdate: (skipBackup = false) => ipcRenderer.invoke('updates:download'),
  installUpdate: (skipBackup = false) => ipcRenderer.invoke('updates:install', skipBackup),
  onServerStatus: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('server-status', handler);
    return () => ipcRenderer.removeListener('server-status', handler);
  },
  // Auto-update event listeners (electron-updater v6 signature: info object)
  onUpdateAvailable: (callback) => {
    const handler = (event, version) => callback(version);
    ipcRenderer.on('updates:update-available', handler);
    return () => ipcRenderer.removeListener('updates:update-available', handler);
  },
  onUpdateDownloaded: (callback) => {
    const handler = (event, releaseNotes, version) => callback(releaseNotes, version);
    ipcRenderer.on('updates:update-downloaded', handler);
    return () => ipcRenderer.removeListener('updates:update-downloaded', handler);
  },
  onDownloadProgress: (callback) => {
    const handler = (event, progress) => callback(progress);
    ipcRenderer.on('updates:download-progress', handler);
    return () => ipcRenderer.removeListener('updates:download-progress', handler);
  },
  onUpdateChecking: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('updates:update-checking', handler);
    return () => ipcRenderer.removeListener('updates:update-checking', handler);
  },
  onUpdateError: (callback) => {
    const handler = (event, message) => callback(message);
    ipcRenderer.on('updates:error', handler);
    return () => ipcRenderer.removeListener('updates:error', handler);
  },
  onUpdateInstalled: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('updates:installed', handler);
    return () => ipcRenderer.removeListener('updates:installed', handler);
  },
  onUpdateNotAvailable: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('updates:not-available', handler);
    return () => ipcRenderer.removeListener('updates:not-available', handler);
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
