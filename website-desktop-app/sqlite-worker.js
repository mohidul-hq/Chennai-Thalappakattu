const { parentPort } = require('node:worker_threads');
const { DatabaseSync, backup } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

let database = null;
let databasePath = '';
let lastRecoveryInfo = null;

const MIGRATIONS = new Map([
  [2, `
    ALTER TABLE orders ADD COLUMN business_date_key TEXT;

    CREATE TABLE IF NOT EXISTS sync_outbox_server (
      outlet_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      sequence_no INTEGER NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'Pending',
      retry_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER,
      last_error TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, event_id),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_orders_outlet_businesskey ON orders(outlet_id, business_date_key);
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_server_fifo ON sync_outbox_server(outlet_id, state, next_attempt_at, sequence_no);
  `],
  [1, `
    CREATE TABLE IF NOT EXISTS outlets (
      outlet_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      gstin TEXT,
      fssai TEXT,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      outlet_id TEXT NOT NULL,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, category_id),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      outlet_id TEXT NOT NULL,
      item_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
      dietary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Available',
      kitchen TEXT NOT NULL DEFAULT 'Normal',
      metadata_json TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, item_id),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (outlet_id, category_id) REFERENCES categories(outlet_id, category_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS settings (
      outlet_id TEXT NOT NULL,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, key),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS orders (
      outlet_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      table_number TEXT,
      seat_number TEXT,
      order_type TEXT NOT NULL CHECK (order_type IN ('Dine-In','Takeaway','Customer')),
      status TEXT NOT NULL,
      source TEXT NOT NULL,
      business_date TEXT NOT NULL,
      subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
      discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
      tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
      packing_paise INTEGER NOT NULL DEFAULT 0 CHECK (packing_paise >= 0),
      round_off_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
      payment_mode TEXT NOT NULL,
      is_settled INTEGER NOT NULL DEFAULT 0 CHECK (is_settled IN (0,1)),
      version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      settled_at INTEGER,
      cancelled_at INTEGER,
      invoice_id TEXT,
      PRIMARY KEY (outlet_id, order_id),
      UNIQUE (outlet_id, idempotency_key),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS order_items (
      outlet_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      line_id TEXT NOT NULL,
      item_id INTEGER,
      name TEXT NOT NULL,
      unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      kitchen TEXT,
      is_voided INTEGER NOT NULL DEFAULT 0 CHECK (is_voided IN (0,1)),
      is_promo_free INTEGER NOT NULL DEFAULT 0 CHECK (is_promo_free IN (0,1)),
      metadata_json TEXT,
      PRIMARY KEY (outlet_id, order_id, line_id),
      FOREIGN KEY (outlet_id, order_id) REFERENCES orders(outlet_id, order_id)
        ON UPDATE CASCADE ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS invoices (
      outlet_id TEXT NOT NULL,
      invoice_id TEXT NOT NULL,
      invoice_no TEXT NOT NULL,
      order_id TEXT NOT NULL,
      business_date TEXT NOT NULL,
      subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
      discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
      tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
      packing_paise INTEGER NOT NULL DEFAULT 0 CHECK (packing_paise >= 0),
      round_off_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
      snapshot_json TEXT NOT NULL,
      issued_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, invoice_id),
      UNIQUE (outlet_id, invoice_no),
      FOREIGN KEY (outlet_id, order_id) REFERENCES orders(outlet_id, order_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS invoice_counters (
      outlet_id TEXT NOT NULL,
      series TEXT NOT NULL,
      business_date TEXT NOT NULL,
      last_value INTEGER NOT NULL CHECK (last_value >= 0),
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, series, business_date),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS payments (
      outlet_id TEXT NOT NULL,
      payment_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      method TEXT NOT NULL,
      amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
      reference TEXT,
      status TEXT NOT NULL DEFAULT 'Recorded',
      idempotency_key TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, payment_id),
      UNIQUE (outlet_id, idempotency_key),
      FOREIGN KEY (outlet_id, order_id) REFERENCES orders(outlet_id, order_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS audit_events (
      outlet_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      actor TEXT,
      before_json TEXT,
      after_json TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, event_id),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS table_seats (
      outlet_id TEXT NOT NULL,
      table_number TEXT NOT NULL,
      seat_number TEXT NOT NULL,
      order_id TEXT,
      status TEXT NOT NULL DEFAULT 'Available',
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, table_number, seat_number),
      FOREIGN KEY (outlet_id, order_id) REFERENCES orders(outlet_id, order_id)
        ON UPDATE CASCADE ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS kot_batches (
      outlet_id TEXT NOT NULL,
      kot_id TEXT NOT NULL,
      order_id TEXT NOT NULL,
      batch_number INTEGER NOT NULL CHECK (batch_number > 0),
      payload_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Queued',
      created_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, kot_id),
      UNIQUE (outlet_id, order_id, batch_number),
      FOREIGN KEY (outlet_id, order_id) REFERENCES orders(outlet_id, order_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS print_jobs (
      outlet_id TEXT NOT NULL,
      job_id TEXT NOT NULL,
      station TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'Queued',
      sequence_no INTEGER NOT NULL,
      dispatch_after INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at INTEGER NOT NULL,
      dispatched_at INTEGER,
      confirmed_at INTEGER,
      PRIMARY KEY (outlet_id, job_id),
      UNIQUE (outlet_id, idempotency_key),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS sync_outbox (
      outlet_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      sequence_no INTEGER NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      operation TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      state TEXT NOT NULL DEFAULT 'Pending',
      depends_on_event_id TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      acknowledged_at INTEGER,
      PRIMARY KEY (outlet_id, event_id),
      UNIQUE (outlet_id, sequence_no),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT,
      FOREIGN KEY (outlet_id, depends_on_event_id) REFERENCES sync_outbox(outlet_id, event_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS sync_acknowledgments (
      outlet_id TEXT NOT NULL,
      event_id TEXT NOT NULL,
      remote_id TEXT,
      server_version INTEGER,
      acknowledged_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, event_id),
      FOREIGN KEY (outlet_id, event_id) REFERENCES sync_outbox(outlet_id, event_id)
        ON UPDATE CASCADE ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      outlet_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      operation TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      response_json TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (outlet_id, idempotency_key),
      FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
    );
  `],
]);

function configureDatabase(db) {
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 30000');
  db.exec('PRAGMA wal_autocheckpoint = 1000');
}

function extractColumnNames(db, tableName) {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return new Set(rows.map((r) => r.name));
}

function addColumnIfMissing(db, tableName, columnName, definition) {
  const cols = extractColumnNames(db, tableName);
  if (!cols.has(columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

function getBusinessDateKey(timestamp = Date.now()) {
  const t = typeof timestamp === 'string' ? new Date(timestamp).getTime() : Number(timestamp);
  const valid = Number.isFinite(t) && t > 0 ? t : Date.now();
  const adjusted = new Date(valid + 12600000);
  const yyyy = adjusted.getUTCFullYear();
  const mm = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(adjusted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function formatInvoiceNo(businessDateKey, seq, prefix = 'CT') {
  const cleanPrefix = String(prefix || 'CT').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 3) || 'CT';
  const parts = String(businessDateKey || '').split('-');
  const yymmdd = parts.length === 3
    ? `${parts[0].slice(-2)}${parts[1].padStart(2, '0')}${parts[2].padStart(2, '0')}`
    : getBusinessDateKey().replace(/-/g, '').slice(2);
  return `${cleanPrefix}${yymmdd}-${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`;
}

function parseInvoiceSeqForDate(invoiceNo, businessDateKey) {
  if (!invoiceNo) return 0;
  const s = String(invoiceNo).trim().toUpperCase();
  if (!s || s.startsWith('INV-OFF-') || s.startsWith('ORD-')) return 0;
  const mCompact = s.match(/^[A-Z0-9]{2,3}(\d{6})-(\d+)$/);
  if (mCompact) {
    const yy = mCompact[1].slice(0, 2);
    const mm = mCompact[1].slice(2, 4);
    const dd = mCompact[1].slice(4, 6);
    if (`20${yy}-${mm}-${dd}` !== businessDateKey) return 0;
    return parseInt(mCompact[2], 10) || 0;
  }
  const mPos = s.match(/^POS-(\d{4}-\d{2}-\d{2})-(\d+)$/);
  if (mPos) {
    if (mPos[1] !== businessDateKey) return 0;
    return parseInt(mPos[2], 10) || 0;
  }
  const mSlash = s.match(/^(\d{2})\/(\d{2})\/(\d{2})\/(\d+)$/);
  if (mSlash) {
    const fullDate = `20${mSlash[1]}-${mSlash[2]}-${mSlash[3]}`;
    if (fullDate !== businessDateKey) return 0;
    return parseInt(mSlash[4], 10) || 0;
  }
  return 0;
}

function getMaxCommittedInvoiceSeq(db, outletId, businessDateKey) {
  const counterRow = db.prepare(
    `SELECT last_value FROM invoice_counters WHERE outlet_id = ? AND series = 'POS' AND business_date = ?`,
  ).get(outletId, businessDateKey);
  let maxSeq = Number(counterRow?.last_value || 0);
  const invRows = db.prepare(
    `SELECT invoice_no FROM invoices WHERE outlet_id = ? AND business_date = ?`,
  ).all(outletId, businessDateKey);
  for (const r of invRows) {
    const seq = parseInvoiceSeqForDate(r.invoice_no, businessDateKey);
    if (seq > maxSeq) maxSeq = seq;
  }
  const ordRows = db.prepare(
    `SELECT invoice_no, invoice_id FROM orders WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) = ? AND (invoice_no IS NOT NULL OR invoice_id IS NOT NULL)`,
  ).all(outletId, businessDateKey);
  for (const r of ordRows) {
    const raw = r.invoice_no || (r.invoice_id ? String(r.invoice_id).replace(/^INV-/, '') : '');
    const seq = parseInvoiceSeqForDate(raw, businessDateKey);
    if (seq > maxSeq) maxSeq = seq;
  }
  return maxSeq;
}

function safeParseJson(raw, fallback) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

function ensureSchema() {
  database.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL,
      checksum TEXT NOT NULL
    );
  `);
  const applied = database.prepare('SELECT version FROM schema_migrations').all();
  const appliedVersions = new Set(applied.map((row) => row.version));

  for (const [version, sql] of [...MIGRATIONS.entries()].sort((a, b) => a[0] - b[0])) {
    if (appliedVersions.has(version)) continue;
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(sql);
      database.prepare(
        'INSERT INTO schema_migrations (version, applied_at, checksum) VALUES (?, ?, ?)',
      ).run(version, Date.now(), `migration-${version}`);
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  // Migration v3: full POS/Reports/Kitchen/Multi-seat schema parity & daily_sales_reports
  if (!appliedVersions.has(3)) {
    database.exec('BEGIN IMMEDIATE');
    try {
      database.exec(`
        CREATE TABLE IF NOT EXISTS daily_sales_reports (
          outlet_id TEXT NOT NULL,
          date_key TEXT NOT NULL,
          formatted_date TEXT NOT NULL,
          total_revenue REAL NOT NULL DEFAULT 0,
          cash_revenue REAL NOT NULL DEFAULT 0,
          upi_revenue REAL NOT NULL DEFAULT 0,
          card_revenue REAL NOT NULL DEFAULT 0,
          total_orders INTEGER NOT NULL DEFAULT 0,
          dine_in_orders INTEGER NOT NULL DEFAULT 0,
          takeaway_orders INTEGER NOT NULL DEFAULT 0,
          completed_orders INTEGER NOT NULL DEFAULT 0,
          cancelled_orders INTEGER NOT NULL DEFAULT 0,
          total_discount REAL NOT NULL DEFAULT 0,
          total_tax REAL NOT NULL DEFAULT 0,
          items_sold_json TEXT NOT NULL DEFAULT '[]',
          cash_drawer_json TEXT,
          closed_at INTEGER NOT NULL,
          is_auto_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_auto_closed IN (0,1)),
          PRIMARY KEY (outlet_id, date_key),
          FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
        );
        CREATE TABLE IF NOT EXISTS sync_state (
          outlet_id TEXT NOT NULL,
          key TEXT NOT NULL,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (outlet_id, key),
          FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
        );
      `);
      addColumnIfMissing(database, 'orders', 'business_date_key', 'TEXT');
      addColumnIfMissing(database, 'orders', 'customer_name', 'TEXT');
      addColumnIfMissing(database, 'orders', 'customer_phone', 'TEXT');
      addColumnIfMissing(database, 'orders', 'waiter_name', 'TEXT');
      addColumnIfMissing(database, 'orders', 'invoice_no', 'TEXT');
      addColumnIfMissing(database, 'orders', 'token_number', 'TEXT');
      addColumnIfMissing(database, 'orders', 'split_payment_json', 'TEXT');
      addColumnIfMissing(database, 'orders', 'notes', 'TEXT');
      addColumnIfMissing(database, 'orders', 'cancel_reason', 'TEXT');
      addColumnIfMissing(database, 'orders', 'guest_count', 'INTEGER');
      addColumnIfMissing(database, 'orders', 'kot_batches_json', 'TEXT');
      addColumnIfMissing(database, 'orders', 'metadata_json', 'TEXT');
      addColumnIfMissing(database, 'orders', 'synced_at', 'INTEGER');
      addColumnIfMissing(database, 'invoices', 'payment_mode', 'TEXT');
      addColumnIfMissing(database, 'invoices', 'is_settled', 'INTEGER NOT NULL DEFAULT 1');
      addColumnIfMissing(database, 'sync_outbox_server', 'updated_at', 'INTEGER');
      database.prepare(
        'INSERT INTO schema_migrations (version, applied_at, checksum) VALUES (?, ?, ?)',
      ).run(3, Date.now(), 'migration-3');
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  // Always guarantee critical columns & indexes exist on existing DBs
  addColumnIfMissing(database, 'orders', 'business_date_key', 'TEXT');
  addColumnIfMissing(database, 'orders', 'customer_name', 'TEXT');
  addColumnIfMissing(database, 'orders', 'invoice_no', 'TEXT');
  addColumnIfMissing(database, 'orders', 'synced_at', 'INTEGER');
  addColumnIfMissing(database, 'daily_sales_reports', 'cloud_synced_at', 'INTEGER');
  addColumnIfMissing(database, 'invoices', 'payment_mode', 'TEXT');
  addColumnIfMissing(database, 'invoices', 'is_settled', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(database, 'sync_outbox_server', 'updated_at', 'INTEGER');

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_business_created
      ON orders(outlet_id, business_date, created_at DESC, order_id);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_business_settled
      ON orders(outlet_id, business_date, is_settled, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_status_updated
      ON orders(outlet_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_businesskey
      ON orders(outlet_id, business_date_key, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_table_status
      ON orders(outlet_id, table_number, status, is_settled);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_invoice_no
      ON orders(outlet_id, invoice_no);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_settled_status_created
      ON orders(outlet_id, is_settled, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_created_desc
      ON orders(outlet_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_updated_desc
      ON orders(outlet_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_order_items_outlet_order
      ON order_items(outlet_id, order_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_outlet_order_void
      ON order_items(outlet_id, order_id, is_voided);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_outlet_issued
      ON invoices(outlet_id, issued_at, invoice_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_outlet_business_issued
      ON invoices(outlet_id, business_date, issued_at DESC);
    CREATE INDEX IF NOT EXISTS idx_payments_outlet_order_created
      ON payments(outlet_id, order_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_audit_outlet_entity_created
      ON audit_events(outlet_id, entity_type, entity_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_print_jobs_station_fifo
      ON print_jobs(outlet_id, station, state, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_fifo
      ON sync_outbox(outlet_id, state, next_attempt_at, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_dependency
      ON sync_outbox(outlet_id, depends_on_event_id, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_server_fifo
      ON sync_outbox_server(outlet_id, state, next_attempt_at, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_table_seats_outlet_order
      ON table_seats(outlet_id, order_id);
    CREATE INDEX IF NOT EXISTS idx_daily_sales_reports_outlet_date
      ON daily_sales_reports(outlet_id, date_key DESC);
    CREATE INDEX IF NOT EXISTS idx_menu_items_outlet_category_status
      ON menu_items(outlet_id, category_id, status);
    CREATE INDEX IF NOT EXISTS idx_categories_outlet_sort
      ON categories(outlet_id, sort_order);
  `);
}

function verifySqliteFile(candidatePath) {
  let testDb = null;
  try {
    if (!fs.existsSync(candidatePath)) return false;
    const stat = fs.statSync(candidatePath);
    if (stat.size <= 0) return false;
    testDb = new DatabaseSync(candidatePath, { readOnly: true });
    const qc = testDb.prepare('PRAGMA quick_check(1)').get();
    if (!qc || qc.quick_check !== 'ok') return false;
    const hasOrders = testDb.prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='orders'"
    ).get();
    return Boolean(hasOrders);
  } catch {
    return false;
  } finally {
    try { testDb?.close(); } catch {}
  }
}

