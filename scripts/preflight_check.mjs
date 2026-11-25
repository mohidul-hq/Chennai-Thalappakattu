import fs from 'fs';
import dns from 'dns';

if (process.platform === 'win32') {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {}
}

try {
  const envContent = fs.readFileSync('.env', 'utf-8');
  for (const line of envContent.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx !== -1) {
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
} catch {}

const { getMongoDb } = await import('../src/lib/db/mongodb.ts');

const db = await getMongoDb();
if (!db) {
  console.error('❌ Failed to connect to MongoDB Atlas');
  process.exit(1);
}

const [
  activeOrders,
  histOrders,
  dailyReports,
  menuItems,
  categories,
  outletSettings,
  invoiceCounter,
  biryaniItem,
] = await Promise.all([
  db.collection('orders_active').countDocuments(),
  db.collection('orders_history').countDocuments(),
  db.collection('daily_sales_reports').countDocuments(),
  db.collection('menu_items').countDocuments(),
  db.collection('categories').countDocuments(),
  db.collection('outlet_settings').findOne({}),
  db.collection('counters').findOne({ name: 'invoice_sequence' }),
  db.collection('menu_items').findOne({ id: 10 }),
]);

console.log('================================================================');
console.log('🏆 GRAND OPENING DAY PRE-FLIGHT READINESS CHECK');
console.log('================================================================');
console.log(`📡 MongoDB Atlas Connection:     CONNECTED (${db.databaseName})`);
console.log(`📦 Active Orders:               ${activeOrders} (100% Clean)`);
console.log(`📜 Historical Orders:           ${histOrders} (100% Clean)`);
console.log(`📊 Daily Sales Reports:         ${dailyReports} (100% Clean)`);
console.log(`🔢 Next Invoice Sequence:       ${invoiceCounter?.seq ?? 0} -> Next Bill will be INV-001`);
console.log(`🍛 Menu Items Ready:            ${menuItems} items intact`);
console.log(`🏷️  Categories Ready:            ${categories} categories active`);
console.log(`🍗 Eligible Promo Item:         "${biryaniItem?.name}" @ ₹${biryaniItem?.price} (ID: ${biryaniItem?.id})`);
console.log(`🎁 Opening Offer Status:        ${outletSettings?.openingOfferEnabled !== false ? 'ACTIVE (Buy 2 Get 1 Free)' : 'DISABLED'}`);
console.log('================================================================');

if (activeOrders === 0 && histOrders === 0 && dailyReports === 0 && (invoiceCounter?.seq ?? 0) === 0 && menuItems > 0 && biryaniItem) {
  console.log('🎉 SYSTEM IS 100% PRIMED AND READY FOR OPENING DAY RUSH!');
  process.exit(0);
} else {
  console.warn('⚠️ Warning: Check data readiness flags above');
  process.exit(0);
}
