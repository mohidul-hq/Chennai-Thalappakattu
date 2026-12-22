const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const os = require('os');

const dbPath = path.join(os.homedir(), 'AppData', 'Roaming', 'flowpos-desktop', 'flowpos.sqlite3');
const db = new DatabaseSync(dbPath, { readOnly: true });

// Schema of orders and sync_outbox
console.log('--- ORDERS SCHEMA ---');
const cols = db.prepare("PRAGMA table_info(orders)").all();
console.log(cols.map(c => `${c.name} (${c.type})`).join('\n'));

console.log('\n--- SYNC_OUTBOX SCHEMA ---');
const cols2 = db.prepare("PRAGMA table_info(sync_outbox)").all();
console.log(cols2.map(c => `${c.name} (${c.type})`).join('\n'));

// Orders with correct column names
console.log('\n--- ORDERS (last 25) ---');
try {
  const orders = db.prepare(`
    SELECT * FROM orders ORDER BY created_at DESC LIMIT 25
  `).all();
  console.log(JSON.stringify(orders, null, 2));
  console.log('Total order count:', db.prepare('SELECT COUNT(*) as c FROM orders').get().c);
} catch (e) {
  console.error('orders query failed:', e.message);
}

db.close();