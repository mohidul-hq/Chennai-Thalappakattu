const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const dbPath = path.join(process.env.APPDATA, 'flowpos-desktop', 'flowpos.sqlite3');
console.log('Opening DB at:', dbPath);

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error opening DB:', err);
    return;
  }
  console.log('DB opened successfully');

  db.all('SELECT * FROM outlets', [], (err, rows) => {
    console.log('OUTLETS:', JSON.stringify(rows, null, 2));
  });

  db.all('SELECT id, tableNumber, orderType, status, isSettled, paymentMode, businessDateKey, createdAt, totalAmount FROM orders ORDER BY createdAt DESC LIMIT 20', [], (err, rows) => {
    console.log('ORDERS:', JSON.stringify(rows, null, 2));
  });

  db.all('SELECT * FROM order_items LIMIT 10', [], (err, rows) => {
    console.log('ORDER_ITEMS:', JSON.stringify(rows, null, 2));
  });

  db.all('SELECT * FROM sync_outbox ORDER BY id DESC LIMIT 10', [], (err, rows) => {
    console.log('SYNC_OUTBOX:', JSON.stringify(rows, null, 2));
  });

  db.close((err) => {
    if (err) console.error('Error closing:', err);
    else console.log('DB closed');
  });
});