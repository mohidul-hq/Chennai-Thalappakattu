const dns = require('dns');
// Set public DNS to prevent Windows SRV lookup failures
if (process.platform === 'win32') {
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {}
}

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const sourcePath = 'C:\\Users\\mohid\\Downloads\\FlowPOS Videos\\Menu List\\Chennai Takkpka\\Chennai_Thalapakattu_FlowPOS_Final.json';

if (!fs.existsSync(sourcePath)) {
  console.error('Source file not found at:', sourcePath);
  process.exit(1);
}

const sourceData = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));

let currentData = {};
try {
  currentData = JSON.parse(fs.readFileSync('data.Chennai-Thalappakattu.json', 'utf8'));
} catch (e) {}

// Ensure each item has code, sortOrder, and normalized fields
const preparedItems = sourceData.items.map((item, idx) => ({
  ...item,
  code: item.code ? String(item.code).trim() : String(item.id),
  sortOrder: idx + 1,
  dietary: item.dietary || 'Non-Veg',
  status: item.status || 'Available',
  image: item.image || '',
  description: item.description || '',
  isSpecial: Boolean(item.isSpecial),
}));

const preparedCategories = sourceData.categories.map((cat, idx) => ({
  ...cat,
  status: cat.status || 'Active',
  sortOrder: idx + 1,
}));

const mergedSettings = {
  ...currentData.settings,
  ...sourceData.settings,
  tagline: currentData.settings?.tagline || 'Delighting Our Guest With The True Taste Of Biryani',
  mapUrl: sourceData.settings?.mapUrl || currentData.settings?.mapUrl || '',
  pos: {
    ...(currentData.settings?.pos || {}),
    ...(sourceData.settings?.pos || {}),
    waiters: currentData.settings?.pos?.waiters || ['Counter Staff', 'Rahul'],
  },
  printer: {
    ...(currentData.settings?.printer || {}),
    ...(sourceData.settings?.printer || {}),
  },
};

const fullDbPayload = {
  categories: preparedCategories,
  items: preparedItems,
  settings: mergedSettings,
};

// 1. Write local JSON files in workspace
fs.writeFileSync('data.Chennai-Thalappakattu.json', JSON.stringify(fullDbPayload, null, 2), 'utf8');
fs.writeFileSync('data.chennai-thala.json', JSON.stringify(fullDbPayload, null, 2), 'utf8');
fs.writeFileSync('data.json', JSON.stringify(fullDbPayload, null, 2), 'utf8');
console.log('Successfully written data.Chennai-Thalappakattu.json, data.chennai-thala.json, data.json');

// 2. Connect to MongoDB Atlas and update collections
const envContent = fs.readFileSync('.env', 'utf8');
let uri = '';
let dbName = 'Chennai-Thalappakattu_db';
for (const line of envContent.split('\n')) {
  if (line.startsWith('MONGODB_URI=')) uri = line.replace('MONGODB_URI=', '').trim();
  if (line.startsWith('MONGODB_DB_NAME=')) dbName = line.replace('MONGODB_DB_NAME=', '').trim();
}

async function updateMongo() {
  if (!uri) {
    console.error('No MONGODB_URI found in .env');
    process.exit(1);
  }

  const client = new MongoClient(uri);
  try {
    await client.connect();
    console.log('Connected to MongoDB Atlas successfully!');
    const db = client.db(dbName);

    const outlets = ['Chennai-Thalappakattu', 'chennai-thala'];

    for (const outletId of outlets) {
      console.log(`\nSyncing MongoDB collections for outletId: "${outletId}"...`);

      // A. Categories
      const catOps = preparedCategories.map(c => ({
        updateOne: {
          filter: { outletId, id: c.id },
          update: {
            $set: {
              outletId,
              id: c.id,
              name: c.name,
              status: c.status,
              sortOrder: c.sortOrder,
            },
          },
          upsert: true,
        },
      }));
      await db.collection('categories').bulkWrite(catOps, { ordered: false });
      const validCatIds = preparedCategories.map(c => c.id);
      await db.collection('categories').deleteMany({
        outletId,
        id: { $nin: validCatIds },
      });
      console.log(`  Categories synced: ${preparedCategories.length}`);

      // B. Menu Items
      const itemOps = preparedItems.map(i => ({
        updateOne: {
          filter: { outletId, id: i.id },
          update: {
            $set: {
              outletId,
              id: i.id,
              name: i.name,
              categoryId: i.categoryId,
              price: i.price,
              dietary: i.dietary,
              status: i.status,
              image: i.image,
              description: i.description,
              isSpecial: i.isSpecial,
              sortOrder: i.sortOrder,
              code: i.code,
            },
          },
          upsert: true,
        },
      }));
      await db.collection('menu_items').bulkWrite(itemOps, { ordered: false });
      const validItemIds = preparedItems.map(i => i.id);
      await db.collection('menu_items').deleteMany({
        outletId,
        id: { $nin: validItemIds },
      });
      console.log(`  Menu items synced: ${preparedItems.length}`);

      // C. Settings
      await db.collection('outlet_settings').updateOne(
        { outletId },
        {
          $set: {
            outletId,
            settings: mergedSettings,
            updatedAt: Date.now(),
          },
        },
        { upsert: true }
      );
      console.log(`  Settings synced successfully.`);
    }

    console.log('\n========================================');
    console.log('=== VERIFICATION IN MONGODB ATLAS ===');
    console.log('========================================');
    const verifyCats = await db.collection('categories').countDocuments({ outletId: 'Chennai-Thalappakattu' });
    const verifyItems = await db.collection('menu_items').countDocuments({ outletId: 'Chennai-Thalappakattu' });
    const verifySettings = await db.collection('outlet_settings').findOne({ outletId: 'Chennai-Thalappakattu' });
    const sampleItem195 = await db.collection('menu_items').findOne({ outletId: 'Chennai-Thalappakattu', id: 195 });
    const sampleItem1 = await db.collection('menu_items').findOne({ outletId: 'Chennai-Thalappakattu', id: 1 });

    console.log('Verified Categories in Mongo:', verifyCats);
    console.log('Verified Menu Items in Mongo:', verifyItems);
    console.log('Verified Restaurant Name:', verifySettings?.settings?.restaurantName);
    console.log('Verified Address:', verifySettings?.settings?.address);
    console.log('Verified Phone:', verifySettings?.settings?.phone);
    console.log('Verified GSTIN:', verifySettings?.settings?.gstin);
    console.log('Verified FSSAI:', verifySettings?.settings?.fssai);
    console.log('Verified Item #1 (Chicken 65):', sampleItem1?.name, 'Price:', sampleItem1?.price, 'Code:', sampleItem1?.code);
    console.log('Verified Item #195 (Gulab Jamun):', sampleItem195?.name, 'Price:', sampleItem195?.price, 'Status:', sampleItem195?.status);
    console.log('\nProduction Database update completed successfully!');
  } catch (err) {
    console.error('Mongo sync error:', err);
    process.exit(1);
  } finally {
    await client.close();
  }
}

updateMongo();
