/**
 * Server-side SQLite operations for Electron Desktop POS
 *
 * Uses Node.js built-in node:sqlite (DatabaseSync) directly so Server Actions
 * and API routes inside Electron's internal Next.js server share the exact same
 * authoritative local SQLite database as website-desktop-app/sqlite-worker.js.
 *
 * On fresh installs where the SQLite file does not yet exist, parent directories
 * and the full schema (v1 -> v2 -> v3 + indexes) are created automatically.
 */

import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

let database: DatabaseSync | null = null;
let databasePath = '';

export const OUTLET_ID = 'desktop-pos';

/**
 * Resolves the unified SQLite database path shared between Electron main/worker
 * and the embedded Next.js server. Never falls back to a mismatched filename.
 */
export async function backupSqliteDatabase(filePath: string | undefined, destPath: string): Promise<void> {
  const db = getDatabase(filePath);
  await backup(db, destPath);
}

export function resolveSqliteDbPath(explicitPath?: string): string {
  const candidates = [
    explicitPath,
    process.env.FLOWPOS_SQLITE_PATH,
    process.env.SQLITE_DB_PATH,
  ];
  for (const c of candidates) {
    if (c && c.trim()) {
      return path.resolve(c.trim());
    }
  }
  // Electron default userData path fallback
  const appData = process.env.APPDATA
    || (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library', 'Application Support')
      : path.join(os.homedir(), '.config'));
  // Prefer existing FlowPOS / flowpos-desktop DB if present, otherwise FlowPOS
  const flowPosPath = path.join(appData, 'FlowPOS', 'flowpos.sqlite3');
  const flowPosDesktopPath = path.join(appData, 'flowpos-desktop', 'flowpos.sqlite3');
  if (fs.existsSync(flowPosPath)) return flowPosPath;
  if (fs.existsSync(flowPosDesktopPath)) return flowPosDesktopPath;
  return flowPosPath;
}

/**
 * Deterministic 2:00 AM IST business day key (UTC+5:30 - 2h = UTC+3:30 = +12,600,000 ms).
 */
export function getSqliteBusinessDateKey(timestamp: number | string = Date.now()): string {
  const t = typeof timestamp === 'string' ? new Date(timestamp).getTime() : Number(timestamp);
  const valid = Number.isFinite(t) && t > 0 ? t : Date.now();
  const adjusted = new Date(valid + 12600000);
  const yyyy = adjusted.getUTCFullYear();
  const mm = String(adjusted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(adjusted.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatInvoiceNo(businessDateKey: string, seq: number, prefix = 'CT'): string {
  const cleanPrefix = String(prefix || 'CT').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 3) || 'CT';
  const parts = String(businessDateKey || '').split('-');
  const yymmdd = parts.length === 3
    ? `${parts[0].slice(-2)}${parts[1].padStart(2, '0')}${parts[2].padStart(2, '0')}`
    : getSqliteBusinessDateKey().replace(/-/g, '').slice(2);
  return `${cleanPrefix}${yymmdd}-${String(Math.max(1, Math.floor(seq))).padStart(4, '0')}`;
}

export function formatTakeawayTokenNo(seq: number): string {
  return String(Math.max(1, Math.floor(seq))).padStart(3, '0');
}

function rupeesToPaise(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) : 0;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'object') return raw as T;
  try {
    return JSON.parse(String(raw)) as T;
  } catch {
    return fallback;
  }
}

