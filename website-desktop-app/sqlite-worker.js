const { parentPort } = require('node:worker_threads');
const { DatabaseSync, backup } = require('node:sqlite');

let database = null;
let databasePath = '';

const MIGRATIONS = new Map([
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

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_business_created
      ON orders(outlet_id, business_date, created_at, order_id);
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_status_updated
      ON orders(outlet_id, status, updated_at);
    CREATE INDEX IF NOT EXISTS idx_order_items_outlet_order
      ON order_items(outlet_id, order_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_outlet_issued
      ON invoices(outlet_id, issued_at, invoice_id);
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
  `);
}

function initialize(filePath) {
  databasePath = filePath;
  database = new DatabaseSync(databasePath);
  configureDatabase(database);
  ensureSchema();
  return { ok: true, path: databasePath };
}

function handleMessage(message) {
  if (message.type === 'initialize') {
    return initialize(message.path);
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
    backup(database, message.destination);
    return { ok: true, path: message.destination };
  }

  throw new Error(`Unknown SQLite worker operation: ${message.type}`);
}

parentPort.on('message', (message) => {
  try {
    parentPort.postMessage({ id: message.id, ok: true, result: handleMessage(message) });
  } catch (error) {
    parentPort.postMessage({
      id: message.id,
      ok: false,
      error: error?.message || String(error),
    });
  }
});
