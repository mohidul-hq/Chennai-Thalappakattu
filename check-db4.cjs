const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const os = require('os');

const dbPath = path.join(os.homedir(), 'AppData', 'Roaming', 'flowpos-desktop', 'flowpos.sqlite3');
const db = new DatabaseSync(dbPath, { readOnly: true });

// Dump payload of one upsert and one settle event
const events = db.prepare(`
  SELECT event_id, entity_type, entity_id, operation, state, retry_count, last_error, payload_json
  FROM sync_outbox ORDER BY sequence_no
`).all();

for (const ev of events) {
  console.log('='.repeat(70));
  console.log(`EVENT ${ev.event_id} [${ev.operation}] entity=${ev.entity_type}:${ev.entity_id} state=${ev.state} retries=${ev.retry_count}`);
  console.log('last_error:', ev.last_error);
  try {
    const payload = JSON.parse(ev.payload_json);
    console.log('PAYLOAD:', JSON.stringify(payload, null, 2).slice(0, 3000));
  } catch (e) {
    console.log('PAYLOAD (raw, first 1500 chars):', String(ev.payload_json).slice(0, 1500));
  }
}

db.close();