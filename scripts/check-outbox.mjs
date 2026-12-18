// One-off diagnostic: inspect sync_outbox + orders state in the desktop SQLite DB.
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('C:/Users/mohid/AppData/Roaming/flowpos-desktop/flowpos.sqlite3', { readOnly: true });

const rows = db
  .prepare(
    `SELECT event_id, operation, state, retry_count, substr(last_error, 1, 100) AS err,
            datetime(created_at / 1000, 'unixepoch', '+05:30') AS created
       FROM sync_outbox ORDER BY created_at DESC LIMIT 12`
  )
  .all();
for (const r of rows) console.log(JSON.stringify(r));

const counts = db.prepare('SELECT state, COUNT(*) AS n FROM sync_outbox GROUP BY state').all();
console.log('COUNTS:', JSON.stringify(counts));

const total = db.prepare('SELECT COUNT(*) AS n FROM orders').get();
console.log('ORDERS TOTAL:', JSON.stringify(total));

const settled = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE is_settled = 1').get();
console.log('SETTLED:', JSON.stringify(settled));

const today = db
  .prepare(
    `SELECT order_id, status, is_settled, business_date, total_paise,
            datetime(created_at / 1000, 'unixepoch', '+05:30') AS created
       FROM orders ORDER BY created_at DESC LIMIT 8`
  )
  .all();
for (const r of today) console.log('ORDER:', JSON.stringify(r));

// Payload shape of one quarantined upsert and one retry settle — to confirm
// whether items sit at top level or inside updatedData.
const up = db
  .prepare(`SELECT payload_json FROM sync_outbox WHERE operation = 'upsert' ORDER BY created_at DESC LIMIT 1`)
  .get();
if (up) {
  const p = JSON.parse(up.payload_json);
  console.log('UPSERT keys:', Object.keys(p).join(','));
  console.log('UPSERT items top-level:', Array.isArray(p.items) ? p.items.length : 'MISSING');
}
const st = db
  .prepare(`SELECT payload_json FROM sync_outbox WHERE operation IN ('settle','update','cancel','status_update') ORDER BY created_at DESC LIMIT 1`)
  .get();
if (st) {
  const p = JSON.parse(st.payload_json);
  console.log('MUTATION keys:', Object.keys(p).join(','));
  console.log('MUTATION items top-level:', Array.isArray(p.items) ? p.items.length : 'MISSING');
  console.log('MUTATION updatedData items:', p.updatedData && Array.isArray(p.updatedData.items) ? p.updatedData.items.length : 'MISSING');
}

db.close();