function extractColumnNames(db: DatabaseSync, tableName: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function addColumnIfMissing(db: DatabaseSync, tableName: string, columnName: string, definition: string): void {
  const cols = extractColumnNames(db, tableName);
  if (!cols.has(columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

const SCHEMA_V1 = `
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
    FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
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
    FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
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
`;

const SCHEMA_V2 = `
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
    updated_at INTEGER,
    PRIMARY KEY (outlet_id, event_id),
    FOREIGN KEY (outlet_id) REFERENCES outlets(outlet_id) ON UPDATE CASCADE ON DELETE RESTRICT
  );
`;

const SCHEMA_V3 = `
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
`;

export function ensureSqliteSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL,
      checksum TEXT NOT NULL
    );
  `);

  const applied = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  const appliedVersions = new Set(applied.map((row) => row.version));

  const runMigration = (version: number, fn: () => void) => {
    if (appliedVersions.has(version)) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      fn();
      db.prepare('INSERT INTO schema_migrations (version, applied_at, checksum) VALUES (?, ?, ?)')
        .run(version, Date.now(), `migration-${version}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  };

  runMigration(1, () => {
    db.exec(SCHEMA_V1);
  });

  runMigration(2, () => {
    db.exec(SCHEMA_V2);
    addColumnIfMissing(db, 'orders', 'business_date_key', 'TEXT');
  });

  runMigration(3, () => {
    db.exec(SCHEMA_V3);
    // Ensure columns on orders for full POS / Kitchen / Online / Multi-seat parity
    addColumnIfMissing(db, 'orders', 'business_date_key', 'TEXT');
    addColumnIfMissing(db, 'orders', 'customer_name', 'TEXT');
    addColumnIfMissing(db, 'orders', 'customer_phone', 'TEXT');
    addColumnIfMissing(db, 'orders', 'waiter_name', 'TEXT');
    addColumnIfMissing(db, 'orders', 'invoice_no', 'TEXT');
    addColumnIfMissing(db, 'orders', 'token_number', 'TEXT');
    addColumnIfMissing(db, 'orders', 'split_payment_json', 'TEXT');
    addColumnIfMissing(db, 'orders', 'notes', 'TEXT');
    addColumnIfMissing(db, 'orders', 'cancel_reason', 'TEXT');
    addColumnIfMissing(db, 'orders', 'guest_count', 'INTEGER');
    addColumnIfMissing(db, 'orders', 'kot_batches_json', 'TEXT');
    addColumnIfMissing(db, 'orders', 'metadata_json', 'TEXT');
    addColumnIfMissing(db, 'orders', 'synced_at', 'INTEGER');
    // Ensure columns on invoices
    addColumnIfMissing(db, 'invoices', 'payment_mode', 'TEXT');
    addColumnIfMissing(db, 'invoices', 'is_settled', 'INTEGER NOT NULL DEFAULT 1');
    // Ensure updated_at exists on sync_outbox_server (older v2 tables lacked it)
    addColumnIfMissing(db, 'sync_outbox_server', 'updated_at', 'INTEGER');
  });

  // Always verify critical columns & indexes exist (handles externally created DBs gracefully)
  addColumnIfMissing(db, 'orders', 'business_date_key', 'TEXT');
  addColumnIfMissing(db, 'orders', 'customer_name', 'TEXT');
  addColumnIfMissing(db, 'orders', 'invoice_no', 'TEXT');
  addColumnIfMissing(db, 'invoices', 'payment_mode', 'TEXT');
  addColumnIfMissing(db, 'invoices', 'is_settled', 'INTEGER NOT NULL DEFAULT 1');
  addColumnIfMissing(db, 'sync_outbox_server', 'updated_at', 'INTEGER');

  // Comprehensive performance indexes for Dashboard, Reports, Net Sales, Kitchen, Floor & Sync
  db.exec(`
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

  const now = Date.now();
  db.prepare(
    `INSERT INTO outlets(outlet_id, name, created_at, updated_at)
     VALUES (?, 'Desktop POS', ?, ?)
     ON CONFLICT(outlet_id) DO NOTHING`,
  ).run(OUTLET_ID, now, now);
}

function initializeDatabase(dbPath: string): DatabaseSync {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 30000');
  db.exec('PRAGMA wal_autocheckpoint = 1000');
  ensureSqliteSchema(db);
  return db;
}

function getDatabase(filePath?: string): DatabaseSync {
  const resolved = resolveSqliteDbPath(filePath);
  if (!database || databasePath !== resolved) {
    if (database) {
      try { database.close(); } catch { /* ignore */ }
    }
    database = initializeDatabase(resolved);
    databasePath = resolved;
  }
  return database;
}

export function closeDatabase(): void {
  if (database) {
    try { database.close(); } catch { /* ignore */ }
  }
  database = null;
  databasePath = '';
}

export function isServerSqliteAvailable(filePath?: string): boolean {
  try {
    const resolved = resolveSqliteDbPath(filePath);
    if (!resolved) return false;
    const db = getDatabase(resolved);
    const result = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    return result?.quick_check === 'ok';
  } catch {
    return false;
  }
}

export function canUseServerSqlite(filePath?: string): boolean {
  return isServerSqliteAvailable(filePath);
}

export interface SqliteOrderItem {
  id: number | string | null;
  lineId: string;
  name: string;
  price: number;
  quantity: number;
  kitchen: string | null;
  isVoided: boolean;
  isPromoFree: boolean;
  metadata: any;
  [key: string]: any;
}

export interface SqliteOrder {
  id: string;
  idempotencyKey: string;
  tableNumber: string | null;
  seatNumber: string | null;
  customerName: string | null;
  customerPhone: string | null;
  waiterName: string | null;
  orderType: string;
  status: string;
  source: string;
  businessDateKey: string;
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  packingCharge: number;
  roundOff: number;
  totalAmount: number;
  paymentMode: string;
  splitPayment: any;
  notes: string | null;
  cancelReason: string | null;
  guestCount: number | null;
  tokenNumber: string | null;
  kotBatches: any[];
  isSettled: boolean;
  createdAt: number;
  updatedAt: number;
  settledAt: number | null;
  cancelledAt: number | null;
  invoiceId: string | null;
  invoiceNo: string | null;
  syncedAt: number | null;
  items: SqliteOrderItem[];
}

function hydrateOrdersWithItems(db: DatabaseSync, rows: any[]): SqliteOrder[] {
  if (rows.length === 0) return [];
  const orderIds = rows.map((r) => r.id).filter(Boolean);
  const itemsByOrder = new Map<string, SqliteOrderItem[]>();

  // Chunk IN queries to stay well below SQLite's 999 variable limit
  const CHUNK_SIZE = 400;
  for (let i = 0; i < orderIds.length; i += CHUNK_SIZE) {
    const chunk = orderIds.slice(i, i + CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const itemRows = db.prepare(`
      SELECT
        order_id, line_id, item_id, name, unit_price_paise, quantity,
        kitchen, is_voided, is_promo_free, metadata_json
      FROM order_items
      WHERE outlet_id = ? AND order_id IN (${placeholders})
      ORDER BY line_id ASC
    `).all(OUTLET_ID, ...chunk) as any[];

    for (const item of itemRows) {
      const meta = safeParseJson<Record<string, any>>(item.metadata_json, {});
      const list = itemsByOrder.get(item.order_id) || [];
      list.push({
        ...meta,
        id: item.item_id ?? meta.id ?? item.line_id,
        lineId: item.line_id,
        name: item.name,
        price: Number(item.unit_price_paise) / 100,
        quantity: Number(item.quantity) || 1,
        kitchen: item.kitchen ?? meta.kitchen ?? null,
        isVoided: Boolean(item.is_voided),
        isPromoFree: Boolean(item.is_promo_free),
        metadata: meta,
      });
      itemsByOrder.set(item.order_id, list);
    }
  }

  return rows.map((o) => {
    const meta = safeParseJson<Record<string, any>>(o.metadataJson, {});
    const resolvedInvoiceNo = o.invoiceNo || (o.invoiceId ? String(o.invoiceId).replace(/^INV-/, '') : null);
    const seatNumber = o.seatNumber || meta.seatNumber || null;
    const customerName = o.customerName || meta.customerName || seatNumber || null;
    return {
      ...meta,
      id: o.id,
      idempotencyKey: o.idempotencyKey,
      tableNumber: o.tableNumber || null,
      seatNumber,
      customerName,
      customerPhone: o.customerPhone || meta.customerPhone || null,
      waiterName: o.waiterName || meta.waiterName || null,
      orderType: o.orderType,
      status: o.status,
      source: o.source,
      businessDateKey: o.businessDateKey || o.businessDate || getSqliteBusinessDateKey(o.createdAt),
      subtotal: Number(o.subtotal || 0) / 100,
      discountAmount: Number(o.discountAmount || 0) / 100,
      taxAmount: Number(o.taxAmount || 0) / 100,
      packingCharge: Number(o.packingCharge || 0) / 100,
      roundOff: Number(o.roundOff || 0) / 100,
      totalAmount: Number(o.totalAmount || 0) / 100,
      paymentMode: o.paymentMode || 'Pending',
      splitPayment: safeParseJson(o.splitPaymentJson, meta.splitPayment || null),
      notes: o.notes || meta.notes || null,
      cancelReason: o.cancelReason || meta.cancelReason || null,
      guestCount: o.guestCount ?? meta.guestCount ?? null,
      tokenNumber: o.tokenNumber || meta.tokenNumber || null,
      kotBatches: safeParseJson(o.kotBatchesJson, meta.kotBatches || []),
      isSettled: Boolean(o.isSettled),
      createdAt: Number(o.createdAt) || 0,
      updatedAt: Number(o.updatedAt) || 0,
      settledAt: o.settledAt ? Number(o.settledAt) : null,
      cancelledAt: o.cancelledAt ? Number(o.cancelledAt) : null,
      invoiceId: o.invoiceId || null,
      invoiceNo: resolvedInvoiceNo,
      syncedAt: o.syncedAt ? Number(o.syncedAt) : null,
      items: itemsByOrder.get(o.id) || [],
    };
  });
}

const ORDER_SELECT_COLUMNS = `
  order_id as id,
  idempotency_key as idempotencyKey,
  table_number as tableNumber,
  seat_number as seatNumber,
  customer_name as customerName,
  customer_phone as customerPhone,
  waiter_name as waiterName,
  order_type as orderType,
  status,
  source,
  COALESCE(business_date_key, business_date) as businessDateKey,
  business_date as businessDate,
  subtotal_paise as subtotal,
  discount_paise as discountAmount,
  tax_paise as taxAmount,
  packing_paise as packingCharge,
  round_off_paise as roundOff,
  total_paise as totalAmount,
  payment_mode as paymentMode,
  split_payment_json as splitPaymentJson,
  notes,
  cancel_reason as cancelReason,
  guest_count as guestCount,
  token_number as tokenNumber,
  kot_batches_json as kotBatchesJson,
  metadata_json as metadataJson,
  is_settled as isSettled,
  created_at as createdAt,
  updated_at as updatedAt,
  settled_at as settledAt,
  cancelled_at as cancelledAt,
  invoice_id as invoiceId,
  invoice_no as invoiceNo,
  synced_at as syncedAt
`;

export function getSqliteActiveOrders(filePath?: string, limit = 500, includeSettled = false): SqliteOrder[] {
  const db = getDatabase(filePath);
  const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 500));

  const whereClause = includeSettled
    ? `WHERE outlet_id = ?`
    : `WHERE outlet_id = ? AND (status NOT IN ('Cancelled','Completed') OR is_settled = 0)`;

  const rows = db.prepare(`
    SELECT ${ORDER_SELECT_COLUMNS}
    FROM orders
    ${whereClause}
    ORDER BY created_at DESC
    LIMIT ?
  `).all(OUTLET_ID, safeLimit) as any[];

  return hydrateOrdersWithItems(db, rows);
}

export function getSqliteOrdersByDate(filePath: string | undefined, dateKey: string, limit = 500): SqliteOrder[] {
  try {
    const db = getDatabase(filePath);
    const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 500));
    const rows = db.prepare(`
      SELECT ${ORDER_SELECT_COLUMNS}
      FROM orders
      WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(OUTLET_ID, dateKey, safeLimit) as any[];
    return hydrateOrdersWithItems(db, rows);
  } catch (error) {
    console.error('getSqliteOrdersByDate error:', error);
    return [];
  }
}

export function getSqliteAdminOrders(
  filePath: string | undefined,
  options?: {
    dateRange?: 'today' | 'yesterday' | '7days' | '30days' | 'all' | 'custom';
    startDate?: string;
    endDate?: string;
    limit?: number;
  },
): SqliteOrder[] {
  try {
    const db = getDatabase(filePath);
    const range = options?.dateRange || 'today';
    const limit = Math.max(1, Math.min(5000, Number(options?.limit) || 1500));
    const todayKey = getSqliteBusinessDateKey();

    let rows: any[] = [];
    if (range === 'today') {
      const recentCutoff = Date.now() - 16 * 60 * 60 * 1000;
      rows = db.prepare(`
        SELECT ${ORDER_SELECT_COLUMNS}
        FROM orders
        WHERE outlet_id = ?
          AND (
            COALESCE(business_date_key, business_date) = ?
            OR (is_settled = 0 AND LOWER(status) NOT IN ('cancelled','canceled','completed') AND created_at >= ?)
          )
        ORDER BY created_at DESC
        LIMIT ?
      `).all(OUTLET_ID, todayKey, recentCutoff, limit) as any[];
    } else if (range === 'yesterday') {
      const yKey = getSqliteBusinessDateKey(Date.now() - 24 * 60 * 60 * 1000);
      rows = db.prepare(`
        SELECT ${ORDER_SELECT_COLUMNS}
        FROM orders
        WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) = ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(OUTLET_ID, yKey, limit) as any[];
    } else if (range === '7days') {
      const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
      rows = db.prepare(`
        SELECT ${ORDER_SELECT_COLUMNS}
        FROM orders
        WHERE outlet_id = ? AND created_at >= ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(OUTLET_ID, cutoff, limit) as any[];
    } else if (range === '30days') {
      const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
      rows = db.prepare(`
        SELECT ${ORDER_SELECT_COLUMNS}
        FROM orders
        WHERE outlet_id = ? AND created_at >= ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(OUTLET_ID, cutoff, limit) as any[];
    } else if (range === 'custom' && options?.startDate && options?.endDate) {
      const startMs = new Date(`${options.startDate}T00:00:00`).getTime();
      const endMs = new Date(`${options.endDate}T23:59:59.999`).getTime();
      rows = db.prepare(`
        SELECT ${ORDER_SELECT_COLUMNS}
        FROM orders
        WHERE outlet_id = ? AND created_at >= ? AND created_at <= ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(OUTLET_ID, startMs, endMs, limit) as any[];
    } else {
      rows = db.prepare(`
        SELECT ${ORDER_SELECT_COLUMNS}
        FROM orders
        WHERE outlet_id = ?
        ORDER BY created_at DESC
        LIMIT ?
      `).all(OUTLET_ID, limit) as any[];
    }

    return hydrateOrdersWithItems(db, rows);
  } catch (error) {
    console.error('getSqliteAdminOrders error:', error);
    return [];
  }
}

/**
 * Helper: finds the true highest invoice sequence number for a business date
 * across both `invoice_counters` and actual committed `orders` / `invoices`.
 */
function getMaxCommittedInvoiceSeq(db: DatabaseSync, businessDateKey: string): number {
  const counterRow = db.prepare(
    `SELECT last_value FROM invoice_counters
     WHERE outlet_id = ? AND series = 'POS' AND business_date = ?`,
  ).get(OUTLET_ID, businessDateKey) as { last_value: number } | undefined;

  let maxSeq = Number(counterRow?.last_value || 0);

  // Also check highest sequence in orders/invoices for this date so counters never drift behind
  const invoiceRows = db.prepare(`
    SELECT invoice_no FROM invoices
    WHERE outlet_id = ? AND business_date = ?
  `).all(OUTLET_ID, businessDateKey) as Array<{ invoice_no: string }>;

  for (const row of invoiceRows) {
    const seq = parseInvoiceSeqForDate(row.invoice_no, businessDateKey);
    if (seq > maxSeq) maxSeq = seq;
  }

  const orderRows = db.prepare(`
    SELECT invoice_no, invoice_id FROM orders
    WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) = ?
      AND (invoice_no IS NOT NULL OR invoice_id IS NOT NULL)
  `).all(OUTLET_ID, businessDateKey) as Array<{ invoice_no: string | null; invoice_id: string | null }>;

  for (const row of orderRows) {
    const raw = row.invoice_no || (row.invoice_id ? String(row.invoice_id).replace(/^INV-/, '') : '');
    const seq = parseInvoiceSeqForDate(raw, businessDateKey);
    if (seq > maxSeq) maxSeq = seq;
  }

  return maxSeq;
}

function parseInvoiceSeqForDate(invoiceNo: string | null | undefined, businessDateKey: string): number {
  if (!invoiceNo) return 0;
  const s = String(invoiceNo).trim().toUpperCase();
  if (!s || s.startsWith('INV-OFF-') || s.startsWith('ORD-')) return 0;
  const compactMatch = s.match(/^[A-Z0-9]{2,3}(\d{6})-(\d+)$/);
  if (compactMatch) {
    const yy = compactMatch[1].slice(0, 2);
    const mm = compactMatch[1].slice(2, 4);
    const dd = compactMatch[1].slice(4, 6);
    if (`20${yy}-${mm}-${dd}` !== businessDateKey) return 0;
    return parseInt(compactMatch[2], 10) || 0;
  }
  const posMatch = s.match(/^POS-(\d{4}-\d{2}-\d{2})-(\d+)$/);
  if (posMatch) {
    if (posMatch[1] !== businessDateKey) return 0;
    return parseInt(posMatch[2], 10) || 0;
  }
  const slashMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{2})\/(\d+)$/);
  if (slashMatch) {
    const fullDate = `20${slashMatch[1]}-${slashMatch[2]}-${slashMatch[3]}`;
    if (fullDate !== businessDateKey) return 0;
    return parseInt(slashMatch[4], 10) || 0;
  }
  return 0;
}

/**
 * READ-ONLY preview of the next invoice number. NEVER increments invoice_counters!
 */
export function peekNextInvoiceFromSqlite(filePath?: string): string | null {
  try {
    const db = getDatabase(filePath);
    const businessDateKey = getSqliteBusinessDateKey();
    const maxSeq = getMaxCommittedInvoiceSeq(db, businessDateKey);
    return formatInvoiceNo(businessDateKey, maxSeq + 1);
  } catch (error) {
    console.error('peekNextInvoiceFromSqlite error:', error);
    return null;
  }
}

/**
 * ATOMIC allocation of the next invoice number. Call ONLY when committing an order/invoice.
 */
export function getNextInvoiceFromSqlite(filePath?: string): string | null {
  try {
    const db = getDatabase(filePath);
    const now = Date.now();
    const businessDateKey = getSqliteBusinessDateKey();

    db.exec('BEGIN IMMEDIATE');
    try {
      const nextVal = getMaxCommittedInvoiceSeq(db, businessDateKey) + 1;
      const invoiceNo = formatInvoiceNo(businessDateKey, nextVal);
      db.prepare(
        `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
         VALUES (?, 'POS', ?, ?, ?)
         ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
           last_value = MAX(invoice_counters.last_value, excluded.last_value),
           updated_at = excluded.updated_at`,
      ).run(OUTLET_ID, businessDateKey, nextVal, now);
      db.exec('COMMIT');
      return invoiceNo;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (error) {
    console.error('getNextInvoiceFromSqlite error:', error);
    return null;
  }
}

/**
 * READ-ONLY preview of the next takeaway token. NEVER increments invoice_counters!
 */
export function peekNextTakeawayTokenFromSqlite(filePath?: string): string | null {
  try {
    const db = getDatabase(filePath);
    const businessDateKey = getSqliteBusinessDateKey();
    const counterRow = db.prepare(
      `SELECT last_value FROM invoice_counters
       WHERE outlet_id = ? AND series = 'TOKEN' AND business_date = ?`,
    ).get(OUTLET_ID, businessDateKey) as { last_value: number } | undefined;
    const nextVal = Number(counterRow?.last_value || 0) + 1;
    return formatTakeawayTokenNo(nextVal);
  } catch (error) {
    console.error('peekNextTakeawayTokenFromSqlite error:', error);
    return null;
  }
}

/**
 * ATOMIC allocation of the next takeaway token. Call ONLY when committing a takeaway order.
 */
export function getNextTakeawayTokenFromSqlite(filePath?: string): string | null {
  try {
    const db = getDatabase(filePath);
    const now = Date.now();
    const businessDateKey = getSqliteBusinessDateKey();

    db.exec('BEGIN IMMEDIATE');
    try {
      const counterRow = db.prepare(
        `SELECT last_value FROM invoice_counters
         WHERE outlet_id = ? AND series = 'TOKEN' AND business_date = ?`,
      ).get(OUTLET_ID, businessDateKey) as { last_value: number } | undefined;
      const nextVal = Number(counterRow?.last_value || 0) + 1;
      const tokenNumber = formatTakeawayTokenNo(nextVal);

      db.prepare(
        `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
         VALUES (?, 'TOKEN', ?, ?, ?)
         ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
           last_value = MAX(invoice_counters.last_value, excluded.last_value),
           updated_at = excluded.updated_at`,
      ).run(OUTLET_ID, businessDateKey, nextVal, now);
      db.exec('COMMIT');
      return tokenNumber;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } catch (error) {
    console.error('getNextTakeawayTokenFromSqlite error:', error);
    return null;
  }
}

export function getSqliteArchivedOrders(filePath?: string, limit = 100): any[] {
  try {
    const db = getDatabase(filePath);
    const safeLimit = Math.max(1, Math.min(2000, Number(limit) || 100));
    const rows = db.prepare(`
      SELECT
        i.outlet_id AS outletId,
        i.invoice_id AS invoiceId,
        i.invoice_no AS invoiceNo,
        i.order_id AS orderId,
        i.business_date AS businessDate,
        i.subtotal_paise AS subtotalPaise,
        i.discount_paise AS discountPaise,
        i.tax_paise AS taxPaise,
        i.packing_paise AS packingPaise,
        i.round_off_paise AS roundOffPaise,
        i.total_paise AS totalPaise,
        i.snapshot_json AS snapshotJson,
        i.issued_at AS issuedAt
      FROM invoices i
      WHERE i.outlet_id = ?
      ORDER BY i.issued_at DESC
      LIMIT ?
    `).all(OUTLET_ID, safeLimit) as any[];

    return rows.map((row) => {
      const snap = safeParseJson<Record<string, any>>(row.snapshotJson, {});
      return {
        ...snap,
        id: snap.id || row.orderId,
        outletId: row.outletId,
        invoiceId: row.invoiceId,
        invoiceNo: row.invoiceNo,
        orderId: row.orderId,
        businessDateKey: row.businessDate,
        businessDate: row.businessDate,
        subtotal: Number(row.subtotalPaise || 0) / 100,
        discountAmount: Number(row.discountPaise || 0) / 100,
        taxAmount: Number(row.taxPaise || 0) / 100,
        packingCharge: Number(row.packingPaise || 0) / 100,
        roundOff: Number(row.roundOffPaise || 0) / 100,
        totalAmount: Number(row.totalPaise || 0) / 100,
        issuedAt: Number(row.issuedAt) || 0,
      };
    });
  } catch (error) {
    console.error('getSqliteArchivedOrders error:', error);
    return [];
  }
}

export interface SqliteTableSeat {
  tableNumber: string;
  seatNumber: string;
  orderId: string | null;
  status: string;
  updatedAt: number;
}

interface SqliteTableSeatRow {
  table_number: string;
  seat_number: string;
  order_id: string | null;
  status: string;
  updated_at: number;
}

export function getSqliteTableSeats(filePath?: string): SqliteTableSeat[] {
  try {
    const db = getDatabase(filePath);
    const rows = db.prepare(`
      SELECT table_number, seat_number, order_id, status, updated_at
      FROM table_seats
      WHERE outlet_id = ?
      ORDER BY table_number ASC, seat_number ASC
    `).all(OUTLET_ID) as unknown as SqliteTableSeatRow[];

    return rows.map((row) => ({
      tableNumber: row.table_number,
      seatNumber: row.seat_number,
      orderId: row.order_id,
      status: row.status,
      updatedAt: row.updated_at,
    }));
  } catch (error) {
    console.error('getSqliteTableSeats error:', error);
    return [];
  }
}

export interface SqliteDailySalesSummary {
  totalRevenue: number;
  cashRevenue: number;
  upiRevenue: number;
  cardRevenue: number;
  totalOrders: number;
  dineInOrders: number;
  takeawayOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  totalDiscount: number;
  totalTax: number;
  itemsSold: Array<{ name: string; quantity: number; totalAmount: number }>;
}

export interface SqliteHistoricalZReport extends SqliteDailySalesSummary {
  dateKey: string;
  formattedDate: string;
  closedAt: number;
  isAutoClosed: boolean;
  cashDrawer?: any;
}

/**
 * Computes exact daily sales summary directly from SQLite `orders` + `order_items`.
 * Financial integrity guarantee:
 *  - Unsettled running orders NEVER inflate revenue / net sales!
 *  - Cancelled orders are counted separately and excluded from revenue.
 *  - totalRevenue strictly equals cashRevenue + upiRevenue + cardRevenue.
 */
export function getSqliteDailySales(filePath: string | undefined, dateKey: string): SqliteDailySalesSummary {
  try {
    const db = getDatabase(filePath);
    const orders = getSqliteOrdersByDate(db ? filePath : undefined, dateKey, 5000);

    let cashRevenue = 0;
    let upiRevenue = 0;
    let cardRevenue = 0;
    let totalDiscount = 0;
    let totalTax = 0;
    let completedOrders = 0;
    let cancelledOrders = 0;
    let dineInOrders = 0;
    let takeawayOrders = 0;
    const itemMap = new Map<string, { quantity: number; totalAmount: number }>();

    for (const o of orders) {
      const s = String(o.status || '').toLowerCase().trim();
      const isCancelled = s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt);
      if (isCancelled) {
        cancelledOrders += 1;
        continue;
      }

      const tbl = String(o.tableNumber || '').toLowerCase().trim();
      const orderType = String(o.orderType || '').toLowerCase().trim();
      if (orderType === 'takeaway' || tbl.includes('takeaway') || tbl.includes('parcel')) {
        takeawayOrders += 1;
      } else {
        dineInOrders += 1;
      }

      const isSettled = Boolean(o.isSettled) || s === 'completed';
      if (!isSettled) continue;

      completedOrders += 1;
      const total = Number(o.totalAmount || 0);
      totalDiscount += Number(o.discountAmount || 0);
      totalTax += Number(o.taxAmount || 0);

      const mode = String(o.paymentMode || '').toLowerCase().trim();
      if (mode === 'split' && o.splitPayment) {
        cashRevenue += Number(o.splitPayment.cashAmount || 0);
        upiRevenue += Number(o.splitPayment.upiAmount || 0);
        cardRevenue += Number(o.splitPayment.cardAmount || 0);
      } else if (mode === 'upi' || mode === 'qr' || mode === 'online' || mode === 'gpay' || mode === 'phonepe' || mode === 'paytm') {
        upiRevenue += total;
      } else if (mode === 'card' || mode === 'pos' || mode === 'debit' || mode === 'credit') {
        cardRevenue += total;
      } else {
        cashRevenue += total;
      }

      for (const it of o.items || []) {
        if (!it || it.isVoided) continue;
        const name = String(it.name || 'Item').trim();
        const qty = Number(it.quantity) || 1;
        const unitPrice = Number(it.price) || 0;
        const lineTotal = Number(it.totalAmount) || unitPrice * qty || 0;
        const existing = itemMap.get(name) || { quantity: 0, totalAmount: 0 };
        itemMap.set(name, {
          quantity: existing.quantity + qty,
          totalAmount: existing.totalAmount + lineTotal,
        });
      }
    }

    const totalRevenue = Math.round((cashRevenue + upiRevenue + cardRevenue) * 100) / 100;
    const itemsSold = Array.from(itemMap.entries())
      .map(([name, data]) => ({
        name,
        quantity: data.quantity,
        totalAmount: Math.round(data.totalAmount * 100) / 100,
      }))
      .sort((a, b) => b.quantity - a.quantity);

    return {
      totalRevenue,
      cashRevenue: Math.round(cashRevenue * 100) / 100,
      upiRevenue: Math.round(upiRevenue * 100) / 100,
      cardRevenue: Math.round(cardRevenue * 100) / 100,
      totalOrders: completedOrders,
      completedOrders,
      cancelledOrders,
      dineInOrders,
      takeawayOrders,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      totalTax: Math.round(totalTax * 100) / 100,
      itemsSold,
    };
  } catch (error) {
    console.error('getSqliteDailySales error:', error);
    return {
      totalRevenue: 0,
      cashRevenue: 0,
      upiRevenue: 0,
      cardRevenue: 0,
      totalOrders: 0,
      dineInOrders: 0,
      takeawayOrders: 0,
      completedOrders: 0,
      cancelledOrders: 0,
      totalDiscount: 0,
      totalTax: 0,
      itemsSold: [],
    };
  }
}

export function saveSqliteDailySalesReport(filePath: string | undefined, report: SqliteHistoricalZReport): void {
  const db = getDatabase(filePath);
  db.prepare(`
    INSERT INTO daily_sales_reports(
      outlet_id, date_key, formatted_date,
      total_revenue, cash_revenue, upi_revenue, card_revenue,
      total_orders, dine_in_orders, takeaway_orders,
      completed_orders, cancelled_orders,
      total_discount, total_tax,
      items_sold_json, cash_drawer_json,
      closed_at, is_auto_closed
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(outlet_id, date_key) DO UPDATE SET
      formatted_date = excluded.formatted_date,
      total_revenue = excluded.total_revenue,
      cash_revenue = excluded.cash_revenue,
      upi_revenue = excluded.upi_revenue,
      card_revenue = excluded.card_revenue,
      total_orders = excluded.total_orders,
      dine_in_orders = excluded.dine_in_orders,
      takeaway_orders = excluded.takeaway_orders,
      completed_orders = excluded.completed_orders,
      cancelled_orders = excluded.cancelled_orders,
      total_discount = excluded.total_discount,
      total_tax = excluded.total_tax,
      items_sold_json = excluded.items_sold_json,
      cash_drawer_json = COALESCE(excluded.cash_drawer_json, daily_sales_reports.cash_drawer_json),
      closed_at = excluded.closed_at,
      is_auto_closed = excluded.is_auto_closed
  `).run(
    OUTLET_ID,
    report.dateKey,
    report.formattedDate || report.dateKey,
    Number(report.totalRevenue) || 0,
    Number(report.cashRevenue) || 0,
    Number(report.upiRevenue) || 0,
    Number(report.cardRevenue) || 0,
    Number(report.totalOrders) || 0,
    Number(report.dineInOrders) || 0,
    Number(report.takeawayOrders) || 0,
    Number(report.completedOrders) || 0,
    Number(report.cancelledOrders) || 0,
    Number(report.totalDiscount) || 0,
    Number(report.totalTax) || 0,
    JSON.stringify(report.itemsSold || []),
    report.cashDrawer ? JSON.stringify(report.cashDrawer) : null,
    Number(report.closedAt) || Date.now(),
    report.isAutoClosed ? 1 : 0,
  );
}

export function getSqliteLastResetDate(filePath?: string): string | null {
  try {
    const db = getDatabase(filePath);
    const row = db.prepare(
      `SELECT value_json FROM settings WHERE outlet_id = ? AND key = 'last_reset_business_date' LIMIT 1`,
    ).get(OUTLET_ID) as { value_json: string } | undefined;
    if (row?.value_json) {
      const parsed = safeParseJson<string | null>(row.value_json, null);
      if (parsed && /^\d{4}-\d{2}-\d{2}$/.test(parsed)) return parsed;
    }
    // If never recorded yet, check if there are unclosed orders from an earlier business date
    const todayKey = getSqliteBusinessDateKey();
    const olderRow = db.prepare(
      `SELECT COALESCE(business_date_key, business_date) AS dk
       FROM orders
       WHERE outlet_id = ? AND COALESCE(business_date_key, business_date) < ?
       ORDER BY dk DESC LIMIT 1`,
    ).get(OUTLET_ID, todayKey) as { dk: string } | undefined;
    if (olderRow?.dk) {
      // Only return the earlier date if it hasn't been closed in daily_sales_reports yet
      const closed = db.prepare(
        `SELECT date_key FROM daily_sales_reports WHERE outlet_id = ? AND date_key = ? LIMIT 1`,
      ).get(OUTLET_ID, olderRow.dk);
      if (!closed) return olderRow.dk;
    }
    return null;
  } catch {
    return null;
  }
}

export function setSqliteLastResetDate(filePath: string | undefined, dateKey: string): void {
  try {
    const db = getDatabase(filePath);
    const now = Date.now();
    db.prepare(`
      INSERT INTO settings(outlet_id, key, value_json, updated_at)
      VALUES (?, 'last_reset_business_date', ?, ?)
      ON CONFLICT(outlet_id, key) DO UPDATE SET
        value_json = excluded.value_json,
        updated_at = excluded.updated_at
    `).run(OUTLET_ID, JSON.stringify(dateKey), now);
  } catch (err) {
    console.warn('setSqliteLastResetDate error:', (err as Error)?.message);
  }
}

export function getSqliteHistoricalZReports(filePath?: string, limit = 30): SqliteHistoricalZReport[] {
  try {
    const db = getDatabase(filePath);
    const safeLimit = Math.max(1, Math.min(365, Number(limit) || 30));

    const rows = db.prepare(`
      SELECT
        date_key, formatted_date,
        total_revenue, cash_revenue, upi_revenue, card_revenue,
        total_orders, dine_in_orders, takeaway_orders,
        completed_orders, cancelled_orders,
        total_discount, total_tax,
        items_sold_json, cash_drawer_json,
        closed_at, is_auto_closed
      FROM daily_sales_reports
      WHERE outlet_id = ?
      ORDER BY date_key DESC
      LIMIT ?
    `).all(OUTLET_ID, safeLimit) as any[];

    const byDate = new Map<string, SqliteHistoricalZReport>();
    for (const row of rows) {
      byDate.set(row.date_key, {
        dateKey: row.date_key,
        formattedDate: row.formatted_date,
        totalRevenue: Number(row.total_revenue) || 0,
        cashRevenue: Number(row.cash_revenue) || 0,
        upiRevenue: Number(row.upi_revenue) || 0,
        cardRevenue: Number(row.card_revenue) || 0,
        totalOrders: Number(row.total_orders) || 0,
        dineInOrders: Number(row.dine_in_orders) || 0,
        takeawayOrders: Number(row.takeaway_orders) || 0,
        completedOrders: Number(row.completed_orders) || 0,
        cancelledOrders: Number(row.cancelled_orders) || 0,
        totalDiscount: Number(row.total_discount) || 0,
        totalTax: Number(row.total_tax) || 0,
        itemsSold: safeParseJson(row.items_sold_json, []),
        cashDrawer: safeParseJson(row.cash_drawer_json, undefined),
        closedAt: Number(row.closed_at) || 0,
        isAutoClosed: Boolean(row.is_auto_closed),
      });
    }

    // Backfill any dates present in `orders` that don't yet have a closed Z-report (including today!)
    const dateRows = db.prepare(`
      SELECT DISTINCT COALESCE(business_date_key, business_date) AS dateKey
      FROM orders
      WHERE outlet_id = ?
      ORDER BY dateKey DESC
      LIMIT ?
    `).all(OUTLET_ID, safeLimit) as Array<{ dateKey: string }>;

    const todayKey = getSqliteBusinessDateKey();
    for (const d of dateRows) {
      if (!d.dateKey) continue;
      if (!byDate.has(d.dateKey) || d.dateKey === todayKey) {
        const live = getSqliteDailySales(filePath, d.dateKey);
        if (live.totalOrders > 0 || live.cancelledOrders > 0 || d.dateKey === todayKey) {
          byDate.set(d.dateKey, {
            dateKey: d.dateKey,
            formattedDate: d.dateKey,
            ...live,
            closedAt: Date.now(),
            isAutoClosed: d.dateKey !== todayKey,
          });
        }
      }
    }

    return Array.from(byDate.values())
      .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
      .slice(0, safeLimit);
  } catch (error) {
    console.error('getSqliteHistoricalZReports error:', error);
    return [];
  }
}

/**
 * Pull-sync helper: writes incoming remote (MongoDB / online QR) orders into local SQLite
 * WITHOUT re-enqueuing them into sync_outbox (avoids echo loops).
 * Uses LWW timestamp check so newer local unsettled changes are never overwritten.
 */
export function upsertRemoteOrdersIntoSqlite(filePath: string | undefined, remoteOrders: any[]): number {
  if (!Array.isArray(remoteOrders) || remoteOrders.length === 0) return 0;
  const db = getDatabase(filePath);
  const now = Date.now();
  let applied = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const order of remoteOrders) {
      if (!order?.id) continue;
      const orderId = String(order.id).slice(0, 100);
      const idempotencyKey = String(order.idempotencyKey || orderId).slice(0, 200);
      const incomingUpdatedAt = Number(order.updatedAt || order.settledAt || order.createdAt || 0);

      const existing = db.prepare(
        `SELECT updated_at, is_settled, synced_at FROM orders WHERE outlet_id = ? AND order_id = ?`,
      ).get(OUTLET_ID, orderId) as { updated_at: number; is_settled: number; synced_at: number | null } | undefined;

      if (existing) {
        if (incomingUpdatedAt <= 0) continue;
        // Never overwrite a locally settled order with stale unsettled remote state
        if (existing.is_settled && !order.isSettled) continue;
        // Equal-or-newer local wins deterministically
        if (Number(existing.updated_at || 0) >= incomingUpdatedAt) continue;
        // Protect unsynced local edits
        if (existing.synced_at === null || Number(existing.synced_at || 0) < Number(existing.updated_at || 0)) continue;
      }

      const effectiveUpdatedAt = incomingUpdatedAt > 0 ? incomingUpdatedAt : now;

      const businessDateKey = String(
        order.businessDateKey || getSqliteBusinessDateKey(order.createdAt || now),
      );
      const invoiceNo = order.invoiceNo ? String(order.invoiceNo).slice(0, 100) : null;
      const invoiceId = invoiceNo ? `INV-${invoiceNo}` : (order.invoiceId || null);
      const rawSeat = order.seatNumber
        || (/^TT\d+$/i.test(String(order.customerName || '')) ? String(order.customerName).toUpperCase() : null);
      const rawCustomer = order.customerName ? String(order.customerName).slice(0, 100) : rawSeat;

      const orderTypeRaw = String(order.orderType || 'Dine-In');
      const orderType = orderTypeRaw === 'Takeaway'
        ? 'Takeaway'
        : orderTypeRaw === 'Customer'
          ? 'Customer'
          : 'Dine-In';

      db.prepare(`
        INSERT INTO orders(
          outlet_id, order_id, idempotency_key, table_number, seat_number,
          customer_name, customer_phone, waiter_name, order_type, status, source,
          business_date, business_date_key,
          subtotal_paise, discount_paise, tax_paise, packing_paise, round_off_paise, total_paise,
          payment_mode, split_payment_json, notes, cancel_reason, guest_count, token_number,
          kot_batches_json, metadata_json, is_settled, created_at, updated_at,
          settled_at, cancelled_at, invoice_id, invoice_no, synced_at
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?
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
        OUTLET_ID,
        orderId,
        idempotencyKey,
        order.tableNumber ? String(order.tableNumber).slice(0, 50) : null,
        rawSeat ? String(rawSeat).slice(0, 50) : null,
        rawCustomer,
        order.customerPhone ? String(order.customerPhone).slice(0, 30) : null,
        order.waiterName ? String(order.waiterName).slice(0, 100) : null,
        orderType,
        String(order.status || 'New').slice(0, 30),
        String(order.source || 'online').slice(0, 30),
        businessDateKey,
        businessDateKey,
        rupeesToPaise(order.subtotal),
        rupeesToPaise(order.discountAmount),
        rupeesToPaise(order.taxAmount),
        rupeesToPaise(order.packingCharge),
        rupeesToPaise(order.roundOff),
        rupeesToPaise(order.totalAmount),
        String(order.paymentMode || 'Pending').slice(0, 30),
        order.splitPayment ? JSON.stringify(order.splitPayment) : null,
        order.notes ? String(order.notes).slice(0, 500) : null,
        order.cancelReason ? String(order.cancelReason).slice(0, 300) : null,
        order.guestCount ? Number(order.guestCount) : null,
        order.tokenNumber ? String(order.tokenNumber).slice(0, 20) : null,
        Array.isArray(order.kotBatches) ? JSON.stringify(order.kotBatches) : null,
        JSON.stringify({
          tableNumber: order.tableNumber,
          seatNumber: rawSeat,
          customerName: rawCustomer,
          waiterName: order.waiterName,
          trackingToken: order.trackingToken,
          deviceId: order.deviceId,
          idempotencyKeys: Array.isArray(order.idempotencyKeys) ? order.idempotencyKeys : undefined,
          isMerged: Boolean(order.isMerged),
          hasAddons: Boolean(order.hasAddons),
          totalRounds: order.totalRounds,
          isCustomerOrder: Boolean(order.isCustomerOrder),
          isPosOrder: Boolean(order.isPosOrder),
          pendingKotBatch: order.pendingKotBatch || undefined,
          promotion: order.promotion || undefined,
          source: order.source,
        }),
        order.isSettled ? 1 : 0,
        Number(order.createdAt) || now,
        effectiveUpdatedAt,
        order.settledAt ? Number(order.settledAt) : null,
        order.cancelledAt ? Number(order.cancelledAt) : null,
        invoiceId,
        invoiceNo,
        effectiveUpdatedAt,
      );

      if (Array.isArray(order.items) && order.items.length > 0) {
        db.prepare(`DELETE FROM order_items WHERE outlet_id = ? AND order_id = ?`).run(OUTLET_ID, orderId);
        for (let idx = 0; idx < Math.min(100, order.items.length); idx += 1) {
          const item = order.items[idx];
          db.prepare(`
            INSERT INTO order_items(
              outlet_id, order_id, line_id, item_id, name, unit_price_paise,
              quantity, kitchen, is_voided, is_promo_free, metadata_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            OUTLET_ID,
            orderId,
            `${orderId}:${idx + 1}`,
            Number(item.id) || null,
            String(item.name || 'Item').slice(0, 100),
            rupeesToPaise(item.price),
            Math.max(1, Math.min(99, Number(item.quantity) || 1)),
            item.kitchen ? String(item.kitchen).slice(0, 30) : null,
            item.isVoided ? 1 : 0,
            item.isPromoFree ? 1 : 0,
            JSON.stringify(item),
          );
        }
      }

      // Align invoice counter monotonically when remote orders carry a POS invoice number
      if (invoiceNo) {
        const seq = parseInvoiceSeqForDate(invoiceNo, businessDateKey);
        if (seq > 0) {
          db.prepare(`
            INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
            VALUES (?, 'POS', ?, ?, ?)
            ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET
              last_value = MAX(invoice_counters.last_value, excluded.last_value),
              updated_at = excluded.updated_at
          `).run(OUTLET_ID, businessDateKey, seq, now);
        }
      }

      // Update table_seats if Dine-In order carries a seat
      if (orderType === 'Dine-In' && order.tableNumber && rawSeat) {
        const cleanTable = String(order.tableNumber).replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '').replace(/^0+(\d+)/, '$1').trim();
        if (cleanTable) {
          if (order.isSettled || String(order.status || '').toLowerCase() === 'cancelled') {
            db.prepare(`
              UPDATE table_seats SET order_id = NULL, status = 'Available', updated_at = ?
              WHERE outlet_id = ? AND table_number = ? AND seat_number = ? AND order_id = ?
            `).run(now, OUTLET_ID, cleanTable, rawSeat, orderId);
          } else {
            db.prepare(`
              INSERT INTO table_seats(outlet_id, table_number, seat_number, order_id, status, updated_at)
              VALUES (?, ?, ?, ?, 'Occupied', ?)
              ON CONFLICT(outlet_id, table_number, seat_number) DO UPDATE SET
                order_id = excluded.order_id,
                status = excluded.status,
                updated_at = excluded.updated_at
            `).run(OUTLET_ID, cleanTable, rawSeat, orderId, now);
          }
        }
      }

      applied += 1;
    }

    db.exec('COMMIT');
    return applied;
  } catch (err) {
    db.exec('ROLLBACK');
    console.error('upsertRemoteOrdersIntoSqlite error:', err);
    return 0;
  }
}

