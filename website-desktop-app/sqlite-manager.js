const path = require('node:path');
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');

class SqliteManager {
  constructor(app, workerPath) {
    this.app = app;
    this.workerPath = workerPath;
    this.worker = null;
    this.pending = new Map();
    this.requestId = 0;
  }

  getDatabasePath() {
    const configured = process.env.FLOWPOS_SQLITE_PATH;
    if (configured) return path.resolve(configured);
    const dataRoot = this.app.getPath('userData');
    return path.join(dataRoot, 'flowpos.sqlite3');
  }

  getInstallMarkerPath() {
    if (process.env.FLOWPOS_INSTALL_MARKER_PATH) {
      return path.resolve(process.env.FLOWPOS_INSTALL_MARKER_PATH);
    }
    const os = require('node:os');
    return path.join(os.homedir(), '.flowpos', 'install-state.json');
  }

  start(options = {}) {
    const databasePath = this.getDatabasePath();
    const installMarkerPath = this.getInstallMarkerPath();
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    if (this.worker) {
      this.stop();
    }
    this.worker = new Worker(this.workerPath);
    this.worker.on('message', (message) => {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      if (message.ok) pending.resolve(message.result);
      else pending.reject(new Error(message.error));
    });
    this.worker.on('error', (error) => {
      for (const pending of this.pending.values()) pending.reject(error);
      this.pending.clear();
    });
    return this.request({
      type: 'initialize',
      path: databasePath,
      installMarkerPath,
      allowFreshInit: Boolean(options.allowFreshInit),
    });
  }

  request(message) {
    if (!this.worker) {
      return Promise.reject(new Error('SQLite worker is not running'));
    }
    const id = ++this.requestId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...message, id });
    });
  }

  stop() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  async backup() {
    const dbPath = this.getDatabasePath();
    const backupRoot = path.join(path.dirname(dbPath), 'backups');
    fs.mkdirSync(backupRoot, { recursive: true });
    const destination = path.join(
      backupRoot,
      `flowpos-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite3`,
    );
    return this.request({ type: 'backup', destination });
  }
}

module.exports = { SqliteManager };
