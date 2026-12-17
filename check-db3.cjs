const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const os = require('os');

const dbPath = path.join(os.homedir(), 'AppData', 'Roaming', 'flowpos-desktop', 'flowpos.sqlite3');
const db = new DatabaseSync(dbPath, { readOnly: true });

console.log('--- SYNC_OUTBOX (all events) ---');
const outbox = db.prepare('SELECT * FROM sync_outbox ORDER BY sequence_no DESC LIMIT 20').all();
for (const r of outbox) {
  console.log({
    event_id: r.event_id,
    seq: r.sequence_no,
    entity: r.entity_type + ':' + r.entity_id,
    op: r.operation,
    state: r.state,
    retries: r.retry_count,
    last_error: (r.last_error || '').slice(0, 120),
    created_at: new Date(r.created_at).toISOString(),
    ack_at: r.acknowledged_at ? new Date(r.acknowledged_at).toISOString() : null,
  });
}

const states = db.prepare('SELECT state, COUNT(*) as c FROM sync_outbox GROUP BY state').all();
console.log('\nOutbox state counts:', JSON.stringify(states));

console.log('\n--- SYNC_ACKNOWLEDGMENTS (last 10) ---');
try {
  const acks = db.prepare('SELECT * FROM sync_acknowledgments ORDER BY rowid DESC LIMIT 10').all();
  console.log(JSON.stringify(acks, null, 2));
} catch (e) { console.error(e.message); }

console.log('\n--- PRINT_JOBS (last 5) ---');
try {
  const pj = db.prepare('SELECT * FROM print_jobs ORDER BY rowid DESC LIMIT 5').all();
  console.log(JSON.stringify(pj, null, 2));
} catch (e) { console.error(e.message); }

console.log('\n--- SETTINGS ---');
try {
  const st = db.prepare("SELECT * FROM settings WHERE key LIKE '%sync%' OR key LIKE '%server%' OR key LIKE '%outlet%'").all();
  console.log(JSON.stringify(st, null, 2));
} catch (e) {
  console.error(e.message);
  try {
    const st2 = db.prepare('SELECT * FROM settings LIMIT 10').all();
    console.log(JSON.stringify(st2, null, 2));
  } catch (e2) { console.error(e2.message); }
}

db.close();