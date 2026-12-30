import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDatabase,
  getNextInvoiceFromSqlite,
  getNextTakeawayTokenFromSqlite,
  getSqliteActiveOrders,
  getSqliteAdminOrders,
  getSqliteBusinessDateKey,
  getSqliteCatalog,
  getSqliteDailySales,
  getSqliteHistoricalZReports,
  isServerSqliteAvailable,
  OUTLET_ID,
  peekNextInvoiceFromSqlite,
  peekNextTakeawayTokenFromSqlite,
  saveSqliteCatalog,
  saveSqliteDailySalesReport,
  upsertRemoteOrdersIntoSqlite,
} from './serverSqlite';

let tempDir = '';
let dbPath = '';

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowpos-sqlite-test-'));
  dbPath = path.join(tempDir, 'nested', 'flowpos.sqlite3');
});

afterEach(() => {
  closeDatabase();
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

describe('serverSqlite fresh install, indexing, invoicing, pull-sync, and sales', () => {
  it('auto-creates SQLite DB, tables, and required performance indexes on fresh install', () => {
    expect(fs.existsSync(dbPath)).toBe(false);
    expect(isServerSqliteAvailable(dbPath)).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(true);

    const db = new DatabaseSync(dbPath);
    const indexes = (db.prepare(`SELECT name FROM sqlite_master WHERE type = 'index'`).all() as Array<{ name: string }>)
      .map((r) => r.name);
    db.close();

    expect(indexes).toContain('idx_orders_outlet_business_settled');
    expect(indexes).toContain('idx_orders_outlet_table_status');
    expect(indexes).toContain('idx_orders_outlet_invoice_no');
    expect(indexes).toContain('idx_orders_outlet_created_desc');
    expect(indexes).toContain('idx_daily_sales_reports_outlet_date');
    expect(indexes).toContain('idx_table_seats_outlet_order');
    expect(indexes).toContain('idx_menu_items_outlet_category_status');
  });

  it('peeks invoices and tokens without incrementing, allocates sequentially with zero skipping', () => {
    expect(isServerSqliteAvailable(dbPath)).toBe(true);
    const dateKey = getSqliteBusinessDateKey();

    // Multiple peeks must NEVER skip numbers
    expect(peekNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0001`);
    expect(peekNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0001`);
    expect(peekNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0001`);

    expect(getNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0001`);
    expect(peekNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0002`);
    expect(getNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0002`);
    expect(getNextInvoiceFromSqlite(dbPath)).toBe(`POS-${dateKey}-0003`);

    // Takeaway tokens also never skip on peek
    expect(peekNextTakeawayTokenFromSqlite(dbPath)).toBe('001');
    expect(peekNextTakeawayTokenFromSqlite(dbPath)).toBe('001');
    expect(getNextTakeawayTokenFromSqlite(dbPath)).toBe('001');
    expect(getNextTakeawayTokenFromSqlite(dbPath)).toBe('002');
  });

  it('pull-syncs online orders into SQLite without echoing into sync_outbox and preserves seatNumber', () => {
    const today = getSqliteBusinessDateKey();
    const applied = upsertRemoteOrdersIntoSqlite(dbPath, [
      {
        id: 'ORD-ONL-101',
        idempotencyKey: 'key-onl-101',
        tableNumber: 'T1',
        seatNumber: 'TT2',
        customerName: 'TT2',
        orderType: 'Dine-In',
        status: 'New',
        source: 'qr-online',
        businessDateKey: today,
        subtotal: 500,
        discountAmount: 0,
        taxAmount: 25,
        totalAmount: 525,
        paymentMode: 'Pending',
        isSettled: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        items: [{ id: 1, name: 'Chicken Biryani', price: 250, quantity: 2 }],
      },
    ]);
    expect(applied).toBe(1);

    const active = getSqliteActiveOrders(dbPath, 100, false);
    expect(active).toHaveLength(1);
    expect(active[0].seatNumber).toBe('TT2');
    expect(active[0].customerName).toBe('TT2');
    expect(active[0].items[0].name).toBe('Chicken Biryani');

    // Verify sync_outbox stayed empty (no echo loop!)
    const db = new DatabaseSync(dbPath);
    const outboxCount = db.prepare(`SELECT COUNT(*) AS c FROM sync_outbox WHERE outlet_id = ?`).get(OUTLET_ID) as { c: number };
    db.close();
    expect(outboxCount.c).toBe(0);
  });

  it('computes accurate Net Sales excluding unsettled and cancelled orders, and reconciles split payments', () => {
    const today = getSqliteBusinessDateKey();
    const now = Date.now();
    upsertRemoteOrdersIntoSqlite(dbPath, [
      {
        id: 'ORD-CASH',
        tableNumber: 'T1',
        orderType: 'Dine-In',
        status: 'Completed',
        isSettled: true,
        paymentMode: 'Cash',
        businessDateKey: today,
        subtotal: 300,
        taxAmount: 15,
        totalAmount: 315,
        createdAt: now - 3000,
        updatedAt: now - 3000,
        items: [{ id: 1, name: 'Mutton Biryani', price: 300, quantity: 1 }],
      },
      {
        id: 'ORD-SPLIT',
        tableNumber: 'T2',
        orderType: 'Takeaway',
        status: 'Completed',
        isSettled: true,
        paymentMode: 'Split',
        splitPayment: { cashAmount: 200, upiAmount: 300, cardAmount: 0 },
        businessDateKey: today,
        subtotal: 500,
        discountAmount: 50,
        taxAmount: 50,
        totalAmount: 500,
        createdAt: now - 2000,
        updatedAt: now - 2000,
        items: [{ id: 2, name: 'Chicken 65', price: 250, quantity: 2 }],
      },
      {
        id: 'ORD-UNSETTLED',
        tableNumber: 'T3',
        orderType: 'Dine-In',
        status: 'Preparing',
        isSettled: false,
        paymentMode: 'Pending',
        businessDateKey: today,
        subtotal: 999,
        totalAmount: 999,
        createdAt: now - 1000,
        updatedAt: now - 1000,
        items: [{ id: 3, name: 'Running Item', price: 999, quantity: 1 }],
      },
      {
        id: 'ORD-CANCEL',
        tableNumber: 'T4',
        orderType: 'Dine-In',
        status: 'Cancelled',
        isSettled: true,
        cancelledAt: now,
        paymentMode: 'Pending',
        businessDateKey: today,
        subtotal: 400,
        totalAmount: 400,
        createdAt: now,
        updatedAt: now,
        items: [{ id: 4, name: 'Cancelled Item', price: 400, quantity: 1 }],
      },
    ]);

    const sales = getSqliteDailySales(dbPath, today);
    expect(sales.completedOrders).toBe(2);
    expect(sales.cancelledOrders).toBe(1);
    expect(sales.cashRevenue).toBe(515); // 315 + 200
    expect(sales.upiRevenue).toBe(300);
    expect(sales.cardRevenue).toBe(0);
    expect(sales.totalRevenue).toBe(815); // NEVER inflated by running 999 or cancelled 400!
    expect(sales.totalDiscount).toBe(50);
    expect(sales.totalTax).toBe(65);
    expect(sales.itemsSold.length).toBeGreaterThanOrEqual(2);

    const adminToday = getSqliteAdminOrders(dbPath, { dateRange: 'today' });
    expect(adminToday).toHaveLength(4);

    saveSqliteDailySalesReport(dbPath, {
      dateKey: '2026-01-01',
      formattedDate: '01 Jan 2026',
      ...sales,
      closedAt: now,
      isAutoClosed: true,
    });
    const zReports = getSqliteHistoricalZReports(dbPath, 10);
    expect(zReports.some((r) => r.dateKey === '2026-01-01')).toBe(true);
    expect(zReports.some((r) => r.dateKey === today && r.totalRevenue === 815)).toBe(true);
  });

  it('persists and reads catalog (categories, menu_items, settings) in SQLite', () => {
    saveSqliteCatalog(dbPath, {
      categories: [{ id: 1, name: 'Biryani', status: 'Active', sortOrder: 1 }],
      items: [{ id: 101, categoryId: 1, name: 'Special Biryani', price: 299, dietary: 'Non-Veg', status: 'Available', kitchen: 'Main' }],
      settings: { restaurantName: 'FlowPOS Test', tablesCount: 12 },
    });

    const catalog = getSqliteCatalog(dbPath);
    expect(catalog).not.toBeNull();
    expect(catalog!.categories[0].name).toBe('Biryani');
    expect(catalog!.items[0].price).toBe(299);
    expect(catalog!.settings.restaurantName).toBe('FlowPOS Test');
  });
});
