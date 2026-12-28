/**
 * Server-side SQLite operations for Electron Desktop POS
 *
 * This module provides direct Node.js SQLite access that can be used from
 * Server Actions (which run in the main Electron process context).
 *
 * Unlike electronSqlite.ts which requires the window.electronAPI bridge
 * (client-side only), this module uses node:sqlite directly.
 */

import { DatabaseSync } from 'node:sqlite';
import path from 'path';

let database: DatabaseSync | null = null;
let databasePath = '';

const OUTLET_ID = 'desktop-pos';

function initializeDatabase(dbPath: string): DatabaseSync {
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = FULL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 30000');
  db.exec('PRAGMA wal_autocheckpoint = 1000');
  return db;
}

function getDatabase(filePath?: string): DatabaseSync {
  if (!database) {
    if (!filePath) {
      throw new Error('Database path required on first call');
    }
    database = initializeDatabase(filePath);
    databasePath = filePath;
  }
  return database;
}

export function closeDatabase(): void {
  database = null;
  databasePath = '';
}

export function isServerSqliteAvailable(filePath: string): boolean {
  try {
    const db = getDatabase(filePath);
    const stmt = db.prepare('PRAGMA quick_check');
    const result = stmt.get() as { quick_check?: string } | undefined;
    return result?.quick_check === 'ok';
  } catch {
    return false;
  }
}

export function getSqliteActiveOrders(filePath: string, limit = 500, includeSettled = false): any[] {
  const db = getDatabase(filePath);

  const whereClause = includeSettled
    ? `WHERE outlet_id = $outletId`
    : `WHERE outlet_id = $outletId AND (status NOT IN ('Cancelled','Completed') OR is_settled = 0)`;

  const orders = db.prepare(`
    SELECT
      order_id as id, idempotency_key as idempotencyKey, table_number as tableNumber,
      seat_number as seatNumber, order_type as orderType, status, source,
      business_date as businessDateKey, subtotal_paise as subtotal,
      discount_paise as discountAmount, tax_paise as taxAmount,
      packing_paise as packingCharge, round_off_paise as roundOff,
      total_paise as totalAmount, payment_mode as paymentMode,
      is_settled as isSettled, created_at as createdAt, updated_at as updatedAt,
      settled_at as settledAt, cancelled_at as cancelledAt, invoice_id as invoiceId
    FROM orders
    ${whereClause}
    ORDER BY created_at DESC
    LIMIT ?
  `).all() as any[];

  const items = db.prepare(`
    SELECT outlet_id, order_id, line_id, item_id, name, unit_price_paise, quantity,
            kitchen, is_voided, is_promo_free, metadata_json
    FROM order_items
    WHERE outlet_id = ?
  `).all() as any[];

  const itemsByOrder = new Map<string, any[]>();
  for (const item of items) {
    const list = itemsByOrder.get(item.order_id) || [];
    list.push({
      id: item.item_id,
      lineId: item.line_id,
      name: item.name,
      price: Number(item.unit_price_paise) / 100,
      quantity: item.quantity,
      kitchen: item.kitchen,
      isVoided: Boolean(item.is_voided),
      isPromoFree: Boolean(item.is_promo_free),
      metadata: item.metadata_json ? JSON.parse(item.metadata_json) : null,
    });
    itemsByOrder.set(item.order_id, list);
  }

  return orders.map((o: any) => ({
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

export function getNextInvoiceFromSqlite(filePath: string): string | null {
  try {
    const db = getDatabase(filePath);
    const now = Date.now();
    const businessDate = new Date().toISOString().slice(0, 10);

    // Use IST business date calculation (2 AM cutoff)
    const currentDate = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(currentDate.getTime() + istOffset);
    const businessDayStart = new Date(istNow);
    businessDayStart.setHours(2, 0, 0, 0);
    if (istNow < businessDayStart) {
      businessDayStart.setDate(businessDayStart.getDate() - 1);
    }
    const businessDateKey = businessDayStart.toISOString().slice(0, 10);

    const counterRow = db.prepare(
      `SELECT last_value FROM invoice_counters
       WHERE outlet_id = ? AND series = 'POS' AND business_date = ?`
    ).get(OUTLET_ID, businessDateKey) as { last_value: number } | undefined;

    const nextVal = (counterRow?.last_value || 0) + 1;
    const invoiceNo = `POS-${businessDateKey}-${String(nextVal).padStart(4, '0')}`;

    const stmt = db.prepare(
      `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
       VALUES (?, 'POS', ?, ?, ?)
       ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET last_value = excluded.last_value, updated_at = excluded.updated_at`
    );
    stmt.run(OUTLET_ID, businessDateKey, nextVal, now);
    // stmt.run returns StatementResultingChanges; we ignore it as the INSERT is atomic via ON CONFLICT
    return invoiceNo;
  } catch (error) {
    console.error('getNextInvoiceFromSqlite error:', error);
    return null;
  }
}

export function getNextTakeawayTokenFromSqlite(filePath: string): string | null {
  try {
    const db = getDatabase(filePath);
    const now = Date.now();

    // Use IST business date calculation (2 AM cutoff)
    const currentDate = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC+5:30
    const istNow = new Date(currentDate.getTime() + istOffset);
    const businessDayStart = new Date(istNow);
    businessDayStart.setHours(2, 0, 0, 0);
    if (istNow < businessDayStart) {
      businessDayStart.setDate(businessDayStart.getDate() - 1);
    }
    const businessDateKey = businessDayStart.toISOString().slice(0, 10);

    const counterRow = db.prepare(
      `SELECT last_value FROM invoice_counters
       WHERE outlet_id = ? AND series = 'TOKEN' AND business_date = ?`
    ).get(OUTLET_ID, businessDateKey) as { last_value: number } | undefined;

    const nextVal = (counterRow?.last_value || 0) + 1;
    const tokenNumber = String(nextVal).padStart(3, '0');

    const stmt = db.prepare(
      `INSERT INTO invoice_counters(outlet_id, series, business_date, last_value, updated_at)
       VALUES (?, 'TOKEN', ?, ?, ?)
       ON CONFLICT(outlet_id, series, business_date) DO UPDATE SET last_value = excluded.last_value, updated_at = excluded.updated_at`
    );
    stmt.run(OUTLET_ID, businessDateKey, nextVal, now);
    // stmt.run returns StatementResultingChanges; we ignore it as the INSERT is atomic via ON CONFLICT
    return tokenNumber;
  } catch (error) {
    console.error('getNextTakeawayTokenFromSqlite error:', error);
    return null;
  }
}

export function getSqliteArchivedOrders(filePath: string, limit = 100): any[] {
  try {
    const db = getDatabase(filePath);

    const rows = db.prepare(`
      SELECT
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
      LIMIT ?
    `).all(OUTLET_ID, limit);

    return rows.map((row: any) => ({
      ...row,
      subtotal: row.subtotalPaise / 100,
      discountAmount: row.discountPaise / 100,
      taxAmount: row.taxPaise / 100,
      packingCharge: row.packingPaise / 100,
      roundOff: row.roundOffPaise / 100,
      totalAmount: row.totalPaise / 100,
    }));
  } catch (error) {
    console.error('getSqliteArchivedOrders error:', error);
    return [];
  }
}

// Helper to check if we're in an Electron desktop environment that can use server SQLite
export function canUseServerSqlite(filePath: string): boolean {
  return isServerSqliteAvailable(filePath);
}