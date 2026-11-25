const dns = require('dns');
// Configure reliable DNS servers for Windows SRV record resolution
try {
  dns.setServers(['8.8.8.8', '1.1.1.1']);
} catch {
  // ignore
}

const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const uri = process.env.MONGODB_URI || 'mongodb+srv://chennaithalappakattu_db_user:KEiA2r4nXKNSdZYE@chennaithalappakattudb.4wv8bip.mongodb.net/?retryWrites=true&w=majority';
const primaryDbName = process.env.MONGODB_DB_NAME || 'Chennai-Thalappakattu_db';
const outletId = process.env.RESTAURANT_ID || 'Chennai-Thalappakattu';

async function pushMenuToMongo() {
  console.log(`[MongoSync] Starting menu sync to MongoDB Atlas...`);
  console.log(`[MongoSync] Target DB: ${primaryDbName}, Outlet: ${outletId}`);

  const client = new MongoClient(uri, {
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 10000,
  });

  try {
    await client.connect();
    console.log('[MongoSync] Connected to MongoDB Atlas cluster successfully.');

    const dataJsonPath = path.join(__dirname, '..', 'data.json');
    const rawData = fs.readFileSync(dataJsonPath, 'utf-8');
    const data = JSON.parse(rawData);

    // Sync to primary DB (Chennai-Thalappakattu_db) and fallback DB (shifa_hotel_db)
    const targetDbNames = [primaryDbName];
    if (primaryDbName !== 'shifa_hotel_db') {
      targetDbNames.push('shifa_hotel_db');
    }

    for (const currentDbName of targetDbNames) {
      console.log(`\n--- Syncing to database: ${currentDbName} ---`);
      const db = client.db(currentDbName);

      // 1. Outlet
      await db.collection('outlets').updateOne(
        { outletId },
        {
          $set: {
            outletId,
            name: data.settings?.restaurantName || 'Chennai Thalappakattu',
            isActive: true,
            updatedAt: Date.now(),
          },
          $setOnInsert: {
            createdAt: Date.now(),
          },
        },
        { upsert: true }
      );
      console.log(`✓ Outlet document synced for: ${outletId}`);

      // 2. Settings
      if (data.settings) {
        await db.collection('outlet_settings').updateOne(
          { outletId },
          {
            $set: {
              outletId,
              settings: data.settings,
              updatedAt: Date.now(),
            },
          },
          { upsert: true }
        );
        console.log(`✓ Outlet settings synced (Restaurant: "${data.settings.restaurantName}", Tables: ${data.settings.pos?.tableCount || 10})`);
      }

      // 3. Categories
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        const validCatIds = new Set(data.categories.map((c) => c.id).filter((id) => id != null));
        const catOps = data.categories.map((c, index) => ({
          updateOne: {
            filter: { outletId, id: c.id },
            update: {
              $set: {
                outletId,
                id: c.id,
                name: c.name,
                status: c.status || 'Active',
                sortOrder: index + 1,
              },
            },
            upsert: true,
          },
        }));
        const catRes = await db.collection('categories').bulkWrite(catOps, { ordered: false });
        console.log(`✓ Categories: ${data.categories.length} total (Matched: ${catRes.matchedCount}, Upserted: ${catRes.upsertedCount}, Modified: ${catRes.modifiedCount})`);
        
        await db.collection('categories').deleteMany({
          outletId,
          id: { $nin: Array.from(validCatIds) },
        });
      }

      // 4. Menu Items
      if (Array.isArray(data.items) && data.items.length > 0) {
        const validItemIds = new Set(data.items.map((i) => i.id).filter((id) => id != null));
        const itemOps = data.items.map((i, index) => ({
          updateOne: {
            filter: { outletId, id: i.id },
            update: {
              $set: {
                outletId,
                id: i.id,
                name: i.name,
                categoryId: i.categoryId,
                price: i.price,
                dietary: i.dietary || 'Non-Veg',
                status: i.status || 'Available',
                image: i.image || '',
                description: i.description || '',
                isSpecial: Boolean(i.isSpecial),
                sortOrder: index + 1,
              },
            },
            upsert: true,
          },
        }));
        const itemRes = await db.collection('menu_items').bulkWrite(itemOps, { ordered: false });
        console.log(`✓ Menu Items: ${data.items.length} total (Matched: ${itemRes.matchedCount}, Upserted: ${itemRes.upsertedCount}, Modified: ${itemRes.modifiedCount})`);

        await db.collection('menu_items').deleteMany({
          outletId,
          id: { $nin: Array.from(validItemIds) },
        });
      }

      // 5. Build Essential Lean Indexes
      await Promise.all([
        db.collection('outlets').createIndex({ outletId: 1 }, { unique: true, background: true }),
        db.collection('categories').createIndex({ outletId: 1, sortOrder: 1 }, { background: true }),
        db.collection('categories').createIndex({ outletId: 1, id: 1 }, { background: true }),
        db.collection('menu_items').createIndex({ outletId: 1, categoryId: 1, status: 1 }, { background: true }),
        db.collection('menu_items').createIndex({ outletId: 1, id: 1 }, { background: true }),
        db.collection('outlet_settings').createIndex({ outletId: 1 }, { unique: true, background: true }),
      ]);
      console.log(`✓ Verified indexes on collections`);

      // 6. Verify Counts
      const catCount = await db.collection('categories').countDocuments({ outletId });
      const itemCount = await db.collection('menu_items').countDocuments({ outletId });
      console.log(`✓ Database "${currentDbName}" verified with ${catCount} categories and ${itemCount} items.`);
    }

    console.log(`\n========================================`);
    console.log(`[MongoSync] SUCCESS: All menu data pushed and verified in MongoDB!`);
    console.log(`========================================\n`);
  } catch (err) {
    console.error('[MongoSync] Error during menu sync:', err);
    process.exitCode = 1;
  } finally {
    await client.close();
  }
}

pushMenuToMongo();
