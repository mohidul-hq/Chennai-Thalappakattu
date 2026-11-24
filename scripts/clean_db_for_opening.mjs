import fs from 'fs';
import dns from 'dns';
import { MongoClient } from 'mongodb';

if (process.platform === 'win32') {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {}
}

const envContent = fs.readFileSync('.env', 'utf-8');
const env = {};
envContent.split(/\r?\n/).forEach(line => {
  const match = line.match(/^([^=]+)=(.*)$/);
  if (match) {
    let val = match[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    env[match[1].trim()] = val;
  }
});

const uri = env.MONGODB_URI;
const dbName = env.MONGODB_DB_NAME || 'Chennai-Thalappakattu_db';

const client = new MongoClient(uri, {
  connectTimeoutMS: 8000,
  serverSelectionTimeoutMS: 8000,
});

async function purgeOldOrdersAndResetForOpening() {
  try {
    await client.connect();
    console.log(`Connected to MongoDB Atlas [${dbName}]`);
    const db = client.db(dbName);

    // 1. Purge active orders
    const deletedActive = await db.collection('orders_active').deleteMany({});
    console.log(`✅ Deleted ${deletedActive.deletedCount} old orders from 'orders_active'`);

    // 2. Purge orders history
    const deletedHistory = await db.collection('orders_history').deleteMany({});
    console.log(`✅ Deleted ${deletedHistory.deletedCount} old orders from 'orders_history'`);

    // 3. Purge test daily sales reports
    const deletedReports = await db.collection('daily_sales_reports').deleteMany({});
    console.log(`✅ Deleted ${deletedReports.deletedCount} test reports from 'daily_sales_reports'`);

    // 4. Reset invoice counters to 0 so fresh real sales start at INV-001
    const resetCounter = await db.collection('counters').updateMany(
      {},
      { $set: { seq: 0, updatedAt: new Date() } }
    );
    console.log(`✅ Reset invoice counter to 0 (modified ${resetCounter.modifiedCount} counters)`);

    // 5. Verification
    console.log('\n--- FINAL VERIFICATION OF ALL COLLECTIONS ---');
    const collections = await db.listCollections().toArray();
    for (const c of collections) {
      const count = await db.collection(c.name).countDocuments();
      console.log(`- ${c.name}: ${count} documents`);
    }

    console.log('\n🎉 DATABASE FULLY CLEANED & READY FOR GRAND OPENING REAL ORDERS!');
  } catch (err) {
    console.error('Purge error:', err);
    process.exit(1);
  } finally {
    await client.close();
  }
}

purgeOldOrdersAndResetForOpening();
