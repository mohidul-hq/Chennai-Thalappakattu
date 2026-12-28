const { parentPort } = require('node:worker_threads');
const { DatabaseSync, backup } = require('node:sqlite');

let database = null;
let databasePath = '';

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
    CREATE INDEX IF NOT EXISTS idx_orders_outlet_businesskey
      ON orders(outlet_id, business_date_key);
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
    CREATE INDEX IF NOT EXISTS idx_sync_outbox_server_fifo
      ON sync_outbox_server(outlet_id, state, next_attempt_at, sequence_no);
  `);
}

function initialize(filePath) {
  databasePath = filePath;
  database = new DatabaseSync(databasePath);
  configureDatabase(database);
  ensureSchema();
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
    const invoiceNo = String(order.invoiceNo || '').slice(0, 100);
    const invoiceId = invoiceNo ? `INV-${invoiceNo}` : `INV-${orderId}`;
    const rupeesToPaise = (value) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
    };
    const businessDate = String(order.businessDateKey || new Date(Number(order.createdAt) || now).toISOString().slice(0, 10));
    const items = Array.isArray(order.items) ? order.items.slice(0, 100) : [];

    database.exec('BEGIN IMMEDIATE');
    try {
      database.prepare(
        `INSERT INTO orders(
          outlet_id,order_id,idempotency_key,table_number,seat_number,order_type,status,
          source,business_date,subtotal_paise,discount_paise,tax_paise,packing_paise,
          round_off_paise,total_paise,payment_mode,is_settled,created_at,updated_at,
          settled_at,cancelled_at,invoice_id
        ) VALUES(
          $outletId,$orderId,$idempotencyKey,$tableNumber,$seatNumber,$orderType,$status,
          'pos',$businessDate,$subtotalPaise,$discountPaise,$taxPaise,$packingPaise,
          $roundOffPaise,$totalPaise,$paymentMode,$isSettled,$createdAt,$updatedAt,
          $settledAt,$cancelledAt,$invoiceId
        )
        ON CONFLICT(outlet_id,order_id) DO UPDATE SET
          status=excluded.status,
          subtotal_paise=excluded.subtotal_paise,
          discount_paise=excluded.discount_paise,
          tax_paise=excluded.tax_paise,
          packing_paise=excluded.packing_paise,
          round_off_paise=excluded.round_off_paise,
          total_paise=excluded.total_paise,
          payment_mode=excluded.payment_mode,
          is_settled=excluded.is_settled,
          updated_at=excluded.updated_at,
          settled_at=excluded.settled_at,
          cancelled_at=excluded.cancelled_at,
          invoice_id=excluded.invoice_id,
          version=orders.version+1`,
      ).run({
        outletId,
        orderId,
        idempotencyKey,
        tableNumber: String(order.tableNumber || '').slice(0, 50),
        seatNumber: /^TT\d+$/i.test(String(order.customerName || ''))
          ? String(order.customerName).toUpperCase()
          : null,
        orderType: order.orderType === 'Takeaway' ? 'Takeaway' : 'Dine-In',
        status: String(order.status || 'New').slice(0, 30),
        businessDate,
        subtotalPaise: rupeesToPaise(order.subtotal),
        discountPaise: rupeesToPaise(order.discountAmount),
        taxPaise: rupeesToPaise(order.taxAmount),
        packingPaise: rupeesToPaise(order.packingCharge),
        roundOffPaise: rupeesToPaise(order.roundOff),
        totalPaise: rupeesToPaise(order.totalAmount),
        paymentMode: String(order.paymentMode || 'Pending').slice(0, 30),
        isSettled: order.isSettled ? 1 : 0,
        createdAt: Number(order.createdAt) || now,
        updatedAt: Number(order.updatedAt) || Number(order.createdAt) || now,
        settledAt: Number(order.settledAt) || null,
        cancelledAt: Number(order.cancelledAt) || null,
        invoiceId,
      });

      if (invoiceNo) {
        database.prepare(
          `INSERT INTO invoices(
            outlet_id,invoice_id,invoice_no,order_id,business_date,subtotal_paise,
            discount_paise,tax_paise,packing_paise,round_off_paise,total_paise,
            snapshot_json,issued_at
          ) VALUES(
            $outletId,$invoiceId,$invoiceNo,$orderId,$businessDate,$subtotalPaise,
            $discountPaise,$taxPaise,$packingPaise,$roundOffPaise,$totalPaise,
            $snapshotJson,$issuedAt
          ) ON CONFLICT(outlet_id,invoice_id) DO NOTHING`,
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
          snapshotJson: JSON.stringify(order),
          issuedAt: Number(order.createdAt) || now,
        });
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
        $outletId: outletId,
        $eventId: eventId,
        $sequenceNo: Number(sequenceRow.next_sequence),
        $orderId: orderId,
        $payloadJson: JSON.stringify(order),
        $now: now,
      });
      database.prepare(
        `INSERT INTO idempotency_keys(
          outlet_id,idempotency_key,operation,entity_type,entity_id,response_json,created_at
        ) VALUES(
          $outletId,$idempotencyKey,'upsert-order','order',$orderId,NULL,$now
        ) ON CONFLICT(outlet_id,idempotency_key) DO NOTHING`,
      ).run({ outletId, idempotencyKey, orderId, now });
      database.exec('COMMIT');
      return { ok: true, eventId };
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'get-pending-sync') {
    const limit = Math.max(1, Math.min(200, Number(message.limit) || 200));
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
    const limit = Math.max(1, Math.min(200, Number(message.limit) || 200));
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
    backup(database, message.destination);
    return { ok: true, path: message.destination };
  }

  // ============================================================
  // NEW OPERATIONS FOR SQLITE-FIRST POS ARCHITECTURE
  // ============================================================

  if (message.type === 'get-active-orders') {
    const limit = Math.max(1, Math.min(500, Number(message.limit) || 500));
    const includeSettled = Boolean(message.includeSettled);
    const outletId = 'desktop-pos';

    let whereClause = `WHERE outlet_id = $outletId AND (status NOT IN ('Cancelled','Completed') OR is_settled = 0)`;
    if (includeSettled) {
      whereClause = `WHERE outlet_id = $outletId`;
    }

    const orders = database.prepare(
      `SELECT
        order_id as id, idempotency_key as idempotencyKey, table_number as tableNumber,
        seat_number as seatNumber, order_type as orderType, status, source,
        business_date as businessDateKey, subtotal_paise as subtotal,
        discount_paise as discountAmount, tax_paise as taxAmount,
        packing_paise as packingCharge, round_off_paise as roundOff,
        total_paise as totalAmount, payment_mode as paymentMode,
        is_settled as isSettled, created_at as createdAt, updated_at as updatedAt,
        settled_at as settledAt, cancelled_at as cancelledAt,
        invoice_id as invoiceId
       FROM orders
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT ?`
    ).all({ outletId }, limit);

    const items = database.prepare(
      `SELECT outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity,
              kitchen, is_voided, is_promo_free, metadata_json
       FROM order_items
       WHERE outlet_id = ?`
    ).all(outletId);

    const itemsByOrder = new Map();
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

    return orders.map(o => ({
      ...o,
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
        `SELECT order_id, idempotency_key, invoice_id, business_date, total_paise, is_settled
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
          invoiceNo: existingInvoiceRow?.invoice_no || String(existingOrder.invoice_id || '').replace(/^INV-/, ''),
          settledAt: now,
          alreadySettled: true,
        };
      }

      const idempotencyKey = existingOrder.idempotency_key;
      const invoiceId = existingOrder.invoice_id;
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

      let finalInvoiceNo = customInvoiceNo;
      if (!finalInvoiceNo) {
        // ATOMIC increment using INSERT ... ON CONFLICT with RETURNING
        // Thread-safe: prevents duplicate invoice numbers under concurrent settlement
        const result = database.prepare(
          `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
           VALUES (?, 'POS', ?, 1, ?)
           ON CONFLICT(outlet_id, series, business_date)
           DO UPDATE SET last_value = (invoice_counters.last_value + 1), updated_at = excluded.updated_at
           RETURNING last_value`
        ).all(outletId, businessDate, now);

        const nextVal = result.length > 0 ? result[0].last_value : 1;
        finalInvoiceNo = `POS-${businessDate}-${String(nextVal).padStart(4, '0')}`;
      }
      const finalInvoiceId = `INV-${finalInvoiceNo}`;

      database.prepare(
        `UPDATE orders SET
          status = 'Completed',
          payment_mode = ?,
          is_settled = 1,
          subtotal_paise = ?,
          discount_paise = ?,
          tax_paise = ?,
          packing_paise = ?,
          round_off_paise = ?,
          total_paise = ?,
          updated_at = ?,
          settled_at = ?,
          invoice_id = ?
        WHERE outlet_id = ? AND order_id = ?`
      ).run(
        paymentMode, subtotalPaise, discountPaise, taxPaise, packingPaise, roundOffPaise, totalPaise,
        now, now, finalInvoiceId, outletId, orderId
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

      // Payment record for every settlement (not only split) so daily
      // reconciliation counts each payment exactly once
      const paymentIdempotency = `${idempotencyKey}-settle`;
      database.prepare(
        `INSERT INTO payments(
          outlet_id, payment_id, order_id, method, amount_paise, reference,
          status, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, NULL, 'Recorded', ?, ?)
        ON CONFLICT(outlet_id, idempotency_key) DO NOTHING`
      ).run(
        outletId, `PAY-${orderId}-${now}`, orderId,
        splitPayment ? 'Split' : String(paymentMode || 'Cash').slice(0, 30),
        totalPaise, paymentIdempotency, now
      );

      if (splitPayment) {
        const cashPaise = rupeesToPaise(splitPayment.cashAmount || 0);
        const upiPaise = rupeesToPaise(splitPayment.upiAmount || 0);
        const cardPaise = rupeesToPaise(splitPayment.cardAmount || 0);
        // Store split payment in payments table
        const paymentId = `PAY-${orderId}-${now}`;
        database.prepare(
          `INSERT INTO payments(outlet_id, payment_id, order_id, method, amount_paise, reference, status, idempotency_key, created_at)
           VALUES (?, ?, ?, 'Split', ?, ?, 'Recorded', ?, ?)`
        ).run(outletId, paymentId, orderId, totalPaise, finalInvoiceNo, `${idempotencyKey}-split`, now);
      }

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
        `SELECT order_id, idempotency_key, invoice_id, business_date, status, is_settled
         FROM orders WHERE outlet_id = ? AND order_id = ?`
      ).get(outletId, orderId);

      if (!existingOrder) throw new Error('Order not found');
      if (existingOrder.is_settled) throw new Error('Cannot update settled order');

      const idempotencyKey = existingOrder.idempotency_key;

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

      database.prepare(
        `UPDATE orders SET
          status = 'Preparing',
          subtotal_paise = ?,
          discount_paise = ?,
          tax_paise = ?,
          packing_paise = ?,
          round_off_paise = ?,
          total_paise = ?,
          updated_at = ?
        WHERE outlet_id = ? AND order_id = ?`
      ).run(subtotalPaise, discountPaise, taxPaise, packingPaise, roundOffPaise, totalPaise, now, outletId, orderId);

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
      database.exec('ROLLBACK');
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
      database.exec('ROLLBACK');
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
      database.exec('ROLLBACK');
      throw error;
    }
  }

  if (message.type === 'get-next-token') {
    const outletId = 'desktop-pos';
    const now = Date.now();
    const businessDate = new Date().toISOString().slice(0, 10);

    // Check if we need to reset at 2 AM IST
    const currentDate = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(currentDate.getTime() + istOffset);
    const businessDayStart = new Date(istNow);
    businessDayStart.setHours(2, 0, 0, 0);
    if (istNow < businessDayStart) {
      businessDayStart.setDate(businessDayStart.getDate() - 1);
    }
    const businessDateKey = businessDayStart.toISOString().slice(0, 10);

    // ATOMIC increment using INSERT ... ON CONFLICT with RETURNING
    // This is thread-safe and prevents race conditions
    // If counter exists, increment last_value; if not, insert with value 1
    const result = database.prepare(
      `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
       VALUES (?, 'TOKEN', ?, 1, ?)
       ON CONFLICT(outlet_id, series, business_date)
       DO UPDATE SET last_value = (invoice_counters.last_value + 1), updated_at = excluded.updated_at
       RETURNING last_value`
    ).all(outletId, businessDateKey, now);

    const nextVal = result.length > 0 ? result[0].last_value : 1;
    const tokenNumber = String(nextVal).padStart(3, '0');

    return { ok: true, token: tokenNumber, businessDate: businessDateKey };
  }

  if (message.type === 'get-next-invoice') {
    const outletId = 'desktop-pos';
    const now = Date.now();

    // Use IST business date calculation (2 AM cutoff) - same as get-next-token
    const currentDate = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(currentDate.getTime() + istOffset);
    const businessDayStart = new Date(istNow);
    businessDayStart.setHours(2, 0, 0, 0);
    if (istNow < businessDayStart) {
      businessDayStart.setDate(businessDayStart.getDate() - 1);
    }
    const businessDateKey = businessDayStart.toISOString().slice(0, 10);

    // ATOMIC increment using INSERT ... ON CONFLICT with RETURNING
    // This is thread-safe and prevents race conditions
    // If counter exists, increment last_value; if not, insert with value 1
    const result = database.prepare(
      `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
       VALUES (?, 'POS', ?, 1, ?)
       ON CONFLICT(outlet_id, series, business_date)
       DO UPDATE SET last_value = (invoice_counters.last_value + 1), updated_at = excluded.updated_at
       RETURNING last_value`
    ).all(outletId, businessDateKey, now);

    const nextVal = result.length > 0 ? result[0].last_value : 1;
    const invoiceNo = `POS-${businessDateKey}-${String(nextVal).padStart(4, '0')}`;

    return { ok: true, invoiceNo, businessDate: businessDateKey };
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
    ).run(outletId, tableNumber, seatNumber, orderId || null, status || 'Available', now);

    return { ok: true };
  }

  if (message.type === 'release-table-seat') {
    const { tableNumber, seatNumber } = message.payload || {};
    if (!tableNumber || !seatNumber) throw new Error('tableNumber and seatNumber required');

    const outletId = 'desktop-pos';
    const now = Date.now();

    database.prepare(
      `UPDATE table_seats SET order_id = NULL, status = 'Available', updated_at = ?
       WHERE outlet_id = ? AND table_number = ? AND seat_number = ?`
    ).run(now, outletId, tableNumber, seatNumber);

    return { ok: true };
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
