const dns = require('dns');
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch {
  // ignore
}

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

// Read environment variables from .env if present
function loadEnv() {
  const envPath = path.join(__dirname, '..', '.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match) {
        const key = match[1];
        let val = (match[2] || '').trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
}

loadEnv();

const uri = process.env.MONGODB_URI;
const primaryDbName = process.env.MONGODB_DB_NAME || 'Chennai-Thalappakattu_db';
const outletId = process.env.RESTAURANT_ID || 'Chennai-Thalappakattu';

async function resetInvoiceCounter() {
  if (!uri) {
    console.error('❌ MONGODB_URI not found in environment or .env');
    process.exit(1);
  }

  console.log(`\n======================================================`);
  console.log(`🧾 FlowPOS Invoice Counter Reset Tool`);
  console.log(`======================================================`);
  console.log(`Target Database: ${primaryDbName}`);
  console.log(`Outlet ID:       ${outletId}`);
  console.log(`Connecting to MongoDB Atlas...\n`);

  const client = new MongoClient(uri, {
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000,
  });

  try {
    await client.connect();
    console.log('✅ Connected to MongoDB Atlas successfully.');

    const db = client.db(primaryDbName);
    const countersCollection = db.collection('counters');

    // Find current counter
    const currentDoc = await countersCollection.findOne({ outletId, name: 'invoice_sequence' });
    console.log(`📊 Current Counter in MongoDB:`, currentDoc ? `${currentDoc.seq} (Next invoice was INV-${String((currentDoc.seq || 0) + 1).padStart(3, '0')})` : 'None found (will be initialized to 0)');

    // Reset sequence to 0
    await countersCollection.updateOne(
      { outletId, name: 'invoice_sequence' },
      { $set: { seq: 0, updatedAt: new Date() } },
      { upsert: true }
    );

    const verifiedDoc = await countersCollection.findOne({ outletId, name: 'invoice_sequence' });
    console.log(`\n🎉 SUCCESS: Invoice sequence reset to ${verifiedDoc.seq}!`);
    console.log(`👉 The very next bill generated will be: INV-001\n`);

  } catch (err) {
    console.error('❌ Error resetting invoice counter:', err);
    process.exit(1);
  } finally {
    await client.close();
  }
}

resetInvoiceCounter();