function findLatestVerifiedBackup(backupDir) {
  try {
    if (!fs.existsSync(backupDir)) return null;
    const candidates = fs.readdirSync(backupDir)
      .filter((name) => /^flowpos-(?:manual-|pre-restore-)?\d.*\.sqlite3$/i.test(name))
      .map((name) => {
        const fullPath = path.join(backupDir, name);
        const mtimeMs = fs.statSync(fullPath).mtimeMs;
        return { fullPath, mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (const c of candidates) {
      if (verifySqliteFile(c.fullPath)) {
        return c.fullPath;
      }
    }
    return null;
  } catch {
    return null;
  }
}

function preserveCorruptedDb(filePath, backupDir) {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(backupDir, `corrupted-${stamp}.sqlite3`);
  try { fs.copyFileSync(filePath, dest); } catch {}
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${filePath}${suffix}`;
    if (fs.existsSync(sidecar)) {
      try { fs.copyFileSync(sidecar, `${dest}${suffix}`); } catch {}
      try { fs.unlinkSync(sidecar); } catch {}
    }
  }
  return dest;
}

function hasPriorCorruptedBackup(backupDir) {
  try {
    if (!fs.existsSync(backupDir)) return false;
    return fs.readdirSync(backupDir).some((n) => /^corrupted-.*\.sqlite3$/i.test(n));
  } catch {
    return false;
  }
}

function initialize(filePath, options = {}) {
  databasePath = filePath;
  lastRecoveryInfo = null;
  const dataDir = path.dirname(databasePath);
  const backupDir = path.join(dataDir, 'backups');
  const provisionedMarkerPath = path.join(dataDir, '.flowpos-provisioned.json');
  const installMarkerPath = options.installMarkerPath
    || process.env.FLOWPOS_INSTALL_MARKER_PATH
    || path.join(os.homedir(), '.flowpos', 'install-state.json');
  const allowFreshInit = Boolean(options.allowFreshInit);
  const dbExists = fs.existsSync(databasePath);

  if (dbExists && !allowFreshInit) {
    let isHealthy = false;
    let checkDb = null;
    try {
      const stat = fs.statSync(databasePath);
      if (stat.size > 0) {
        checkDb = new DatabaseSync(databasePath);
        const qc = checkDb.prepare('PRAGMA quick_check(1)').get();
        isHealthy = Boolean(qc && qc.quick_check === 'ok');
      }
    } catch {
      isHealthy = false;
    } finally {
      try { checkDb?.close(); } catch {}
    }

    if (!isHealthy) {
      const damagedBackupPath = preserveCorruptedDb(databasePath, backupDir);
      const latestBackup = findLatestVerifiedBackup(backupDir);
      if (latestBackup) {
        fs.copyFileSync(latestBackup, databasePath);
        lastRecoveryInfo = {
          recovered: true,
          reason: 'corrupted_db_restored',
          fromBackup: latestBackup,
          damagedBackupPath,
        };
      } else {
        throw new Error(JSON.stringify({
          code: 'DATABASE_RECOVERY_REQUIRED',
          needsCloudRecovery: true,
          damagedBackupPath,
          reason: 'corrupted_db_no_backup',
          message: 'Local SQLite database is corrupted and no valid local backup snapshot was found.',
        }));
      }
    }
  } else if (!dbExists && !allowFreshInit) {
    const latestBackup = findLatestVerifiedBackup(backupDir);
    if (latestBackup) {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.copyFileSync(latestBackup, databasePath);
      lastRecoveryInfo = {
        recovered: true,
        reason: 'missing_db_restored',
        fromBackup: latestBackup,
      };
    } else if (
      fs.existsSync(provisionedMarkerPath)
      || hasPriorCorruptedBackup(backupDir)
      || (installMarkerPath && fs.existsSync(installMarkerPath))
    ) {
      const wipedReason = installMarkerPath && fs.existsSync(installMarkerPath) && !fs.existsSync(provisionedMarkerPath)
        ? 'data_dir_wiped_no_backup'
        : 'missing_db_no_backup';
      throw new Error(JSON.stringify({
        code: 'DATABASE_RECOVERY_REQUIRED',
        needsCloudRecovery: true,
        reason: wipedReason,
        message: 'Existing restaurant database and local backups are missing. Recovery is required.',
      }));
    }
  }

  fs.mkdirSync(dataDir, { recursive: true });
  database = new DatabaseSync(databasePath);
  configureDatabase(database);
  ensureSchema();
  for (const marker of [provisionedMarkerPath, installMarkerPath]) {
    if (!marker) continue;
    try {
      fs.mkdirSync(path.dirname(marker), { recursive: true });
      if (!fs.existsSync(marker)) {
        fs.writeFileSync(marker, JSON.stringify({ provisioned: true, provisionedAt: Date.now() }));
      }
    } catch {
      // Non-fatal marker write
    }
  }
  database.prepare(
    `INSERT INTO outlets(outlet_id,name,created_at,updated_at)
     VALUES('desktop-pos','Desktop POS',?,?)
     ON CONFLICT(outlet_id) DO NOTHING`,
  ).run(Date.now(), Date.now());
  database.prepare(
    `UPDATE print_jobs
     SET state='Queued', dispatch_after=0
     WHERE outlet_id='desktop-pos'
       AND state='Dispatched'
       AND (dispatched_at IS NULL OR dispatched_at < ?)`,
  ).run(Date.now() - 300000);
  return { ok: true, path: databasePath, recovery: lastRecoveryInfo };
}

async function handleMessage(message) {
  if (message.type === 'initialize') {
    return initialize(message.path, {
      installMarkerPath: message.installMarkerPath,
      allowFreshInit: message.allowFreshInit,
    });
  }
  if (message.type === 'verify-backup-file') {
    return { ok: verifySqliteFile(message.path) };
  }
  if (!database) throw new Error('SQLite worker is not initialized');

  if (message.type === 'health') {
    const integrity = database.prepare('PRAGMA quick_check').get();
    const journal = database.prepare('PRAGMA journal_mode').get();
    const sync = database.prepare('PRAGMA synchronous').get();
    const foreignKeys = database.prepare('PRAGMA foreign_keys').get();
    return {
      ok: integrity.quick_check === 'ok',
      integrity: integrity.quick_check,
      journalMode: journal.journal_mode,
      synchronous: sync.synchronous,
      foreignKeys: foreignKeys.foreign_keys,
    };
  }

  if (message.type === 'save-offline-order') {
    const order = message.order || {};
    if (!order.id || !order.idempotencyKey) {
      throw new Error('Offline order requires id and idempotencyKey');
    }
    const now = Date.now();
    const outletId = 'desktop-pos';
    // Ensure the outlet row exists before any FK-dependent operations
    // This fixes FOREIGN KEY constraint failure for existing databases
    // that were created before the outlet insertion was added
    database.prepare(
      `INSERT INTO outlets(outlet_id,name,created_at,updated_at)
       VALUES(?,?,?,?)
       ON CONFLICT(outlet_id) DO NOTHING`,
    ).run(outletId, 'Desktop POS', now, now);
    const orderId = String(order.id).slice(0, 100);
    const idempotencyKey = String(order.idempotencyKey).slice(0, 200);
    const rupeesToPaise = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
    };
    const businessDate = String(order.businessDateKey || getBusinessDateKey(Number(order.createdAt) || now));
    const items = Array.isArray(order.items) ? order.items.slice(0, 100) : [];
    const rawSeat = order.seatNumber
      ? String(order.seatNumber).trim().toUpperCase().slice(0, 50)
      : (/^(?:TT|Client\s*)(\d+)$/i.test(String(order.customerName || '').trim())
          ? `TT${String(order.customerName).trim().match(/^(?:TT|Client\s*)(\d+)$/i)[1]}`
          : null);
    const rawCustomer = order.customerName
      ? String(order.customerName).trim().slice(0, 100)
      : rawSeat;

    database.exec('BEGIN IMMEDIATE');
    try {
      // Allocate real sequential invoice number atomically if missing, temporary, or already taken by another order
      const existingOrderRow = database.prepare(
        `SELECT invoice_no FROM orders WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);
      let invoiceNo = String(existingOrderRow?.invoice_no || order.invoiceNo || '').trim().slice(0, 100);
      let needsFreshInvoice = !invoiceNo || invoiceNo.startsWith('INV-OFF-');
      if (!needsFreshInvoice) {
        const collision = database.prepare(
          `SELECT order_id FROM orders WHERE outlet_id = ? AND invoice_no = ? AND order_id != ? LIMIT 1`
        ).get(outletId, invoiceNo, orderId);
        if (collision) {
          needsFreshInvoice = true;
        }
      }
      if (needsFreshInvoice) {
        const nextVal = getMaxCommittedInvoiceSeq(database, outletId, businessDate) + 1;
        invoiceNo = formatInvoiceNo(businessDate, nextVal);
        database.prepare(
          `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
           VALUES (?, 'POS', ?, ?, ?)
           ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
             last_value = MAX(invoice_counters.last_value, excluded.last_value),
             updated_at = excluded.updated_at`,
        ).run(outletId, businessDate, nextVal, now);
      } else {
        const seq = parseInvoiceSeqForDate(invoiceNo, businessDate);
        if (seq > 0) {
          database.prepare(
            `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
             VALUES (?, 'POS', ?, ?, ?)
             ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
               last_value = MAX(invoice_counters.last_value, excluded.last_value),
               updated_at = excluded.updated_at`,
          ).run(outletId, businessDate, seq, now);
        }
      }
      const invoiceId = invoiceNo ? `INV-${invoiceNo}` : `INV-${orderId}`;
      const orderToStore = { ...order, invoiceNo, seatNumber: rawSeat, customerName: rawCustomer, businessDateKey: businessDate };

      database.prepare(
        `INSERT INTO orders(
          outlet_id,order_id,idempotency_key,table_number,seat_number,
          customer_name,customer_phone,waiter_name,order_type,status,
          source,business_date,business_date_key,subtotal_paise,discount_paise,tax_paise,packing_paise,
          round_off_paise,total_paise,payment_mode,split_payment_json,notes,guest_count,
          token_number,kot_batches_json,metadata_json,is_settled,created_at,updated_at,
          settled_at,cancelled_at,invoice_id,invoice_no
        ) VALUES(
          $outletId,$orderId,$idempotencyKey,$tableNumber,$seatNumber,
          $customerName,$customerPhone,$waiterName,$orderType,$status,
          $source,$businessDate,$businessDate,$subtotalPaise,$discountPaise,$taxPaise,$packingPaise,
          $roundOffPaise,$totalPaise,$paymentMode,$splitPaymentJson,$notes,$guestCount,
          $tokenNumber,$kotBatchesJson,$metadataJson,$isSettled,$createdAt,$updatedAt,
          $settledAt,$cancelledAt,$invoiceId,$invoiceNo
        )
        ON CONFLICT(outlet_id,order_id) DO UPDATE SET
          seat_number=COALESCE(excluded.seat_number, orders.seat_number),
          customer_name=COALESCE(excluded.customer_name, orders.customer_name),
          customer_phone=COALESCE(excluded.customer_phone, orders.customer_phone),
          waiter_name=COALESCE(excluded.waiter_name, orders.waiter_name),
          status=excluded.status,
          subtotal_paise=excluded.subtotal_paise,
          discount_paise=excluded.discount_paise,
          tax_paise=excluded.tax_paise,
          packing_paise=excluded.packing_paise,
          round_off_paise=excluded.round_off_paise,
          total_paise=excluded.total_paise,
          payment_mode=excluded.payment_mode,
          split_payment_json=COALESCE(excluded.split_payment_json, orders.split_payment_json),
          notes=COALESCE(excluded.notes, orders.notes),
          token_number=COALESCE(excluded.token_number, orders.token_number),
          kot_batches_json=COALESCE(excluded.kot_batches_json, orders.kot_batches_json),
          metadata_json=excluded.metadata_json,
          is_settled=excluded.is_settled,
          updated_at=excluded.updated_at,
          settled_at=excluded.settled_at,
          cancelled_at=excluded.cancelled_at,
          invoice_id=COALESCE(orders.invoice_id, excluded.invoice_id),
          invoice_no=COALESCE(orders.invoice_no, excluded.invoice_no),
          version=orders.version+1`,
      ).run({
        outletId,
        orderId,
        idempotencyKey,
        tableNumber: String(order.tableNumber || '').slice(0, 50),
        seatNumber: rawSeat,
        customerName: rawCustomer,
        customerPhone: order.customerPhone ? String(order.customerPhone).slice(0, 30) : null,
        waiterName: order.waiterName ? String(order.waiterName).slice(0, 100) : null,
        orderType: order.orderType === 'Takeaway' ? 'Takeaway' : 'Dine-In',
        status: String(order.status || 'New').slice(0, 30),
        source: String(order.source || 'pos').slice(0, 30),
        businessDate,
        subtotalPaise: rupeesToPaise(order.subtotal),
        discountPaise: rupeesToPaise(order.discountAmount),
        taxPaise: rupeesToPaise(order.taxAmount),
        packingPaise: rupeesToPaise(order.packingCharge),
        roundOffPaise: rupeesToPaise(order.roundOff),
        totalPaise: rupeesToPaise(order.totalAmount),
        paymentMode: String(order.paymentMode || 'Pending').slice(0, 30),
        splitPaymentJson: order.splitPayment ? JSON.stringify(order.splitPayment) : null,
        notes: order.notes ? String(order.notes).slice(0, 500) : null,
        guestCount: order.guestCount ? Number(order.guestCount) : null,
        tokenNumber: order.tokenNumber ? String(order.tokenNumber).slice(0, 20) : null,
        kotBatchesJson: Array.isArray(order.kotBatches) ? JSON.stringify(order.kotBatches) : null,
        metadataJson: JSON.stringify({
          tableNumber: order.tableNumber,
          seatNumber: rawSeat,
          customerName: rawCustomer,
          waiterName: order.waiterName,
          tokenNumber: order.tokenNumber,
        }),
        isSettled: order.isSettled ? 1 : 0,
        createdAt: Number(order.createdAt) || now,
        updatedAt: Number(order.updatedAt) || Number(order.createdAt) || now,
        settledAt: Number(order.settledAt) || null,
        cancelledAt: Number(order.cancelledAt) || null,
        invoiceId,
        invoiceNo,
      });

      if (invoiceNo) {
        database.prepare(
          `INSERT INTO invoices(
            outlet_id,invoice_id,invoice_no,order_id,business_date,subtotal_paise,
            discount_paise,tax_paise,packing_paise,round_off_paise,total_paise,
            payment_mode,is_settled,snapshot_json,issued_at
          ) VALUES(
            $outletId,$invoiceId,$invoiceNo,$orderId,$businessDate,$subtotalPaise,
            $discountPaise,$taxPaise,$packingPaise,$roundOffPaise,$totalPaise,
            $paymentMode,$isSettled,$snapshotJson,$issuedAt
          ) ON CONFLICT(outlet_id,invoice_id) DO UPDATE SET
            subtotal_paise = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.subtotal_paise ELSE invoices.subtotal_paise END,
            discount_paise = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.discount_paise ELSE invoices.discount_paise END,
            tax_paise = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.tax_paise ELSE invoices.tax_paise END,
            packing_paise = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.packing_paise ELSE invoices.packing_paise END,
            round_off_paise = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.round_off_paise ELSE invoices.round_off_paise END,
            total_paise = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.total_paise ELSE invoices.total_paise END,
            payment_mode = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.payment_mode ELSE invoices.payment_mode END,
            is_settled = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.is_settled ELSE invoices.is_settled END,
            snapshot_json = CASE WHEN invoices.order_id = excluded.order_id THEN excluded.snapshot_json ELSE invoices.snapshot_json END`,
        ).run({
          outletId,
          invoiceId,
          invoiceNo,
          orderId,
          businessDate,
          subtotalPaise: rupeesToPaise(order.subtotal),
          discountPaise: rupeesToPaise(order.discountAmount),
          taxPaise: rupeesToPaise(order.taxAmount),
          packingPaise: rupeesToPaise(order.packingCharge),
          roundOffPaise: rupeesToPaise(order.roundOff),
          totalPaise: rupeesToPaise(order.totalAmount),
          paymentMode: String(order.paymentMode || 'Pending').slice(0, 30),
          isSettled: order.isSettled ? 1 : 0,
          snapshotJson: JSON.stringify(orderToStore),
          issuedAt: Number(order.createdAt) || now,
        });
      }

      // Advance takeaway token counter monotonically if order carries a tokenNumber
      if (order.orderType === 'Takeaway' && order.tokenNumber) {
        const tokSeq = parseInt(String(order.tokenNumber).replace(/\D/g, ''), 10);
        if (Number.isFinite(tokSeq) && tokSeq > 0) {
          database.prepare(
            `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
             VALUES (?, 'TOKEN', ?, ?, ?)
             ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
               last_value = MAX(invoice_counters.last_value, excluded.last_value),
               updated_at = excluded.updated_at`,
          ).run(outletId, businessDate, tokSeq, now);
        }
      }

      // Keep table_seats aligned when Dine-In order has an explicit seat
      if (order.orderType !== 'Takeaway' && order.tableNumber && rawSeat) {
        const cleanTable = String(order.tableNumber).replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').replace(/^0+(\d+)/, '$1').trim();
        if (cleanTable) {
          database.prepare(
            `INSERT INTO table_seats(outlet_id, table_number, seat_number, order_id, status, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(outlet_id, table_number, seat_number) DO UPDATE SET
               order_id = excluded.order_id,
               status = excluded.status,
               updated_at = excluded.updated_at`,
          ).run(outletId, cleanTable, rawSeat, order.isSettled ? null : orderId, order.isSettled ? 'Available' : 'Occupied', now);
        }
      }

      database.prepare(
        `DELETE FROM order_items WHERE outlet_id=$outletId AND order_id=$orderId`,
      ).run({ outletId, orderId });
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        database.prepare(
          `INSERT INTO order_items(
            outlet_id,order_id,line_id,item_id,name,unit_price_paise,quantity,kitchen,
            is_voided,is_promo_free,metadata_json
          ) VALUES(
            $outletId,$orderId,$lineId,$itemId,$name,$unitPricePaise,$quantity,$kitchen,
            $isVoided,$isPromoFree,$metadataJson
          )`,
        ).run({
          outletId,
          orderId,
          lineId: `${orderId}:${index + 1}`,
          itemId: Number(item.id) || null,
          name: String(item.name || 'Item').slice(0, 100),
          unitPricePaise: rupeesToPaise(item.price),
          quantity: Math.max(1, Math.min(99, Number(item.quantity) || 1)),
          kitchen: item.kitchen ? String(item.kitchen).slice(0, 30) : null,
          isVoided: item.isVoided ? 1 : 0,
          isPromoFree: item.isPromoFree ? 1 : 0,
          metadataJson: JSON.stringify(item),
        });
      }

      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence
         FROM sync_outbox WHERE outlet_id=$outletId`,
      ).get({ outletId });
      const eventId = `sync-${idempotencyKey}`;
      database.prepare(
        `INSERT INTO sync_outbox(
          outlet_id,event_id,sequence_no,entity_type,entity_id,operation,payload_json,
          state,retry_count,next_attempt_at,created_at,updated_at
        ) VALUES(
          $outletId,$eventId,$sequenceNo,'order',$orderId,'upsert',$payloadJson,
          'Pending',0,0,$now,$now
        ) ON CONFLICT(outlet_id,event_id) DO UPDATE SET
          payload_json=excluded.payload_json,
          updated_at=excluded.updated_at`,
      ).run({
        outletId,
        eventId,
        sequenceNo: Number(sequenceRow.next_sequence),
        orderId,
        payloadJson: JSON.stringify(orderToStore),
        now,
      });
      database.prepare(
        `INSERT INTO idempotency_keys(
          outlet_id,idempotency_key,operation,entity_type,entity_id,response_json,created_at
        ) VALUES(
          $outletId,$idempotencyKey,'upsert-order','order',$orderId,NULL,$now
        ) ON CONFLICT(outlet_id,idempotency_key) DO NOTHING`,
      ).run({ outletId, idempotencyKey, orderId, now });
      database.exec('COMMIT');
      return { ok: true, eventId, invoiceNo };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'get-pending-sync') {
    const limit = Math.max(1, Math.min(20, Number(message.limit) || 20));
    return database.prepare(
      `SELECT event_id, sequence_no, entity_type, entity_id, operation, payload_json,
              retry_count, next_attempt_at, last_error, created_at
       FROM sync_outbox
       WHERE outlet_id='desktop-pos'
         AND state IN ('Pending','Retry')
         AND next_attempt_at <= ?
       ORDER BY sequence_no ASC
       LIMIT ?`,
    ).all(Date.now(), limit).map((row) => ({
      ...row,
      payload: JSON.parse(row.payload_json),
    }));
  }

  if (message.type === 'get-pending-server-sync') {
    const limit = Math.max(1, Math.min(20, Number(message.limit) || 20));
    return database.prepare(
      `SELECT event_id, sequence_no, entity_type, entity_id, operation, payload_json,
              retry_count, next_attempt_at, last_error, created_at
       FROM sync_outbox_server
       WHERE outlet_id='desktop-pos'
         AND state IN ('Pending','Retry')
         AND next_attempt_at <= ?
       ORDER BY sequence_no ASC
       LIMIT ?`,
    ).all(Date.now(), limit).map((row) => ({
      ...row,
      payload: JSON.parse(row.payload_json),
    }));
  }

  if (message.type === 'ack-sync') {
    const eventId = String(message.eventId || '').slice(0, 200);
    if (!eventId) throw new Error('eventId is required');
    database.exec('BEGIN IMMEDIATE');
    try {
      const outboxRow = database.prepare(
        `SELECT entity_type, entity_id, created_at, payload_json FROM sync_outbox
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).get(eventId);
      database.prepare(
        `UPDATE sync_outbox SET state='Acknowledged', acknowledged_at=?, updated_at=?
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).run(Date.now(), Date.now(), eventId);
      database.prepare(
        `INSERT INTO sync_acknowledgments(
          outlet_id,event_id,remote_id,server_version,acknowledged_at
        ) VALUES('desktop-pos',?,?,NULL,?)
        ON CONFLICT(outlet_id,event_id) DO UPDATE SET
          remote_id=excluded.remote_id,
          acknowledged_at=excluded.acknowledged_at`,
      ).run(eventId, message.remoteId ? String(message.remoteId).slice(0, 200) : null, Date.now());
      if (outboxRow && outboxRow.entity_type === 'order' && outboxRow.entity_id) {
        let payloadUpdatedAt = 0;
        try {
          const parsed = JSON.parse(outboxRow.payload_json || '{}');
          payloadUpdatedAt = Number(parsed?.updatedAt || parsed?.settledAt || 0);
        } catch {}
        const eventRevision = Math.max(payloadUpdatedAt, Number(outboxRow.created_at || 0));
        database.prepare(
          `UPDATE orders SET synced_at = updated_at
           WHERE outlet_id='desktop-pos' AND order_id=? AND updated_at <= ?`,
        ).run(outboxRow.entity_id, eventRevision);
      }
      database.exec('COMMIT');
      return { ok: true };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'retry-sync') {
    const eventId = String(message.eventId || '').slice(0, 200);
    if (!eventId) throw new Error('eventId is required');
    const retryRow = database.prepare(
      `SELECT retry_count FROM sync_outbox
       WHERE outlet_id='desktop-pos' AND event_id=?`,
    ).get(eventId);
    if (!retryRow) throw new Error('Sync event not found');
    const retryCount = Number(retryRow.retry_count) + 1;
    if (retryCount >= 10) {
      database.prepare(
        `UPDATE sync_outbox SET state='Quarantined', retry_count=?, last_error=?, updated_at=?
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).run(retryCount, String(message.error || '').slice(0, 500), Date.now(), eventId);
    } else {
      const baseDelay = Math.min(300000, 1000 * (2 ** Math.min(retryCount - 1, 8)));
      const nextAttemptAt = Date.now() + baseDelay;
      database.prepare(
        `UPDATE sync_outbox SET state='Retry', retry_count=?, next_attempt_at=?,
                last_error=?, updated_at=?
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).run(retryCount, nextAttemptAt, String(message.error || '').slice(0, 500), Date.now(), eventId);
    }
    return { ok: true, retryCount };
  }

  if (message.type === 'get-quarantined-sync') {
    return database.prepare(
      `SELECT event_id, sequence_no, entity_type, entity_id, payload_json,
              retry_count, last_error, created_at, updated_at
       FROM sync_outbox
       WHERE outlet_id='desktop-pos' AND state='Quarantined'
       ORDER BY sequence_no ASC
       LIMIT ?`,
    ).all(Math.max(1, Math.min(100, Number(message.limit) || 100))).map((row) => ({
      ...row,
      payload: JSON.parse(row.payload_json),
    }));
  }

  if (message.type === 'requeue-sync') {
    const eventId = String(message.eventId || '').slice(0, 200);
    if (!eventId) throw new Error('eventId is required');
    const result = database.prepare(
      `UPDATE sync_outbox
       SET state='Pending', retry_count=0, next_attempt_at=0,
           last_error=NULL, updated_at=?
       WHERE outlet_id='desktop-pos' AND event_id=? AND state='Quarantined'`,
    ).run(Date.now(), eventId);
    return { ok: result.changes === 1 };
  }

  // ============================================================
  // SYNC_OUTBOX_SERVER HANDLERS (Migration v2 - SQLite-server sync)
  // These handlers operate on the sync_outbox_server table which
  // is used for server-side sync reconciliation events
  // ============================================================

  if (message.type === 'ack-sync-server') {
    const eventId = String(message.eventId || '').slice(0, 200);
    if (!eventId) throw new Error('eventId is required');
    database.exec('BEGIN IMMEDIATE');
    try {
      database.prepare(
        `UPDATE sync_outbox_server SET state='Acknowledged', updated_at=?
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).run(Date.now(), eventId);
      database.exec('COMMIT');
      return { ok: true };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'retry-sync-server') {
    const eventId = String(message.eventId || '').slice(0, 200);
    if (!eventId) throw new Error('eventId is required');
    const retryRow = database.prepare(
      `SELECT retry_count FROM sync_outbox_server
       WHERE outlet_id='desktop-pos' AND event_id=?`,
    ).get(eventId);
    if (!retryRow) throw new Error('Sync event not found');
    const retryCount = Number(retryRow.retry_count) + 1;
    if (retryCount >= 10) {
      database.prepare(
        `UPDATE sync_outbox_server SET state='Quarantined', retry_count=?, last_error=?, updated_at=?
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).run(retryCount, String(message.error || '').slice(0, 500), Date.now(), eventId);
    } else {
      const baseDelay = Math.min(300000, 1000 * (2 ** Math.min(retryCount - 1, 8)));
      const nextAttemptAt = Date.now() + baseDelay;
      database.prepare(
        `UPDATE sync_outbox_server SET state='Retry', retry_count=?, next_attempt_at=?,
                last_error=?, updated_at=?
         WHERE outlet_id='desktop-pos' AND event_id=?`,
      ).run(retryCount, nextAttemptAt, String(message.error || '').slice(0, 500), Date.now(), eventId);
    }
    return { ok: true, retryCount };
  }

  if (message.type === 'get-quarantined-sync-server') {
    const limit = Math.max(1, Math.min(100, Number(message.limit) || 100));
    return database.prepare(
      `SELECT event_id, sequence_no, entity_type, entity_id, payload_json,
              retry_count, last_error, created_at, updated_at
       FROM sync_outbox_server
       WHERE outlet_id='desktop-pos' AND state='Quarantined'
       ORDER BY sequence_no ASC
       LIMIT ?`,
    ).all(limit).map((row) => ({
      ...row,
      payload: JSON.parse(row.payload_json),
    }));
  }

  if (message.type === 'requeue-sync-server') {
    const eventId = String(message.eventId || '').slice(0, 200);
    if (!eventId) throw new Error('eventId is required');
    const result = database.prepare(
      `UPDATE sync_outbox_server
       SET state='Pending', retry_count=0, next_attempt_at=NULL,
           last_error=NULL, updated_at=?
       WHERE outlet_id='desktop-pos' AND event_id=? AND state='Quarantined'`,
    ).run(Date.now(), eventId);
    return { ok: result.changes === 1 };
  }

  if (message.type === 'enqueue-print') {
    const job = message.job || {};
    const station = String(job.station || 'FrontDesk').slice(0, 30);
    const idempotencyKey = String(job.idempotencyKey || '').slice(0, 200);
    if (!idempotencyKey) throw new Error('Print idempotencyKey is required');
    const now = Date.now();
    const sequenceRow = database.prepare(
      `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence
       FROM print_jobs WHERE outlet_id='desktop-pos' AND station=?`,
    ).get(station);
    database.prepare(
      `INSERT INTO print_jobs(
        outlet_id,job_id,station,idempotency_key,payload_json,state,sequence_no,
        dispatch_after,attempts,created_at
      ) VALUES(
        'desktop-pos',?,?,?,?, 'Queued',?,0,0,?
      ) ON CONFLICT(outlet_id,idempotency_key) DO NOTHING`,
    ).run(
      String(job.jobId || `PRINT-${now}-${idempotencyKey.slice(-8)}`).slice(0, 200),
      station,
      idempotencyKey,
      String(job.payloadJson || '').slice(0, 2 * 1024 * 1024),
      Number(sequenceRow.next_sequence),
      now,
    );
    return { ok: true };
  }

  if (message.type === 'get-recoverable-print') {
    return database.prepare(
      `SELECT job_id, station, idempotency_key, payload_json, sequence_no, attempts
       FROM print_jobs
       WHERE outlet_id='desktop-pos'
         AND state IN ('Queued','DispatchedUncertain','Failed')
         AND attempts < 10
       ORDER BY station ASC, sequence_no ASC
       LIMIT ?`,
    ).all(Math.max(1, Math.min(20, Number(message.limit) || 20)));
  }

  if (message.type === 'mark-print') {
    const jobId = String(message.jobId || '').slice(0, 200);
    if (!jobId) throw new Error('Print jobId is required');
    const allowedStates = new Set(['Queued', 'Dispatched', 'DispatchedUncertain', 'Confirmed', 'Failed']);
    const state = allowedStates.has(message.state) ? message.state : 'Failed';
    const now = Date.now();
    const result = database.prepare(
      `UPDATE print_jobs
       SET state=?, attempts=attempts+1,
           dispatched_at=CASE WHEN ?='Dispatched' THEN ? ELSE dispatched_at END,
           confirmed_at=CASE WHEN ?='Confirmed' THEN ? ELSE confirmed_at END,
           last_error=?
       WHERE outlet_id='desktop-pos' AND idempotency_key=?`,
    ).run(
      state,
      state,
      now,
      state,
      now,
      message.error ? String(message.error).slice(0, 500) : null,
      jobId,
    );
    return { ok: result.changes > 0 };
  }

  if (message.type === 'query') {
    const statement = database.prepare(message.sql);
    return statement.all(message.params || {});
  }

  if (message.type === 'get') {
    return database.prepare(message.sql).get(message.params || {}) || null;
  }

  if (message.type === 'run') {
    const result = database.prepare(message.sql).run(message.params || {});
    return {
      changes: result.changes,
      lastInsertRowid: String(result.lastInsertRowid),
    };
  }

  if (message.type === 'transaction') {
    database.exec('BEGIN IMMEDIATE');
    try {
      const results = [];
      for (const operation of message.operations || []) {
        const statement = database.prepare(operation.sql);
        if (operation.kind === 'query') {
          results.push(statement.all(operation.params || {}));
        } else if (operation.kind === 'get') {
          results.push(statement.get(operation.params || {}) || null);
        } else {
          const result = statement.run(operation.params || {});
          results.push({ changes: result.changes, lastInsertRowid: String(result.lastInsertRowid) });
        }
      }
      database.exec('COMMIT');
      return results;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'backup') {
    await backup(database, message.destination);
    return { ok: true, path: message.destination };
  }

  // ============================================================
  // NEW OPERATIONS FOR SQLITE-FIRST POS ARCHITECTURE
  // ============================================================

  if (message.type === 'get-active-orders') {
    const limit = Math.max(1, Math.min(2000, Number(message.limit) || 500));
    const includeSettled = Boolean(message.includeSettled);
    const businessDateKey = message.businessDateKey ? String(message.businessDateKey).trim() : '';
    const outletId = 'desktop-pos';

    let whereClause = `WHERE outlet_id = ? AND (status NOT IN ('Cancelled','Completed') OR is_settled = 0)`;
    const params = [outletId];
    if (includeSettled) {
      if (businessDateKey) {
        whereClause = `WHERE outlet_id = ? AND (COALESCE(business_date_key, business_date) = ? OR (is_settled = 0 AND LOWER(status) NOT IN ('cancelled','canceled','completed')))`;
        params.push(businessDateKey);
      } else {
        whereClause = `WHERE outlet_id = ?`;
      }
    }
    params.push(limit);

    const orders = database.prepare(
      `SELECT
        order_id as id, idempotency_key as idempotencyKey, table_number as tableNumber,
        seat_number as seatNumber, customer_name as customerName, customer_phone as customerPhone,
        waiter_name as waiterName, order_type as orderType, status, source,
        COALESCE(business_date_key, business_date) as businessDateKey,
        subtotal_paise as subtotal, discount_paise as discountAmount, tax_paise as taxAmount,
        packing_paise as packingCharge, round_off_paise as roundOff, total_paise as totalAmount,
        payment_mode as paymentMode, split_payment_json as splitPaymentJson,
        notes, cancel_reason as cancelReason, guest_count as guestCount,
        token_number as tokenNumber, kot_batches_json as kotBatchesJson, metadata_json as metadataJson,
        is_settled as isSettled, created_at as createdAt, updated_at as updatedAt,
        settled_at as settledAt, cancelled_at as cancelledAt,
        invoice_id as invoiceId, invoice_no as invoiceNo, synced_at as syncedAt
       FROM orders
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT ?`
    ).all(...params);

    const itemsByOrder = new Map();
    if (orders.length > 0) {
      const orderIds = orders.map((o) => o.id);
      const CHUNK_SIZE = 400;
      for (let i = 0; i < orderIds.length; i += CHUNK_SIZE) {
        const chunk = orderIds.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        const items = database.prepare(
          `SELECT outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity,
                  kitchen, is_voided, is_promo_free, metadata_json
           FROM order_items
           WHERE outlet_id = ? AND order_id IN (${placeholders})
           ORDER BY line_id ASC`
        ).all(outletId, ...chunk);

        for (const item of items) {
          const meta = safeParseJson(item.metadata_json, {});
          const list = itemsByOrder.get(item.order_id) || [];
          list.push({
        ...meta,
        id: item.item_id ?? meta.id ?? item.line_id,
        lineId: item.line_id,
        name: item.name,
        price: item.unit_price_paise / 100,
        quantity: item.quantity,
        kitchen: item.kitchen ?? meta.kitchen ?? null,
        isVoided: Boolean(item.is_voided),
        isPromoFree: Boolean(item.is_promo_free),
        metadata: meta,
      });
          itemsByOrder.set(item.order_id, list);
        }
      }
    }

    return orders.map(o => {
      const meta = safeParseJson(o.metadataJson, {});
      const seatNumber = o.seatNumber || meta.seatNumber || null;
      const customerName = o.customerName || meta.customerName || seatNumber || null;
      return {
        ...meta,
        id: o.id,
        idempotencyKey: o.idempotencyKey,
        tableNumber: o.tableNumber,
        seatNumber,
        customerName,
        customerPhone: o.customerPhone || meta.customerPhone || null,
        waiterName: o.waiterName || meta.waiterName || null,
        orderType: o.orderType,
        status: o.status,
        source: o.source,
        businessDateKey: o.businessDateKey,
        subtotal: o.subtotal / 100,
        discountAmount: o.discountAmount / 100,
        taxAmount: o.taxAmount / 100,
        packingCharge: o.packingCharge / 100,
        roundOff: o.roundOff / 100,
        totalAmount: o.totalAmount / 100,
        paymentMode: o.paymentMode,
        splitPayment: safeParseJson(o.splitPaymentJson, null),
        notes: o.notes || null,
        cancelReason: o.cancelReason || null,
        guestCount: o.guestCount ?? null,
        tokenNumber: o.tokenNumber || meta.tokenNumber || null,
        kotBatches: safeParseJson(o.kotBatchesJson, []),
        isSettled: Boolean(o.isSettled),
        createdAt: o.createdAt,
        updatedAt: o.updatedAt,
        settledAt: o.settledAt,
        cancelledAt: o.cancelledAt,
        invoiceId: o.invoiceId,
        invoiceNo: o.invoiceNo || (o.invoiceId ? String(o.invoiceId).replace(/^INV-/, '') : null),
        syncedAt: o.syncedAt || null,
        items: itemsByOrder.get(o.id) || [],
      };
    });
  }

  if (message.type === 'settle-order') {
    const { orderId, paymentMode, splitPayment, customInvoiceNo, updatedData } = message.payload || {};
    if (!orderId) throw new Error('orderId is required');

    const outletId = 'desktop-pos';
    const now = Date.now();
    const rupeesToPaise = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
    };

    database.exec('BEGIN IMMEDIATE');
    try {
      const existingOrder = database.prepare(
        `SELECT order_id, idempotency_key, invoice_id, invoice_no, business_date, total_paise, is_settled, table_number, seat_number, customer_name
         FROM orders WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);

      if (!existingOrder) throw new Error('Order not found');

      // Idempotency guard: never double-settle, never allocate a second invoice
      if (existingOrder.is_settled) {
        const existingInvoiceRow = existingOrder.invoice_id
          ? database.prepare(
              `SELECT invoice_no FROM invoices WHERE outlet_id = ? AND invoice_id = ?`
            ).get(outletId, existingOrder.invoice_id)
          : null;
        return {
          ok: true,
          eventId: `sync-settle-${existingOrder.idempotency_key}-idempotent`,
          invoiceNo: existingInvoiceRow?.invoice_no || existingOrder.invoice_no || String(existingOrder.invoice_id || '').replace(/^INV-/, ''),
          settledAt: now,
          alreadySettled: true,
        };
      }

      const idempotencyKey = existingOrder.idempotency_key;
      const businessDate = existingOrder.business_date;
      const currentTotalPaise = existingOrder.total_paise;

      let subtotalPaise = currentTotalPaise;
      let discountPaise = 0;
      let taxPaise = 0;
      let packingPaise = 0;
      let roundOffPaise = 0;
      let totalPaise = currentTotalPaise;
      let items = [];

      if (updatedData) {
        if (typeof updatedData.subtotal === 'number') subtotalPaise = rupeesToPaise(updatedData.subtotal);
        if (typeof updatedData.discountAmount === 'number') discountPaise = rupeesToPaise(updatedData.discountAmount);
        if (typeof updatedData.taxAmount === 'number') taxPaise = rupeesToPaise(updatedData.taxAmount);
        if (typeof updatedData.packingCharge === 'number') packingPaise = rupeesToPaise(updatedData.packingCharge);
        if (typeof updatedData.roundOff === 'number') roundOffPaise = rupeesToPaise(updatedData.roundOff);
        if (typeof updatedData.totalAmount === 'number') totalPaise = rupeesToPaise(updatedData.totalAmount);
        if (Array.isArray(updatedData.items)) items = updatedData.items.slice(0, 100);
      }

      // Reuse existing order invoice_no if already assigned AND not colliding with another order
      const existingInv = existingOrder.invoice_no || (existingOrder.invoice_id ? String(existingOrder.invoice_id).replace(/^INV-/, '') : '');
      let candidateInv = (customInvoiceNo && !String(customInvoiceNo).startsWith('INV-OFF-'))
        ? String(customInvoiceNo).trim()
        : (existingInv && !existingInv.startsWith('INV-OFF-') ? existingInv : '');
      if (candidateInv) {
        const invCollision = database.prepare(
          `SELECT order_id FROM orders WHERE outlet_id = ? AND invoice_no = ? AND order_id != ? LIMIT 1`
        ).get(outletId, candidateInv, orderId);
        if (invCollision) {
          candidateInv = '';
        }
      }
      let finalInvoiceNo = candidateInv;
      if (!finalInvoiceNo) {
        const nextVal = getMaxCommittedInvoiceSeq(database, outletId, businessDate) + 1;
        finalInvoiceNo = formatInvoiceNo(businessDate, nextVal);
        database.prepare(
          `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
           VALUES (?, 'POS', ?, ?, ?)
           ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
             last_value = MAX(invoice_counters.last_value, excluded.last_value),
             updated_at = excluded.updated_at`
        ).run(outletId, businessDate, nextVal, now);
      }
      const finalInvoiceId = `INV-${finalInvoiceNo}`;

      database.prepare(
        `UPDATE orders SET
          status = 'Completed',
          payment_mode = ?,
          split_payment_json = COALESCE(?, split_payment_json),
          is_settled = 1,
          subtotal_paise = ?,
          discount_paise = ?,
          tax_paise = ?,
          packing_paise = ?,
          round_off_paise = ?,
          total_paise = ?,
          updated_at = ?,
          settled_at = ?,
          invoice_id = ?,
          invoice_no = ?
        WHERE outlet_id = ? AND order_id = ?`
      ).run(
        paymentMode,
        splitPayment ? JSON.stringify(splitPayment) : null,
        subtotalPaise, discountPaise, taxPaise, packingPaise, roundOffPaise, totalPaise,
        now, now, finalInvoiceId, finalInvoiceNo, outletId, orderId
      );

      // Immutable invoice record in the SAME transaction as settlement
      // (financial integrity: finalized invoices are never silently overwritten)
      const invoiceSnapshot = JSON.stringify({
        orderId, invoiceNo: finalInvoiceNo, paymentMode, splitPayment,
        subtotal: subtotalPaise / 100, discountAmount: discountPaise / 100,
        taxAmount: taxPaise / 100, packingCharge: packingPaise / 100,
        roundOff: roundOffPaise / 100, totalAmount: totalPaise / 100,
        settledAt: now,
      });
      database.prepare(
        `INSERT INTO invoices(
          outlet_id, invoice_id, invoice_no, order_id, business_date,
          subtotal_paise, discount_paise, tax_paise, packing_paise,
          round_off_paise, total_paise, snapshot_json, issued_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, invoice_id) DO NOTHING`
      ).run(
        outletId, finalInvoiceId, finalInvoiceNo, orderId, businessDate,
        subtotalPaise, discountPaise, taxPaise, packingPaise,
        roundOffPaise, totalPaise, invoiceSnapshot, now
      );

      // Record payment once (avoid duplicate PK insert on split payment)
      const paymentIdempotency = `${idempotencyKey}-settle`;
      const paymentReference = splitPayment ? JSON.stringify(splitPayment) : finalInvoiceNo;
      database.prepare(
        `INSERT INTO payments(
          outlet_id, payment_id, order_id, method, amount_paise, reference,
          status, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'Recorded', ?, ?)
        ON CONFLICT(outlet_id, idempotency_key) DO NOTHING`
      ).run(
        outletId, `PAY-${orderId}-${now}`, orderId,
        splitPayment ? 'Split' : String(paymentMode || 'Cash').slice(0, 30),
        totalPaise, paymentReference, paymentIdempotency, now
      );

      // Update items if provided
      if (items.length > 0) {
        database.prepare(`DELETE FROM order_items WHERE outlet_id = ? AND order_id = ?`).run(outletId, orderId);
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index];
          database.prepare(
            `INSERT INTO order_items(outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity, kitchen, is_voided, is_promo_free, metadata_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            outletId, orderId, `${orderId}:${index + 1}`,
            Number(item.id) || null, String(item.name || 'Item').slice(0, 100),
            rupeesToPaise(item.price), Math.max(1, Math.min(99, Number(item.quantity) || 1)),
            item.kitchen ? String(item.kitchen).slice(0, 30) : null,
            item.isVoided ? 1 : 0, item.isPromoFree ? 1 : 0,
            JSON.stringify(item)
          );
        }
      }

      // Also update invoices payment_mode / is_settled for consistency
      database.prepare(
        `UPDATE invoices SET payment_mode = ?, is_settled = 1, subtotal_paise = ?, discount_paise = ?, tax_paise = ?, total_paise = ?
         WHERE outlet_id = ? AND invoice_id = ?`
      ).run(String(paymentMode || 'Cash').slice(0, 30), subtotalPaise, discountPaise, taxPaise, totalPaise, outletId, finalInvoiceId);

      // Release ONLY this order's seat row in SQLite (never shifts other seats!)
      if (existingOrder.table_number && existingOrder.seat_number) {
        const cleanTbl = String(existingOrder.table_number).replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').replace(/^0+(\d+)/, '$1').trim();
        database.prepare(
          `UPDATE table_seats SET order_id = NULL, status = 'Available', updated_at = ?
           WHERE outlet_id = ? AND table_number = ? AND seat_number = ? AND order_id = ?`
        ).run(now, outletId, cleanTbl, existingOrder.seat_number, orderId);
      }

      // Add to sync outbox
      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`
      ).get(outletId);
      const eventId = `sync-settle-${idempotencyKey}-${now}`;
      const payloadJson = JSON.stringify({
        orderId, paymentMode, splitPayment, customInvoiceNo, updatedData,
        settledAt: now, invoiceNo: finalInvoiceNo
      });
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'settle', ?, 'Pending', 0, 0, ?, ?)`
      ).run(outletId, eventId, Number(sequenceRow.next_sequence), orderId, payloadJson, now, now);

      database.exec('COMMIT');
      return { ok: true, eventId, invoiceNo: finalInvoiceNo, settledAt: now };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'update-order') {
    const { orderId, updatedData } = message.payload || {};
    if (!orderId) throw new Error('orderId is required');

    const outletId = 'desktop-pos';
    const now = Date.now();
    const rupeesToPaise = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
    };

    database.exec('BEGIN IMMEDIATE');
    try {
      const existingOrder = database.prepare(
        `SELECT order_id, idempotency_key, invoice_id, business_date, status, is_settled, kot_batches_json, table_number, token_number
         FROM orders WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);

      if (!existingOrder) throw new Error('Order not found');
      if (existingOrder.is_settled) throw new Error('Cannot update settled order');

      let subtotalPaise = 0;
      let discountPaise = 0;
      let taxPaise = 0;
      let packingPaise = 0;
      let roundOffPaise = 0;
      let totalPaise = 0;
      let items = [];
      let waiterName = null;
      let customerName = null;

      if (updatedData) {
        if (typeof updatedData.subtotal === 'number') subtotalPaise = rupeesToPaise(updatedData.subtotal);
        if (typeof updatedData.discountAmount === 'number') discountPaise = rupeesToPaise(updatedData.discountAmount);
        if (typeof updatedData.taxAmount === 'number') taxPaise = rupeesToPaise(updatedData.taxAmount);
        if (typeof updatedData.packingCharge === 'number') packingPaise = rupeesToPaise(updatedData.packingCharge);
        if (typeof updatedData.roundOff === 'number') roundOffPaise = rupeesToPaise(updatedData.roundOff);
        if (typeof updatedData.totalAmount === 'number') totalPaise = rupeesToPaise(updatedData.totalAmount);
        if (Array.isArray(updatedData.items)) items = updatedData.items.slice(0, 100);
        if (updatedData.waiterName) waiterName = String(updatedData.waiterName).slice(0, 100);
        if (updatedData.customerName) customerName = String(updatedData.customerName).slice(0, 100);
      }

      const idempotencyKey = existingOrder.idempotency_key;
      const existingBatches = safeParseJson(existingOrder.kot_batches_json, []);
      const maxBatchRow = database.prepare(
        `SELECT COALESCE(MAX(batch_number), 0) AS max_batch FROM kot_batches WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);
      const maxExistingBatch = Math.max(
        1,
        Number(maxBatchRow?.max_batch || 0),
        ...existingBatches.map((b) => Number(b?.batchNumber || 1)),
      );

      let allocatedBatchNumber = null;
      let allocatedKotBatch = null;
      let nextBatchesJson = existingOrder.kot_batches_json;

      const addonItems = Array.isArray(updatedData?.addonItems) ? updatedData.addonItems : [];
      if (addonItems.length > 0) {
        allocatedBatchNumber = maxExistingBatch + 1;
        allocatedKotBatch = {
          id: `KOT-${orderId}-b${allocatedBatchNumber}`,
          batchNumber: allocatedBatchNumber,
          timestamp: now,
          orderId,
          tableNumber: existingOrder.table_number || '1',
          tokenNumber: existingOrder.token_number || undefined,
          customerName: customerName || undefined,
          waiterName: waiterName || undefined,
          type: 'ADDON',
          isAddon: true,
          items: addonItems.map((it) => ({ ...it, batchNumber: allocatedBatchNumber, isAddon: true })),
        };
        const updatedBatches = [...existingBatches, allocatedKotBatch];
        nextBatchesJson = JSON.stringify(updatedBatches);
        database.prepare(
          `INSERT INTO kot_batches(outlet_id, kot_id, order_id, batch_number, payload_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(outlet_id, kot_id) DO NOTHING`
        ).run(outletId, allocatedKotBatch.id, orderId, allocatedBatchNumber, JSON.stringify(allocatedKotBatch), now);
      }

      database.prepare(
        `UPDATE orders SET
          status = 'Preparing',
          subtotal_paise = ?,
          discount_paise = ?,
          tax_paise = ?,
          packing_paise = ?,
          round_off_paise = ?,
          total_paise = ?,
          waiter_name = COALESCE(?, waiter_name),
          customer_name = COALESCE(?, customer_name),
          kot_batches_json = COALESCE(?, kot_batches_json),
          updated_at = ?
        WHERE outlet_id = ? AND order_id = ?`
      ).run(subtotalPaise, discountPaise, taxPaise, packingPaise, roundOffPaise, totalPaise, waiterName, customerName, nextBatchesJson, now, outletId, orderId);

      if (items.length > 0) {
        database.prepare(`DELETE FROM order_items WHERE outlet_id = ? AND order_id = ?`).run(outletId, orderId);
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index];
          database.prepare(
            `INSERT INTO order_items(outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity, kitchen, is_voided, is_promo_free, metadata_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            outletId, orderId, `${orderId}:${index + 1}`,
            Number(item.id) || null, String(item.name || 'Item').slice(0, 100),
            rupeesToPaise(item.price), Math.max(1, Math.min(99, Number(item.quantity) || 1)),
            item.kitchen ? String(item.kitchen).slice(0, 30) : null,
            item.isVoided ? 1 : 0, item.isPromoFree ? 1 : 0,
            JSON.stringify(item)
          );
        }
      }

      // Add to sync outbox
      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`
      ).get(outletId);
      const eventId = `sync-update-${idempotencyKey}-${now}`;
      const payloadJson = JSON.stringify({ orderId, updatedData, updatedAt: now });
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'update', ?, 'Pending', 0, 0, ?, ?)`
      ).run(outletId, eventId, Number(sequenceRow.next_sequence), orderId, payloadJson, now, now);

      database.exec('COMMIT');
      return { ok: true, eventId };
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {}
      throw error;
    }
  }

  if (message.type === 'reopen-order') {
    const { orderId } = message.payload || {};
    if (!orderId) throw new Error('orderId is required');

    const outletId = 'desktop-pos';
    const now = Date.now();
    const currentShift = getBusinessDateKey(now);

    database.exec('BEGIN IMMEDIATE');
    try {
      const row = database.prepare(
        `SELECT order_id, idempotency_key, table_number, seat_number, order_type, status,
                COALESCE(business_date_key, business_date) as businessDateKey,
                cancelled_at, invoice_no
         FROM orders
         WHERE outlet_id = ? AND (order_id = ? OR UPPER(order_id) = UPPER(?) OR UPPER(invoice_no) = UPPER(?))`
      ).get(outletId, orderId, orderId, orderId);

      if (!row) throw new Error('Order not found');
      if (row.cancelled_at || String(row.status || '').toLowerCase() === 'cancelled') {
        throw new Error('Cancelled orders cannot be reopened');
      }
      if (row.businessDateKey && row.businessDateKey !== currentShift) {
        throw new Error("Only orders from today's active shift can be reopened to protect historical Z-reports.");
      }

      database.prepare(
        `UPDATE orders SET
          status = 'New',
          is_settled = 0,
          settled_at = NULL,
          updated_at = ?
         WHERE outlet_id = ? AND order_id = ?`
      ).run(now, outletId, row.order_id);

      const isTakeaway = String(row.order_type || '').toLowerCase() === 'takeaway' ||
        String(row.table_number || '').toLowerCase().includes('takeaway');
      if (!isTakeaway && row.table_number && row.seat_number) {
        database.prepare(
          `INSERT INTO table_seats(outlet_id, table_number, seat_number, order_id, status, updated_at)
           VALUES (?, ?, ?, ?, 'occupied', ?)
           ON CONFLICT(outlet_id, table_number, seat_number) DO UPDATE SET
             order_id = excluded.order_id,
             status = 'occupied',
             updated_at = excluded.updated_at`
        ).run(outletId, String(row.table_number), String(row.seat_number), row.order_id, now);
      }

      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`
      ).get(outletId);
      const eventId = `sync-reopen-${row.idempotency_key}-${now}`;
      const payloadJson = JSON.stringify({ orderId: row.order_id, status: 'New', isSettled: false, reopenedAt: now });
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'status_update', ?, 'Pending', 0, 0, ?, ?)`
      ).run(outletId, eventId, Number(sequenceRow.next_sequence), row.order_id, payloadJson, now, now);

      database.exec('COMMIT');
      return {
        ok: true,
        orderId: row.order_id,
        invoiceNo: row.invoice_no,
        tableNumber: row.table_number,
        eventId,
      };
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {}
      throw error;
    }
  }

  if (message.type === 'cancel-order') {
    const { orderId, reason } = message.payload || {};
    if (!orderId) throw new Error('orderId is required');

    const outletId = 'desktop-pos';
    const now = Date.now();

    database.exec('BEGIN IMMEDIATE');
    try {
      const existingOrder = database.prepare(
        `SELECT order_id, idempotency_key, is_settled FROM orders WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);

      if (!existingOrder) throw new Error('Order not found');
      if (existingOrder.is_settled) throw new Error('Cannot cancel settled order');

      const idempotencyKey = existingOrder.idempotency_key;

      database.prepare(
        `UPDATE orders SET
          status = 'Cancelled',
          is_settled = 1,
          cancelled_at = ?,
          updated_at = ?
        WHERE outlet_id = ? AND order_id = ?`
      ).run(now, now, outletId, orderId);

      // Void all items
      database.prepare(
        `UPDATE order_items SET is_voided = 1 WHERE outlet_id = ? AND order_id = ?`
      ).run(outletId, orderId);

      // Add to sync outbox
      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`
      ).get(outletId);
      const eventId = `sync-cancel-${idempotencyKey}-${now}`;
      const payloadJson = JSON.stringify({ orderId, reason, cancelledAt: now });
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'cancel', ?, 'Pending', 0, 0, ?, ?)`
      ).run(outletId, eventId, Number(sequenceRow.next_sequence), orderId, payloadJson, now, now);

      database.exec('COMMIT');
      return { ok: true, eventId };
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {}
      throw error;
    }
  }

  if (message.type === 'update-order-status') {
    const { orderId, status, reason } = message.payload || {};
    if (!orderId || !status) throw new Error('orderId and status are required');

    const outletId = 'desktop-pos';
    const now = Date.now();
    const cleanStatus = String(status).trim();
    const isCancelled = cleanStatus.toLowerCase() === 'cancelled' || cleanStatus.toLowerCase() === 'canceled';

    database.exec('BEGIN IMMEDIATE');
    try {
      const existingOrder = database.prepare(
        `SELECT order_id, idempotency_key, is_settled FROM orders WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);

      if (!existingOrder) throw new Error('Order not found');
      if (existingOrder.is_settled && !isCancelled) throw new Error('Cannot update status of settled order');

      const idempotencyKey = existingOrder.idempotency_key;

      if (isCancelled) {
        database.prepare(
          `UPDATE orders SET
            status = 'Cancelled',
            is_settled = 1,
            cancelled_at = ?,
            updated_at = ?
          WHERE outlet_id = ? AND order_id = ?`
        ).run(now, now, outletId, orderId);

        // Void all items
        database.prepare(
          `UPDATE order_items SET is_voided = 1 WHERE outlet_id = ? AND order_id = ?`
        ).run(outletId, orderId);
      } else {
        database.prepare(
          `UPDATE orders SET
            status = ?,
            updated_at = ?
          WHERE outlet_id = ? AND order_id = ?`
        ).run(cleanStatus, now, outletId, orderId);
      }

      // Add to sync outbox
      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`
      ).get(outletId);
      const eventId = `sync-status-${idempotencyKey}-${now}`;
      const payloadJson = JSON.stringify({ orderId, status: isCancelled ? 'Cancelled' : cleanStatus, reason, updatedAt: now });
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'status_update', ?, 'Pending', 0, 0, ?, ?)`
      ).run(outletId, eventId, Number(sequenceRow.next_sequence), orderId, payloadJson, now, now);

      database.exec('COMMIT');
      return { ok: true, eventId };
    } catch (error) {
      try {
        database.exec('ROLLBACK');
      } catch {}
      throw error;
    }
  }

  if (message.type === 'peek-next-token') {
    const outletId = 'desktop-pos';
    const businessDateKey = getBusinessDateKey();
    const counterRow = database.prepare(
      `SELECT last_value FROM invoice_counters
       WHERE outlet_id = ? AND series = 'TOKEN' AND business_date = ?`
    ).get(outletId, businessDateKey);
    const nextVal = Number(counterRow?.last_value || 0) + 1;
    return { ok: true, token: String(nextVal).padStart(3, '0'), businessDate: businessDateKey };
  }

  if (message.type === 'get-next-token') {
    const outletId = 'desktop-pos';
    const now = Date.now();
    const businessDateKey = getBusinessDateKey();

    database.exec('BEGIN IMMEDIATE');
    try {
      const counterRow = database.prepare(
        `SELECT last_value FROM invoice_counters
         WHERE outlet_id = ? AND series = 'TOKEN' AND business_date = ?`
      ).get(outletId, businessDateKey);
      const nextVal = Number(counterRow?.last_value || 0) + 1;
      const tokenNumber = String(nextVal).padStart(3, '0');
      database.prepare(
        `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
         VALUES (?, 'TOKEN', ?, ?, ?)
         ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
           last_value = MAX(invoice_counters.last_value, excluded.last_value),
           updated_at = excluded.updated_at`
      ).run(outletId, businessDateKey, nextVal, now);
      database.exec('COMMIT');
      return { ok: true, token: tokenNumber, businessDate: businessDateKey };
    } catch (err) {
      database.exec('ROLLBACK');
      throw err;
    }
  }

  if (message.type === 'peek-next-invoice') {
    const outletId = 'desktop-pos';
    const businessDateKey = getBusinessDateKey();
    const nextVal = getMaxCommittedInvoiceSeq(database, outletId, businessDateKey) + 1;
    return { ok: true, invoiceNo: formatInvoiceNo(businessDateKey, nextVal), businessDate: businessDateKey };
  }

  if (message.type === 'get-next-invoice') {
    const outletId = 'desktop-pos';
    const now = Date.now();
    const businessDateKey = getBusinessDateKey();

    database.exec('BEGIN IMMEDIATE');
    try {
      const nextVal = getMaxCommittedInvoiceSeq(database, outletId, businessDateKey) + 1;
      const invoiceNo = formatInvoiceNo(businessDateKey, nextVal);
      database.prepare(
        `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
         VALUES (?, 'POS', ?, ?, ?)
         ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
           last_value = MAX(invoice_counters.last_value, excluded.last_value),
           updated_at = excluded.updated_at`
      ).run(outletId, businessDateKey, nextVal, now);
      database.exec('COMMIT');
      return { ok: true, invoiceNo, businessDate: businessDateKey };
    } catch (err) {
      database.exec('ROLLBACK');
      throw err;
    }
  }

  if (message.type === 'get-table-seats') {
    const outletId = 'desktop-pos';
    const seats = database.prepare(
      `SELECT table_number, seat_number, order_id, status, updated_at
       FROM table_seats WHERE outlet_id = ?`
    ).all(outletId);
    return seats.map(s => ({
      tableNumber: s.table_number,
      seatNumber: s.seat_number,
      orderId: s.order_id,
      status: s.status,
      updatedAt: s.updated_at,
    }));
  }

  if (message.type === 'set-table-seat') {
    const { tableNumber, seatNumber, orderId, status } = message.payload || {};
    if (!tableNumber || !seatNumber) throw new Error('tableNumber and seatNumber required');

    const outletId = 'desktop-pos';
    const now = Date.now();

    database.prepare(
      `INSERT INTO table_seats(outlet_id, table_number, seat_number, order_id, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(outlet_id, table_number, seat_number) DO UPDATE SET
         order_id = excluded.order_id,
         status = excluded.status,
         updated_at = excluded.updated_at`
    ).run(outletId, tableNumber, seatNumber, orderId || null, status || 'Occupied', now);

    return { ok: true };
  }

  if (message.type === 'release-table-seat') {
    const { tableNumber, seatNumber } = message.payload || {};
    if (!tableNumber || !seatNumber) throw new Error('tableNumber and seatNumber required');

    const outletId = 'desktop-pos';
    const now = Date.now();

    // Release the seat: clear order_id and reset status to Available
    // This prevents table slot auto-shifting when T1 becomes vacant
    database.prepare(
      `UPDATE table_seats SET order_id = NULL, status = 'Available', updated_at = ?
       WHERE outlet_id = ? AND table_number = ? AND seat_number = ?`
    ).run(now, outletId, tableNumber, seatNumber);

    return { ok: true };
  }

  if (message.type === 'get-archived-invoices') {
    const { limit = 100 } = message.payload || {};
    const outletId = 'desktop-pos';

    const rows = database.prepare(
      `SELECT
        outlet_id AS outletId,
        invoice_id AS invoiceId,
        invoice_no AS invoiceNo,
        order_id AS orderId,
        business_date AS businessDate,
        subtotal_paise AS subtotalPaise,
        discount_paise AS discountPaise,
        tax_paise AS taxPaise,
        packing_paise AS packingPaise,
        round_off_paise AS roundOffPaise,
        total_paise AS totalPaise,
        snapshot_json AS snapshotJson,
        issued_at AS issuedAt
      FROM invoices
      WHERE outlet_id = ?
      ORDER BY issued_at DESC
      LIMIT ?`
    ).all(outletId, Number(limit));

    return rows;
  }

  if (message.type === 'get-daily-sales') {
    const { dateKey } = message.payload || {};
    const outletId = 'desktop-pos';
    if (!dateKey) throw new Error('dateKey is required for get-daily-sales');

    const orders = database.prepare(`
      SELECT
        order_id as id, table_number as tableNumber, order_type as orderType,
        status, source, payment_mode as paymentMode, split_payment_json as splitPaymentJson,
        is_settled as isSettled, cancelled_at as cancelledAt,
        subtotal_paise as subtotalPaise, discount_paise as discountPaise, tax_paise as taxPaise,
        packing_paise as packingPaise, round_off_paise as roundOffPaise, total_paise as totalPaise,
        invoice_no as invoiceNo
      FROM orders
      WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) = ?
    `).all(outletId, dateKey);

    const itemRows = database.prepare(`
      SELECT oi.order_id, oi.name, oi.unit_price_paise, oi.quantity, oi.is_voided
      FROM order_items oi
      INNER JOIN orders o ON oi.outlet_id = o.outlet_id AND oi.order_id = o.order_id
      WHERE oi.outlet_id = ? AND COALESCE(o.business_date_key, o.business_date) = ? AND oi.is_voided = 0
    `).all(outletId, dateKey);

    const itemsByOrder = new Map();
    for (const it of itemRows) {
      const list = itemsByOrder.get(it.order_id) || [];
      list.push(it);
      itemsByOrder.set(it.order_id, list);
    }

    let cashRevenue = 0;
    let upiRevenue = 0;
    let cardRevenue = 0;
    let splitCashRevenue = 0;
    let splitUpiRevenue = 0;
    let splitCardRevenue = 0;
    let grossSales = 0;
    let totalPacking = 0;
    let roundOffTotal = 0;
    let totalDiscount = 0;
    let totalTax = 0;
    let completedOrders = 0;
    let cancelledOrders = 0;
    let totalCancelledValue = 0;
    let runningOrders = 0;
    let runningOrdersValue = 0;
    let dineInOrders = 0;
    let takeawayOrders = 0;
    let qrOrders = 0;
    const itemMap = new Map();

    for (const o of orders) {
      const s = String(o.status || '').toLowerCase().trim();
      const total = Number(o.totalPaise || 0) / 100;
      if (s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt)) {
        cancelledOrders++;
        totalCancelledValue += total;
        continue;
      }
      const isSettled = Boolean(o.isSettled) || s === 'completed' || s === 'paid';
      if (!isSettled) {
        runningOrders++;
        runningOrdersValue += total;
        continue;
      }

      const orderType = String(o.orderType || '').toLowerCase().trim();
      const tbl = String(o.tableNumber || '').toLowerCase().trim();
      const isTakeaway = orderType === 'takeaway' || tbl.includes('takeaway') || tbl.includes('parcel');
      if (isTakeaway) {
        takeawayOrders++;
      } else {
        dineInOrders++;
        if (o.source === 'customer' || o.source === 'qr-online') {
          qrOrders++;
        }
      }

      completedOrders++;
      const disc = Number(o.discountPaise || 0) / 100;
      const pack = Number(o.packingPaise || 0) / 100;
      const sub = Number(o.subtotalPaise || 0) > 0
        ? Number(o.subtotalPaise || 0) / 100
        : Math.max(0, total - pack + disc);
      grossSales += sub;
      totalPacking += pack;
      roundOffTotal += Number(o.roundOffPaise || 0) / 100;
      totalDiscount += disc;
      totalTax += Number(o.taxPaise || 0) / 100;
      const mode = String(o.paymentMode || '').toLowerCase().trim();
      const split = safeParseJson(o.splitPaymentJson, null);

      if (mode === 'split' && split) {
        const sc = Number(split.cashAmount || 0);
        const su = Number(split.upiAmount || 0);
        const scard = Number(split.cardAmount || 0);
        cashRevenue += sc;
        upiRevenue += su;
        cardRevenue += scard;
        splitCashRevenue += sc;
        splitUpiRevenue += su;
        splitCardRevenue += scard;
      } else if (['upi', 'qr', 'online', 'gpay', 'phonepe', 'paytm'].includes(mode)) {
        upiRevenue += total;
      } else if (['card', 'pos', 'debit', 'credit'].includes(mode)) {
        cardRevenue += total;
      } else {
        cashRevenue += total;
      }

      for (const it of itemsByOrder.get(o.id) || []) {
        const name = String(it.name || 'Item').trim();
        const qty = Number(it.quantity) || 1;
        const amt = (Number(it.unit_price_paise || 0) / 100) * qty;
        const prev = itemMap.get(name) || { quantity: 0, totalAmount: 0 };
        itemMap.set(name, { quantity: prev.quantity + qty, totalAmount: prev.totalAmount + amt });
      }
    }

    const itemsSold = Array.from(itemMap.entries())
      .map(([name, data]) => ({ name, quantity: data.quantity, totalAmount: Math.round(data.totalAmount * 100) / 100 }))
      .sort((a, b) => b.quantity - a.quantity);

    const totalRevenue = Math.round((cashRevenue + upiRevenue + cardRevenue) * 100) / 100;
    const roundedTax = Math.round(totalTax * 100) / 100;
    return {
      dateKey,
      totalRevenue,
      grossSales: Math.round(grossSales * 100) / 100,
      netSales: Math.max(0, Math.round((totalRevenue - roundedTax) * 100) / 100),
      cashRevenue: Math.round(cashRevenue * 100) / 100,
      upiRevenue: Math.round(upiRevenue * 100) / 100,
      cardRevenue: Math.round(cardRevenue * 100) / 100,
      splitCashRevenue: Math.round(splitCashRevenue * 100) / 100,
      splitUpiRevenue: Math.round(splitUpiRevenue * 100) / 100,
      splitCardRevenue: Math.round(splitCardRevenue * 100) / 100,
      totalOrders: completedOrders,
      completedOrders,
      cancelledOrders,
      totalCancelledValue: Math.round(totalCancelledValue * 100) / 100,
      runningOrders,
      runningOrdersValue: Math.round(runningOrdersValue * 100) / 100,
      dineInOrders,
      takeawayOrders,
      qrOrders,
      totalPacking: Math.round(totalPacking * 100) / 100,
      roundOffTotal: Math.round(roundOffTotal * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      totalTax: roundedTax,
      itemsSold,
    };
  }

  if (message.type === 'get-historical-z-reports') {
    const { limit = 30 } = message.payload || {};
    const outletId = 'desktop-pos';

    const rows = database.prepare(`
      SELECT
        date_key as dateKey, formatted_date as formattedDate,
        total_revenue as totalRevenue, cash_revenue as cashRevenue,
        upi_revenue as upiRevenue, card_revenue as cardRevenue,
        total_orders as totalOrders, dine_in_orders as dineInOrders,
        takeaway_orders as takeawayOrders, completed_orders as completedOrders,
        cancelled_orders as cancelledOrders, total_discount as totalDiscount,
        total_tax as totalTax, items_sold_json as itemsSoldJson,
        cash_drawer_json as cashDrawerJson, closed_at as closedAt,
        is_auto_closed as isAutoClosed
      FROM daily_sales_reports
      WHERE outlet_id = ?
      ORDER BY date_key DESC
      LIMIT ?
    `).all(outletId, Number(limit) || 30);

    return rows.map((row) => ({
      dateKey: row.dateKey,
      formattedDate: row.formattedDate,
      totalRevenue: Number(row.totalRevenue) || 0,
      cashRevenue: Number(row.cashRevenue) || 0,
      upiRevenue: Number(row.upiRevenue) || 0,
      cardRevenue: Number(row.cardRevenue) || 0,
      totalOrders: Number(row.totalOrders) || 0,
      dineInOrders: Number(row.dineInOrders) || 0,
      takeawayOrders: Number(row.takeawayOrders) || 0,
      completedOrders: Number(row.completedOrders) || 0,
      cancelledOrders: Number(row.cancelledOrders) || 0,
      totalDiscount: Number(row.totalDiscount) || 0,
      totalTax: Number(row.totalTax) || 0,
      itemsSold: safeParseJson(row.itemsSoldJson, []),
      cashDrawer: safeParseJson(row.cashDrawerJson, undefined),
      closedAt: row.closedAt || 0,
      isAutoClosed: Boolean(row.isAutoClosed),
    }));
  }

  if (message.type === 'upsert-remote-orders') {
    const orders = Array.isArray(message.orders) ? message.orders : [];
    if (orders.length === 0) return { ok: true, applied: 0, skipped: 0, conflicts: 0 };
    const outletId = 'desktop-pos';
    const now = Date.now();
    const rupeesToPaise = (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(n * 100) : 0;
    };
    let applied = 0;
    let skipped = 0;
    let conflicts = 0;

    const recordConflict = (orderId, reason, existingRow, incomingOrder) => {
      try {
        const eventId = `conflict-${orderId}-${now}-${Math.random().toString(36).slice(2, 8)}`;
        database.prepare(`
          INSERT OR IGNORE INTO audit_events(
            outlet_id, event_id, entity_type, entity_id, action, actor, before_json, after_json, created_at
          ) VALUES (?, ?, 'order', ?, ?, 'sync-pull', ?, ?, ?)
        `).run(
          outletId,
          eventId.slice(0, 100),
          orderId,
          reason,
          JSON.stringify(existingRow || null),
          JSON.stringify({
            id: incomingOrder?.id,
            status: incomingOrder?.status,
            isSettled: incomingOrder?.isSettled,
            updatedAt: incomingOrder?.updatedAt,
            totalAmount: incomingOrder?.totalAmount,
            invoiceNo: incomingOrder?.invoiceNo,
          }),
          now,
        );
      } catch {
        // Non-fatal audit insert
      }
    };

    database.exec('BEGIN IMMEDIATE');
    try {
      for (const order of orders) {
        if (!order?.id) continue;
        const orderId = String(order.id).slice(0, 100);
        const idempotencyKey = String(order.idempotencyKey || orderId).slice(0, 200);
        const incomingUpdatedAt = Number(order.updatedAt || order.settledAt || order.createdAt || 0);
        const existing = database.prepare(
          `SELECT updated_at, is_settled, synced_at, invoice_no, total_paise, status
           FROM orders WHERE outlet_id = ? AND order_id = ?`
        ).get(outletId, orderId);

        if (existing) {
          if (incomingUpdatedAt <= 0) {
            recordConflict(orderId, 'sync_conflict_missing_timestamp', existing, order);
            conflicts += 1;
            skipped += 1;
            continue;
          }
          if (existing.is_settled && !order.isSettled) {
            recordConflict(orderId, 'sync_conflict_cannot_unsettle', existing, order);
            conflicts += 1;
            skipped += 1;
            continue;
          }
          if (Number(existing.updated_at || 0) >= incomingUpdatedAt) {
            skipped += 1;
            continue;
          }
          if (existing.synced_at === null || Number(existing.synced_at || 0) < Number(existing.updated_at || 0)) {
            recordConflict(orderId, 'sync_conflict_unsynced_local_edit', existing, order);
            conflicts += 1;
            skipped += 1;
            continue;
          }
          if (existing.is_settled && order.isSettled) {
            const incomingPaise = rupeesToPaise(order.totalAmount);
            const invoiceMismatch = Boolean(existing.invoice_no && order.invoiceNo && String(existing.invoice_no) !== String(order.invoiceNo));
            const totalMismatch = Math.abs(Number(existing.total_paise || 0) - incomingPaise) > 1;
            if (invoiceMismatch || totalMismatch) {
              recordConflict(orderId, 'sync_conflict_settled_financial_mismatch', existing, order);
              conflicts += 1;
              skipped += 1;
              continue;
            }
          }
        }

        const effectiveUpdatedAt = incomingUpdatedAt > 0 ? incomingUpdatedAt : now;

        const businessDateKey = String(order.businessDateKey || getBusinessDateKey(order.createdAt || now));
        const invoiceNo = order.invoiceNo ? String(order.invoiceNo).slice(0, 100) : null;
        const invoiceId = invoiceNo ? `INV-${invoiceNo}` : (order.invoiceId || null);
        const rawSeat = order.seatNumber
          ? String(order.seatNumber).trim().toUpperCase().slice(0, 50)
          : (/^(?:TT|Client\s*)(\d+)$/i.test(String(order.customerName || '').trim())
              ? `TT${String(order.customerName).trim().match(/^(?:TT|Client\s*)(\d+)$/i)[1]}`
              : null);
        const rawCustomer = order.customerName ? String(order.customerName).slice(0, 100) : rawSeat;
        const orderType = order.orderType === 'Takeaway'
          ? 'Takeaway'
          : order.orderType === 'Customer' ? 'Customer' : 'Dine-In';

        database.prepare(`
          INSERT INTO orders(
            outlet_id, order_id, idempotency_key, table_number, seat_number,
            customer_name, customer_phone, waiter_name, order_type, status, source,
            business_date, business_date_key,
            subtotal_paise, discount_paise, tax_paise, packing_paise, round_off_paise, total_paise,
            payment_mode, split_payment_json, notes, cancel_reason, guest_count, token_number,
            kot_batches_json, metadata_json, is_settled, created_at, updated_at,
            settled_at, cancelled_at, invoice_id, invoice_no, synced_at
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          )
          ON CONFLICT(outlet_id, order_id) DO UPDATE SET
            table_number = COALESCE(excluded.table_number, orders.table_number),
            seat_number = COALESCE(excluded.seat_number, orders.seat_number),
            customer_name = COALESCE(excluded.customer_name, orders.customer_name),
            customer_phone = COALESCE(excluded.customer_phone, orders.customer_phone),
            waiter_name = COALESCE(excluded.waiter_name, orders.waiter_name),
            status = excluded.status,
            subtotal_paise = excluded.subtotal_paise,
            discount_paise = excluded.discount_paise,
            tax_paise = excluded.tax_paise,
            packing_paise = excluded.packing_paise,
            round_off_paise = excluded.round_off_paise,
            total_paise = excluded.total_paise,
            payment_mode = excluded.payment_mode,
            split_payment_json = COALESCE(excluded.split_payment_json, orders.split_payment_json),
            notes = COALESCE(excluded.notes, orders.notes),
            cancel_reason = COALESCE(excluded.cancel_reason, orders.cancel_reason),
            token_number = COALESCE(excluded.token_number, orders.token_number),
            kot_batches_json = COALESCE(excluded.kot_batches_json, orders.kot_batches_json),
            metadata_json = excluded.metadata_json,
            is_settled = CASE WHEN orders.is_settled = 1 THEN 1 ELSE excluded.is_settled END,
            updated_at = excluded.updated_at,
            settled_at = COALESCE(excluded.settled_at, orders.settled_at),
            cancelled_at = COALESCE(excluded.cancelled_at, orders.cancelled_at),
            invoice_id = COALESCE(excluded.invoice_id, orders.invoice_id),
            invoice_no = COALESCE(excluded.invoice_no, orders.invoice_no),
            synced_at = excluded.synced_at,
            version = orders.version + 1
        `).run(
          outletId, orderId, idempotencyKey,
          order.tableNumber ? String(order.tableNumber).slice(0, 50) : null,
          rawSeat, rawCustomer,
          order.customerPhone ? String(order.customerPhone).slice(0, 30) : null,
          order.waiterName ? String(order.waiterName).slice(0, 100) : null,
          orderType, String(order.status || 'New').slice(0, 30), String(order.source || 'online').slice(0, 30),
          businessDateKey, businessDateKey,
          rupeesToPaise(order.subtotal), rupeesToPaise(order.discountAmount),
          rupeesToPaise(order.taxAmount), rupeesToPaise(order.packingCharge),
          rupeesToPaise(order.roundOff), rupeesToPaise(order.totalAmount),
          String(order.paymentMode || 'Pending').slice(0, 30),
          order.splitPayment ? JSON.stringify(order.splitPayment) : null,
          order.notes ? String(order.notes).slice(0, 500) : null,
          order.cancelReason ? String(order.cancelReason).slice(0, 300) : null,
          order.guestCount ? Number(order.guestCount) : null,
          order.tokenNumber ? String(order.tokenNumber).slice(0, 20) : null,
          Array.isArray(order.kotBatches) ? JSON.stringify(order.kotBatches) : null,
          JSON.stringify({ tableNumber: order.tableNumber, seatNumber: rawSeat, customerName: rawCustomer, waiterName: order.waiterName, trackingToken: order.trackingToken, source: order.source }),
          order.isSettled ? 1 : 0,
          Number(order.createdAt) || now,
          effectiveUpdatedAt,
          order.settledAt ? Number(order.settledAt) : null,
          order.cancelledAt ? Number(order.cancelledAt) : null,
          invoiceId, invoiceNo, effectiveUpdatedAt,
        );

        if (Array.isArray(order.items) && order.items.length > 0) {
          database.prepare(`DELETE FROM order_items WHERE outlet_id = ? AND order_id = ?`).run(outletId, orderId);
          for (let idx = 0; idx < Math.min(100, order.items.length); idx += 1) {
            const it = order.items[idx];
            database.prepare(`
              INSERT INTO order_items(outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity, kitchen, is_voided, is_promo_free, metadata_json)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              outletId, orderId, `${orderId}:${idx + 1}`,
              Number(it.id) || null, String(it.name || 'Item').slice(0, 100),
              rupeesToPaise(it.price), Math.max(1, Math.min(99, Number(it.quantity) || 1)),
              it.kitchen ? String(it.kitchen).slice(0, 30) : null,
              it.isVoided ? 1 : 0, it.isPromoFree ? 1 : 0, JSON.stringify(it),
            );
          }
        }

        if (invoiceNo) {
          const seq = parseInvoiceSeqForDate(invoiceNo, businessDateKey);
          if (seq > 0) {
            database.prepare(`
              INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
              VALUES (?, 'POS', ?, ?, ?)
              ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
                last_value = MAX(invoice_counters.last_value, excluded.last_value),
                updated_at = excluded.updated_at
            `).run(outletId, businessDateKey, seq, now);
          }
        }
        applied++;
      }
      database.exec('COMMIT');
      return { ok: true, applied, skipped, conflicts };
    } catch (err) {
      database.exec('ROLLBACK');
      throw err;
    }
  }

  if (message.type === 'sync-catalog') {
    const { categories, items, settings } = message.payload || {};
    const outletId = 'desktop-pos';
    const now = Date.now();
    const rupeesToPaise = (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(n * 100) : 0;
    };
    database.exec('BEGIN IMMEDIATE');
    try {
      if (Array.isArray(categories)) {
        const stmt = database.prepare(`
          INSERT INTO categories(outlet_id, category_id, name, status, sort_order, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(outlet_id, category_id) DO UPDATE SET
            name = excluded.name, status = excluded.status, sort_order = excluded.sort_order, updated_at = excluded.updated_at
        `);
        categories.forEach((c, idx) => {
          const id = Number(c.id);
          if (Number.isFinite(id)) stmt.run(outletId, id, String(c.name || ''), String(c.status || 'Active'), Number(c.sortOrder ?? idx), now);
        });
      }
      if (Array.isArray(items)) {
        const stmt = database.prepare(`
          INSERT INTO menu_items(outlet_id, item_id, category_id, name, price_paise, dietary, status, kitchen, metadata_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(outlet_id, item_id) DO UPDATE SET
            category_id = excluded.category_id, name = excluded.name, price_paise = excluded.price_paise,
            dietary = excluded.dietary, status = excluded.status, kitchen = excluded.kitchen,
            metadata_json = excluded.metadata_json, updated_at = excluded.updated_at, version = menu_items.version + 1
        `);
        for (const it of items) {
          const id = Number(it.id);
          if (Number.isFinite(id)) {
            stmt.run(outletId, id, Number(it.categoryId || 1), String(it.name || ''), rupeesToPaise(it.price), String(it.dietary || 'Veg'), String(it.status || 'Available'), String(it.kitchen || 'Normal'), JSON.stringify(it), now);
          }
        }
      }
      if (settings && typeof settings === 'object') {
        const stmt = database.prepare(`
          INSERT INTO settings(outlet_id, key, value_json, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(outlet_id, key) DO UPDATE SET
            value_json = excluded.value_json, updated_at = excluded.updated_at, version = settings.version + 1
        `);
        for (const [k, v] of Object.entries(settings)) {
          if (k === '_id' || k === 'outletId') continue;
          stmt.run(outletId, k, JSON.stringify(v), now);
        }
      }
      database.exec('COMMIT');
      return { ok: true };
    } catch (err) {
      database.exec('ROLLBACK');
      throw err;
    }
  }

  if (message.type === 'get-orders-by-date') {
    const { dateKey, limit = 10000, offset = 0 } = message.payload || {};
    const safeLimit = Math.max(1, Math.min(50000, Number(limit) || 10000));
    const safeOffset = Math.max(0, Number(offset) || 0);
    const outletId = 'desktop-pos';

    if (!dateKey) throw new Error('dateKey is required for get-orders-by-date');

    const rows = database.prepare(`
      SELECT
        order_id as id, idempotency_key as idempotencyKey, table_number as tableNumber,
        seat_number as seatNumber, customer_name as customerName, waiter_name as waiterName,
        order_type as orderType, status, source,
        COALESCE(business_date_key, business_date) as businessDateKey,
        subtotal_paise as subtotal, discount_paise as discountAmount, tax_paise as taxAmount,
        packing_paise as packingCharge, round_off_paise as roundOff, total_paise as totalAmount,
        payment_mode as paymentMode, split_payment_json as splitPaymentJson,
        token_number as tokenNumber, is_settled as isSettled,
        created_at as createdAt, updated_at as updatedAt,
        settled_at as settledAt, cancelled_at as cancelledAt,
        invoice_id as invoiceId, invoice_no as invoiceNo
      FROM orders
      WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) = ?
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).all(outletId, dateKey, safeLimit, safeOffset);

    const itemsByOrder = new Map();
    if (rows.length > 0) {
      const orderIds = rows.map((o) => o.id);
      const CHUNK_SIZE = 400;
      for (let i = 0; i < orderIds.length; i += CHUNK_SIZE) {
        const chunk = orderIds.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        const items = database.prepare(
          `SELECT outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity,
                  kitchen, is_voided, is_promo_free, metadata_json
           FROM order_items
           WHERE outlet_id = ? AND order_id IN (${placeholders})
           ORDER BY line_id ASC`
        ).all(outletId, ...chunk);

        for (const item of items) {
          const list = itemsByOrder.get(item.order_id) || [];
          list.push({
            id: item.item_id,
            lineId: item.line_id,
            name: item.name,
            price: item.unit_price_paise / 100,
            quantity: item.quantity,
            kitchen: item.kitchen,
            isVoided: Boolean(item.is_voided),
            isPromoFree: Boolean(item.is_promo_free),
            metadata: item.metadata_json ? JSON.parse(item.metadata_json) : null,
          });
          itemsByOrder.set(item.order_id, list);
        }
      }
    }

    return rows.map(o => ({
      ...o,
      invoiceNo: o.invoiceNo || (o.invoiceId ? String(o.invoiceId).replace(/^INV-/, '') : null),
      customerName: o.customerName || o.seatNumber || null,
      splitPayment: safeParseJson(o.splitPaymentJson, null),
      subtotal: o.subtotal / 100,
      discountAmount: o.discountAmount / 100,
      taxAmount: o.taxAmount / 100,
      packingCharge: o.packingCharge / 100,
      roundOff: o.roundOff / 100,
      totalAmount: o.totalAmount / 100,
      isSettled: Boolean(o.isSettled),
      items: itemsByOrder.get(o.id) || [],
    }));
  }

  if (message.type === 'get-backup-queue-status') {
    const summaryOnly = Boolean(message.summaryOnly);
    const orderStats = database.prepare(`
      SELECT
        COUNT(*) AS totalOrders,
        SUM(CASE WHEN synced_at IS NOT NULL AND synced_at >= updated_at THEN 1 ELSE 0 END) AS backedUpOrders,
        SUM(CASE WHEN synced_at IS NULL OR synced_at < updated_at THEN 1 ELSE 0 END) AS pendingOrdersCount
      FROM orders
      WHERE outlet_id = 'desktop-pos'
    `).get();

    const reportStats = database.prepare(`
      SELECT
        COUNT(*) AS totalReports,
        SUM(CASE WHEN cloud_synced_at IS NOT NULL AND cloud_synced_at >= closed_at THEN 1 ELSE 0 END) AS backedUpReports,
        SUM(CASE WHEN cloud_synced_at IS NULL OR cloud_synced_at < closed_at THEN 1 ELSE 0 END) AS pendingReportsCount
      FROM daily_sales_reports
      WHERE outlet_id = 'desktop-pos'
    `).get();

    if (summaryOnly) {
      return {
        totalOrders: Number(orderStats?.totalOrders || 0),
        backedUpOrders: Number(orderStats?.backedUpOrders || 0),
        pendingOrdersCount: Number(orderStats?.pendingOrdersCount || 0),
        pendingOrders: [],
        totalReports: Number(reportStats?.totalReports || 0),
        backedUpReports: Number(reportStats?.backedUpReports || 0),
        pendingReportsCount: Number(reportStats?.pendingReportsCount || 0),
        pendingReports: [],
      };
    }

    const pendingOrderRows = database.prepare(`
      SELECT
        order_id AS id, order_id AS orderId, table_number AS tableNumber,
        seat_number AS seatNumber, customer_name AS customerName,
        customer_phone AS customerPhone, waiter_name AS waiterName,
        order_type AS orderType, status, source,
        COALESCE(business_date_key, business_date) AS businessDateKey,
        subtotal_paise AS subtotal, discount_paise AS discountAmount,
        tax_paise AS taxAmount, packing_paise AS packingCharge,
        round_off_paise AS roundOff, total_paise AS totalAmount,
        payment_mode AS paymentMode, split_payment_json AS splitPaymentJson,
        is_settled AS isSettled, created_at AS createdAt,
        updated_at AS updatedAt, settled_at AS settledAt,
        cancelled_at AS cancelledAt, invoice_id AS invoiceId,
        invoice_no AS invoiceNo, token_number AS tokenNumber,
        notes, cancel_reason AS cancelReason, guest_count AS guestCount
      FROM orders
      WHERE outlet_id = 'desktop-pos'
        AND (synced_at IS NULL OR synced_at < updated_at)
      ORDER BY created_at DESC
      LIMIT 200
    `).all();

    const itemsByOrder = new Map();
    if (pendingOrderRows.length > 0) {
      const ids = pendingOrderRows.map(r => r.id);
      const CHUNK_SIZE = 400;
      for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
        const chunk = ids.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        const itemRows = database.prepare(`
          SELECT
            order_id AS orderId, line_id AS lineId, item_id AS id, name,
            unit_price_paise AS price, quantity, kitchen, is_voided AS isVoided,
            is_promo_free AS isPromoFree, metadata_json AS metadataJson
          FROM order_items
          WHERE outlet_id = 'desktop-pos' AND order_id IN (${placeholders})
          ORDER BY line_id ASC
        `).all(...chunk);
        for (const it of itemRows) {
          const meta = safeParseJson(it.metadataJson, {});
          if (!itemsByOrder.has(it.orderId)) itemsByOrder.set(it.orderId, []);
          itemsByOrder.get(it.orderId).push({
            ...meta,
            id: it.id ?? meta.id ?? it.lineId,
            lineId: it.lineId,
            name: it.name,
            quantity: it.quantity,
            price: it.price / 100,
            category: meta.category || '',
            notes: meta.notes || '',
            isVeg: meta.isVeg !== undefined ? Boolean(meta.isVeg) : true,
            isVoided: Boolean(it.isVoided),
            isPromoFree: Boolean(it.isPromoFree),
            kotBatchId: meta.kotBatchId || undefined,
          });
        }
      }
    }

    const pendingOrders = pendingOrderRows.map(o => ({
      ...o,
      invoiceNo: o.invoiceNo || (o.invoiceId ? String(o.invoiceId).replace(/^INV-/, '') : null),
      customerName: o.customerName || o.seatNumber || null,
      splitPayment: safeParseJson(o.splitPaymentJson, null),
      subtotal: o.subtotal / 100,
      discountAmount: o.discountAmount / 100,
      taxAmount: o.taxAmount / 100,
      packingCharge: o.packingCharge / 100,
      roundOff: o.roundOff / 100,
      totalAmount: o.totalAmount / 100,
      isSettled: Boolean(o.isSettled),
      items: itemsByOrder.get(o.id) || [],
    }));

    const pendingReportRows = database.prepare(`
      SELECT
        date_key AS dateKey, formatted_date AS formattedDate,
        total_revenue AS totalRevenue, cash_revenue AS cashRevenue,
        upi_revenue AS upiRevenue, card_revenue AS cardRevenue,
        total_orders AS totalOrders, dine_in_orders AS dineInOrders,
        takeaway_orders AS takeawayOrders, completed_orders AS completedOrders,
        cancelled_orders AS cancelledOrders, total_discount AS totalDiscount,
        total_tax AS totalTax, items_sold_json AS itemsSoldJson,
        closed_at AS closedAt, is_auto_closed AS isAutoClosed
      FROM daily_sales_reports
      WHERE outlet_id = 'desktop-pos'
        AND (cloud_synced_at IS NULL OR cloud_synced_at < closed_at)
      ORDER BY date_key DESC
      LIMIT 30
    `).all();

    const pendingReports = pendingReportRows.map(r => ({
      dateKey: r.dateKey,
      formattedDate: r.formattedDate,
      totalRevenue: Number(r.totalRevenue) || 0,
      cashRevenue: Number(r.cashRevenue) || 0,
      upiRevenue: Number(r.upiRevenue) || 0,
      cardRevenue: Number(r.cardRevenue) || 0,
      totalOrders: Number(r.totalOrders) || 0,
      dineInOrders: Number(r.dineInOrders) || 0,
      takeawayOrders: Number(r.takeawayOrders) || 0,
      completedOrders: Number(r.completedOrders) || 0,
      cancelledOrders: Number(r.cancelledOrders) || 0,
      totalDiscount: Number(r.totalDiscount) || 0,
      totalTax: Number(r.totalTax) || 0,
      itemsSold: safeParseJson(r.itemsSoldJson, []),
      closedAt: Number(r.closedAt) || 0,
      isAutoClosed: Boolean(r.isAutoClosed),
    }));

    return {
      totalOrders: Number(orderStats?.totalOrders || 0),
      backedUpOrders: Number(orderStats?.backedUpOrders || 0),
      pendingOrdersCount: Number(orderStats?.pendingOrdersCount || 0),
      pendingOrders,
      totalReports: Number(reportStats?.totalReports || 0),
      backedUpReports: Number(reportStats?.backedUpReports || 0),
      pendingReportsCount: Number(reportStats?.pendingReportsCount || 0),
      pendingReports,
    };
  }

  if (message.type === 'transfer-order') {
    const { orderId, targetTable } = message.payload || {};
    if (!orderId || !targetTable) throw new Error('orderId and targetTable are required');
    const outletId = 'desktop-pos';
    const now = Date.now();
    const cleanTarget = String(targetTable).trim().slice(0, 50);

    database.exec('BEGIN IMMEDIATE');
    try {
      const existing = database.prepare(
        `SELECT order_id, idempotency_key, table_number, seat_number, metadata_json, is_settled
         FROM orders WHERE outlet_id = ? AND order_id = ?`,
      ).get(outletId, String(orderId));
      if (!existing) throw new Error('Order not found');
      if (existing.is_settled) throw new Error('Cannot transfer a settled order');

      const meta = safeParseJson(existing.metadata_json, {});
      meta.tableNumber = cleanTarget;
      database.prepare(
        `UPDATE orders
         SET table_number = ?, metadata_json = ?, updated_at = ?, synced_at = NULL, version = version + 1
         WHERE outlet_id = ? AND order_id = ?`,
      ).run(cleanTarget, JSON.stringify(meta), now, outletId, String(orderId));

      if (existing.seat_number) {
        database.prepare(
          `DELETE FROM table_seats WHERE outlet_id = ? AND order_id = ?`,
        ).run(outletId, String(orderId));
        database.prepare(
          `INSERT INTO table_seats(outlet_id, table_number, seat_number, order_id, status, updated_at)
           VALUES (?, ?, ?, ?, 'Occupied', ?)
           ON CONFLICT(outlet_id, table_number, seat_number) DO UPDATE SET
             order_id = excluded.order_id, status = 'Occupied', updated_at = excluded.updated_at`,
        ).run(outletId, cleanTarget, existing.seat_number, String(orderId), now);
      }

      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`,
      ).get(outletId);
      const eventId = `sync-transfer-${existing.idempotency_key}-${now}`;
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'update', ?, 'Pending', 0, 0, ?, ?)`,
      ).run(
        outletId,
        eventId,
        Number(sequenceRow.next_sequence),
        String(orderId),
        JSON.stringify({ orderId: String(orderId), updatedData: { tableNumber: cleanTarget, updatedAt: now } }),
        now,
        now,
      );

      database.exec('COMMIT');
      return { ok: true, orderId: String(orderId), tableNumber: cleanTarget, eventId };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'rename-order-customer') {
    const { orderId, customerName } = message.payload || {};
    if (!orderId || !customerName) throw new Error('orderId and customerName are required');
    const outletId = 'desktop-pos';
    const now = Date.now();
    const cleanName = String(customerName).trim().slice(0, 100);

    database.exec('BEGIN IMMEDIATE');
    try {
      const existing = database.prepare(
        `SELECT order_id, idempotency_key, metadata_json, is_settled
         FROM orders WHERE outlet_id = ? AND order_id = ?`,
      ).get(outletId, String(orderId));
      if (!existing) throw new Error('Order not found');
      if (existing.is_settled) throw new Error('Cannot rename a settled order');

      const meta = safeParseJson(existing.metadata_json, {});
      meta.customerName = cleanName;
      database.prepare(
        `UPDATE orders
         SET customer_name = ?, metadata_json = ?, updated_at = ?, synced_at = NULL, version = version + 1
         WHERE outlet_id = ? AND order_id = ?`,
      ).run(cleanName, JSON.stringify(meta), now, outletId, String(orderId));

      const sequenceRow = database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0)+1 AS next_sequence FROM sync_outbox WHERE outlet_id = ?`,
      ).get(outletId);
      const eventId = `sync-rename-${existing.idempotency_key}-${now}`;
      database.prepare(
        `INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, 'order', ?, 'update', ?, 'Pending', 0, 0, ?, ?)`,
      ).run(
        outletId,
        eventId,
        Number(sequenceRow.next_sequence),
        String(orderId),
        JSON.stringify({ orderId: String(orderId), updatedData: { customerName: cleanName, updatedAt: now } }),
        now,
        now,
      );

      database.exec('COMMIT');
      return { ok: true, orderId: String(orderId), customerName: cleanName, eventId };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'merge-table-orders') {
    const { tableNumber } = message.payload || {};
    if (!tableNumber) throw new Error('tableNumber is required');
    const outletId = 'desktop-pos';
    const now = Date.now();
    const norm = (v) => String(v || '').trim().toLowerCase().replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').replace(/^0+(\d+)/, '$1').trim();
    const cleanTarget = norm(tableNumber);

    database.exec('BEGIN IMMEDIATE');
    try {
      const candidates = database.prepare(`
        SELECT order_id AS id, idempotency_key, table_number, seat_number, customer_name,
               subtotal_paise, discount_paise, tax_paise, packing_paise, round_off_paise, total_paise,
               metadata_json, created_at
        FROM orders
        WHERE outlet_id = ? AND is_settled = 0
          AND lower(status) NOT IN ('completed', 'cancelled', 'canceled', 'void')
        ORDER BY created_at ASC
      `).all(outletId).filter((o) => norm(o.table_number) === cleanTarget);

      if (candidates.length < 2) {
        database.exec('ROLLBACK');
        return { ok: false, error: 'At least 2 active orders on the table are required to merge' };
      }

      const primary = candidates[0];
      const secondaries = candidates.slice(1);
      const allIds = candidates.map((c) => c.id);
      const placeholders = allIds.map(() => '?').join(',');
      const allItems = database.prepare(`
        SELECT order_id, item_id, name, unit_price_paise, quantity, kitchen, is_voided, is_promo_free, metadata_json
        FROM order_items
        WHERE outlet_id = ? AND order_id IN (${placeholders}) AND is_voided = 0
        ORDER BY line_id ASC
      `).all(outletId, ...allIds);

      const mergedItems = [];
      let subtotalPaise = 0;
      for (let i = 0; i < allItems.length; i++) {
        const it = allItems[i];
        const meta = safeParseJson(it.metadata_json, {});
        if (!it.is_promo_free) {
          subtotalPaise += Number(it.unit_price_paise || 0) * Number(it.quantity || 1);
        }
        mergedItems.push({
          ...meta,
          id: it.item_id ?? meta.id ?? `m-${i + 1}`,
          name: it.name,
          price: Number(it.unit_price_paise || 0) / 100,
          quantity: Number(it.quantity || 1),
          kitchen: it.kitchen || meta.kitchen || 'Normal',
          isPromoFree: Boolean(it.is_promo_free),
        });
      }

      const discountPaise = candidates.reduce((s, c) => s + Number(c.discount_paise || 0), 0);
      const taxPaise = candidates.reduce((s, c) => s + Number(c.tax_paise || 0), 0);
      const packingPaise = candidates.reduce((s, c) => s + Number(c.packing_paise || 0), 0);
      const totalPaise = Math.max(0, subtotalPaise - discountPaise + taxPaise + packingPaise);

      const primaryMeta = safeParseJson(primary.metadata_json, {});
      primaryMeta.isMerged = true;
      primaryMeta.mergedOrderIds = secondaries.map((s) => s.id);

      database.prepare(`DELETE FROM order_items WHERE outlet_id = ? AND order_id = ?`).run(outletId, primary.id);
      for (let idx = 0; idx < mergedItems.length; idx++) {
        const it = mergedItems[idx];
        database.prepare(`
          INSERT INTO order_items(outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity, kitchen, is_voided, is_promo_free, metadata_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        `).run(
          outletId,
          primary.id,
          `${primary.id}:m:${idx + 1}`,
          Number(it.id) || null,
          String(it.name || 'Item').slice(0, 100),
          Math.round(Number(it.price || 0) * 100),
          Math.max(1, Math.min(99, Number(it.quantity) || 1)),
          it.kitchen ? String(it.kitchen).slice(0, 30) : null,
          it.isPromoFree ? 1 : 0,
          JSON.stringify(it),
        );
      }

      database.prepare(`
        UPDATE orders SET
          subtotal_paise = ?, discount_paise = ?, tax_paise = ?, packing_paise = ?, total_paise = ?,
          metadata_json = ?, updated_at = ?, synced_at = NULL, version = version + 1
        WHERE outlet_id = ? AND order_id = ?
      `).run(subtotalPaise, discountPaise, taxPaise, packingPaise, totalPaise, JSON.stringify(primaryMeta), now, outletId, primary.id);

      let seq = Number(database.prepare(
        `SELECT COALESCE(MAX(sequence_no),0) AS max_seq FROM sync_outbox WHERE outlet_id = ?`,
      ).get(outletId)?.max_seq || 0);

      seq += 1;
      database.prepare(`
        INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
        VALUES (?, ?, ?, 'order', ?, 'update', ?, 'Pending', 0, 0, ?, ?)
      `).run(
        outletId,
        `sync-merge-${primary.idempotency_key}-${now}`,
        seq,
        primary.id,
        JSON.stringify({
          orderId: primary.id,
          updatedData: {
            items: mergedItems,
            subtotal: subtotalPaise / 100,
            discountAmount: discountPaise / 100,
            taxAmount: taxPaise / 100,
            packingCharge: packingPaise / 100,
            totalAmount: totalPaise / 100,
            isMerged: true,
            updatedAt: now,
          },
        }),
        now,
        now,
      );

      for (const sec of secondaries) {
        database.prepare(`
          UPDATE orders SET
            status = 'Cancelled', is_settled = 1, cancelled_at = ?, cancel_reason = ?,
            updated_at = ?, synced_at = NULL, version = version + 1
          WHERE outlet_id = ? AND order_id = ?
        `).run(now, `Merged into ${primary.id}`, now, outletId, sec.id);
        database.prepare(`UPDATE order_items SET is_voided = 1 WHERE outlet_id = ? AND order_id = ?`).run(outletId, sec.id);
        database.prepare(`DELETE FROM table_seats WHERE outlet_id = ? AND order_id = ?`).run(outletId, sec.id);
        seq += 1;
        database.prepare(`
          INSERT INTO sync_outbox(outlet_id, event_id, sequence_no, entity_type, entity_id, operation, payload_json, state, retry_count, next_attempt_at, created_at, updated_at)
          VALUES (?, ?, ?, 'order', ?, 'cancel', ?, 'Pending', 0, 0, ?, ?)
        `).run(
          outletId,
          `sync-merge-cancel-${sec.idempotency_key}-${now}`,
          seq,
          sec.id,
          JSON.stringify({ orderId: sec.id, reason: `Merged into ${primary.id}`, cancelledAt: now }),
          now,
          now,
        );
      }

      database.exec('COMMIT');
      return {
        ok: true,
        primaryOrder: {
          id: primary.id,
          tableNumber: primary.table_number,
          customerName: primary.customer_name,
          items: mergedItems,
          subtotal: subtotalPaise / 100,
          discountAmount: discountPaise / 100,
          taxAmount: taxPaise / 100,
          packingCharge: packingPaise / 100,
          totalAmount: totalPaise / 100,
          isMerged: true,
        },
        mergedCount: candidates.length,
      };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'mark-backup-synced') {
    const orderUpdates = Array.isArray(message.orderUpdates) ? message.orderUpdates : [];
    const reportUpdates = Array.isArray(message.reportUpdates) ? message.reportUpdates : [];
    if (orderUpdates.length === 0 && reportUpdates.length === 0) {
      const hasLegacyIds = (Array.isArray(message.orderIds) && message.orderIds.length > 0)
        || (Array.isArray(message.reportDateKeys) && message.reportDateKeys.length > 0);
      if (hasLegacyIds) {
        throw new Error('Revision-safe orderUpdates/reportUpdates with timestamps are required');
      }
      return { ok: true, markedOrders: 0, markedReports: 0 };
    }
    database.exec('BEGIN IMMEDIATE');
    try {
      let markedOrders = 0;
      let markedReports = 0;
      if (orderUpdates.length > 0) {
        const stmt = database.prepare(
          `UPDATE orders SET synced_at = updated_at
           WHERE outlet_id = 'desktop-pos' AND order_id = ? AND updated_at <= ?`,
        );
        for (const u of orderUpdates) {
          if (!u?.id) continue;
          const res = stmt.run(String(u.id), Number(u.updatedAt || 0));
          markedOrders += Number(res.changes || 0);
        }
      }

      if (reportUpdates.length > 0) {
        const stmt = database.prepare(
          `UPDATE daily_sales_reports SET cloud_synced_at = closed_at
           WHERE outlet_id = 'desktop-pos' AND date_key = ? AND closed_at <= ?`,
        );
        for (const r of reportUpdates) {
          if (!r?.dateKey) continue;
          const res = stmt.run(String(r.dateKey), Number(r.closedAt || 0));
          markedReports += Number(res.changes || 0);
        }
      }
      database.exec('COMMIT');
      return { ok: true, markedOrders, markedReports };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  throw new Error(`Unknown SQLite worker operation: ${message.type}`);
}

parentPort.on('message', async (message) => {
  try {
    const result = await handleMessage(message);
    parentPort.postMessage({ id: message.id, ok: true, result });
  } catch (error) {
    parentPort.postMessage({
      id: message.id,
      ok: false,
      error: error?.message || String(error),
    });
  }
});
