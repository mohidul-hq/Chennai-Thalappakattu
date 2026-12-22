// Requeue quarantined SQLite outbox events for retry after fix deployment.
// Run this after the updated bundle is deployed and the desktop app has restarted.
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('C:/Users/mohid/AppData/Roaming/flowpos-desktop/flowpos.sqlite3', { readOnly: true });

// Get all quarantined events with their details
const quarantined = db.prepare(`
  SELECT event_id, operation
  FROM sync_outbox
  WHERE state = 'Quarantined'
  ORDER BY created_at ASC
`).all();

console.log('Quarantined events to requeue:', quarantined.length);
for (const q of quarantined) {
  console.log(`  - ${q.event_id} (${q.operation})`);
}

db.close();

// Export function to be called from Electron main process or via IPC
export async function requeueAllQuarantined() {
  const db2 = new DatabaseSync('C:/Users/mohid/AppData/Roaming/flowpos-desktop/flowpos.sqlite3');

  const quarantined2 = db2.prepare(`
    SELECT event_id
    FROM sync_outbox
    WHERE state = 'Quarantined'
  `).all();

  let requeued = 0;
  for (const q of quarantined2) {
    try {
      // Reset state to 'Pending' so it can be processed
      db2.prepare(`
        UPDATE sync_outbox
        SET state = 'Pending', retry_count = 0, last_error = NULL, next_attempt_at = NULL
        WHERE event_id = ?
      `).run(q.event_id);
      requeued++;
      console.log(`Requeued: ${q.event_id}`);
    } catch (e) {
      console.error(`Failed to requeue ${q.event_id}:`, e.message);
    }
  }

  db2.close();
  console.log(`Total requeued: ${requeued}/${quarantined2.length}`);
  return requeued;
}