export function getSqliteCatalog(filePath?: string): { categories: any[]; items: any[]; settings: Record<string, any> } | null {
  try {
    const db = getDatabase(filePath);
    const catRows = db.prepare(`
      SELECT category_id, name, status, sort_order, updated_at
      FROM categories WHERE outlet_id = ? ORDER BY sort_order ASC, category_id ASC
    `).all(OUTLET_ID) as any[];

    const itemRows = db.prepare(`
      SELECT item_id, category_id, name, price_paise, dietary, status, kitchen, metadata_json, updated_at
      FROM menu_items WHERE outlet_id = ? ORDER BY item_id ASC
    `).all(OUTLET_ID) as any[];

    const settingRows = db.prepare(`
      SELECT key, value_json FROM settings WHERE outlet_id = ?
    `).all(OUTLET_ID) as any[];

    if (catRows.length === 0 && itemRows.length === 0 && settingRows.length === 0) {
      return null;
    }

    const categories = catRows.map((c) => ({
      id: c.category_id,
      name: c.name,
      status: c.status,
      sortOrder: c.sort_order,
    }));

    const items = itemRows.map((it) => {
      const meta = safeParseJson<Record<string, any>>(it.metadata_json, {});
      return {
        ...meta,
        id: it.item_id,
        categoryId: it.category_id,
        name: it.name,
        price: Number(it.price_paise) / 100,
        dietary: it.dietary,
        status: it.status,
        kitchen: it.kitchen,
      };
    });

    const settings: Record<string, any> = {};
    for (const s of settingRows) {
      settings[s.key] = safeParseJson(s.value_json, null);
    }

    return { categories, items, settings };
  } catch (err) {
    console.error('getSqliteCatalog error:', err);
    return null;
  }
}

