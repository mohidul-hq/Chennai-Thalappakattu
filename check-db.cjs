const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const os = require('os');

const dbPath = path.join(os.homedir(), 'AppData', 'Roaming', 'flowpos-desktop', 'flowpos.sqlite3');
console.log('Opening DB at:', dbPath);
console.log('='.repeat(80));

const db = new DatabaseSync(dbPath, { readOnly: true });

// List tables
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all();
console.log('\nTABLES:', tables.map(t => t.name).join(', '));

// Outlets
console.log('\n--- OUTLETS ---');
const outlets = db.prepare('SELECT * FROM outlets').all();
console.log(JSON.stringify(outlets, null, 2));

// Orders summary
console.log('\n--- ORDERS (last 25) ---');
try {
  const orders = db.prepare(`
    SELECT id, tableNumber, orderType, status, isSettled, paymentMode, businessDate, businessDateKey, totalAmount, invoiceNo, createdAt, updatedAt
    FROM orders ORDER BY createdAt DESC LIMIT 25
  `).all();
  console.table(orders);
  console.log('Total order count:', db.prepare('SELECT COUNT(*) as c FROM orders').get().c);
} catch (e) {
  console.error('orders query failed:', e.message);
}

// Order statuses breakdown
console.log('\n--- ORDER STATUS BREAKDOWN ---');
try {
  const breakdown = db.prepare('SELECT status, isSettled, COUNT(*) as count FROM orders GROUP BY status, isSettled').all();
  console.table(breakdown);
} catch (e) { console.error(e.message); }

// Order items sample
console.log('\n--- ORDER_ITEMS (last 10) ---');
try {
  const items = db.prepare('SELECT * FROM order_items ORDER BY rowid DESC LIMIT 10').all();
  console.table(items);
} catch (e) { console.error(e.message); }

// Sync outbox
console.log('\n--- SYNC_OUTBOX (last 15) ---');
try {
  const outbox = db.prepare('SELECT * FROM sync_outbox ORDER BY rowid DESC LIMIT 15').all();
  console.table(outbox.map(r => ({ id: r.id, orderId: r.orderId, type: r.type, status: r.status, attempts: r.attempts, createdAt: r.createdAt, syncedAt: r.syncedAt, error: (r.error||'').slice(0,80) })));
  const pending = db.prepare("SELECT COUNT(*) as c FROM sync_outbox WHERE status='pending'").get();
  console.log('Pending outbox events:', pending.c);
} catch (e) {
  console.error('sync_outbox query failed:', e.message);
  // try server outbox
  try {
    const outbox2 = db.prepare('SELECT * FROM sync_outbox_server ORDER BY rowid DESC LIMIT 15').all();
    console.table(outbox2);
  } catch (e2) { console.error(e2.message); }
}

// Invoices
console.log('\n--- INVOICES (last 10) ---');
try {
  const inv = db.prepare('SELECT * FROM invoices ORDER BY rowid DESC LIMIT 10').all();
  console.table(inv);
} catch (e) { console.error(e.message); }

db.close();
console.log('\nDone.');