export function saveSqliteCatalog(
  filePath: string | undefined,
  catalog: { categories?: any[]; items?: any[]; settings?: Record<string, any> },
): void {
  const db = getDatabase(filePath);
  const now = Date.now();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (Array.isArray(catalog.categories)) {
      const stmt = db.prepare(`
        INSERT INTO categories(outlet_id, category_id, name, status, sort_order, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, category_id) DO UPDATE SET
          name = excluded.name,
          status = excluded.status,
          sort_order = excluded.sort_order,
          updated_at = excluded.updated_at
      `);
      catalog.categories.forEach((c, idx) => {
        const id = Number(c.id);
        if (!Number.isFinite(id)) return;
        stmt.run(OUTLET_ID, id, String(c.name || ''), String(c.status || 'Active'), Number(c.sortOrder ?? idx), now);
      });
    }

    if (Array.isArray(catalog.items)) {
      const stmt = db.prepare(`
        INSERT INTO menu_items(
          outlet_id, item_id, category_id, name, price_paise, dietary, status, kitchen, metadata_json, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(outlet_id, item_id) DO UPDATE SET
          category_id = excluded.category_id,
          name = excluded.name,
          price_paise = excluded.price_paise,
          dietary = excluded.dietary,
          status = excluded.status,
          kitchen = excluded.kitchen,
          metadata_json = excluded.metadata_json,
          updated_at = excluded.updated_at,
          version = menu_items.version + 1
      `);
      for (const it of catalog.items) {
        const id = Number(it.id);
        if (!Number.isFinite(id)) continue;
        stmt.run(
          OUTLET_ID,
          id,
          Number(it.categoryId || 1),
          String(it.name || ''),
          rupeesToPaise(it.price),
          String(it.dietary || 'Veg'),
          String(it.status || 'Available'),
          String(it.kitchen || 'Normal'),
          JSON.stringify(it),
          now,
        );
      }
    }

    if (catalog.settings && typeof catalog.settings === 'object') {
      const stmt = db.prepare(`
        INSERT INTO settings(outlet_id, key, value_json, updated_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(outlet_id, key) DO UPDATE SET
          value_json = excluded.value_json,
          updated_at = excluded.updated_at,
          version = settings.version + 1
      `);
      for (const [k, v] of Object.entries(catalog.settings)) {
        if (k === '_id' || k === 'outletId') continue;
        stmt.run(OUTLET_ID, k, JSON.stringify(v), now);
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function ensureOfflineAuthTable(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS local_auth_users (
      outlet_id TEXT NOT NULL,
      username TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      offline_expires_at INTEGER NOT NULL,
      last_verified_at INTEGER NOT NULL,
      is_revoked INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (outlet_id, username)
    );
  `);
}

export function provisionOfflineCredential(
  username: string,
  password: string,
  role = 'admin',
  graceDays = 7,
  filePath?: string,
): boolean {
  try {
    const db = getDatabase(filePath);
    ensureOfflineAuthTable(db);
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) return false;

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(cleanPass, salt, 64).toString('hex');
    const now = Date.now();
    const expiresAt = now + graceDays * 24 * 60 * 60 * 1000;

    db.prepare(`
      INSERT INTO local_auth_users(
        outlet_id, username, role, password_hash, password_salt, offline_expires_at, last_verified_at, is_revoked
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0)
      ON CONFLICT(outlet_id, username) DO UPDATE SET
        role = excluded.role,
        password_hash = excluded.password_hash,
        password_salt = excluded.password_salt,
        offline_expires_at = excluded.offline_expires_at,
        last_verified_at = excluded.last_verified_at,
        is_revoked = 0
    `).run(OUTLET_ID, cleanUser, role, hash, salt, expiresAt, now);
    return true;
  } catch {
    return false;
  }
}

export function verifyOfflineCredential(
  username: string,
  password: string,
  filePath?: string,
): { ok: boolean; role?: string; reason?: string } {
  try {
    const db = getDatabase(filePath);
    ensureOfflineAuthTable(db);
    const cleanUser = String(username || '').trim().toLowerCase();
    const cleanPass = String(password || '');
    if (!cleanUser || !cleanPass) return { ok: false, reason: 'missing_credentials' };

    const row = db.prepare(`
      SELECT role, password_hash, password_salt, offline_expires_at, is_revoked
      FROM local_auth_users
      WHERE outlet_id = ? AND username = ?
    `).get(OUTLET_ID, cleanUser) as {
      role: string;
      password_hash: string;
      password_salt: string;
      offline_expires_at: number;
      is_revoked: number;
    } | undefined;

    if (!row) return { ok: false, reason: 'not_provisioned' };
    if (row.is_revoked) return { ok: false, reason: 'revoked' };
    if (Number(row.offline_expires_at || 0) < Date.now()) {
      return { ok: false, reason: 'offline_grace_expired' };
    }

    const derived = crypto.scryptSync(cleanPass, row.password_salt, 64);
    const stored = Buffer.from(row.password_hash, 'hex');
    if (derived.length !== stored.length || !crypto.timingSafeEqual(derived, stored)) {
      return { ok: false, reason: 'invalid_password' };
    }

    return { ok: true, role: row.role || 'admin' };
  } catch {
    return { ok: false, reason: 'sqlite_unavailable' };
  }
}
