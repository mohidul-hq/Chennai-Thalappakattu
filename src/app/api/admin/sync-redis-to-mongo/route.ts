import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import Redis from 'ioredis';
import { getMongoDb } from '@/lib/db/mongodb';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  return handleSync(req);
}

export async function POST(req: NextRequest) {
  return handleSync(req);
}

async function handleSync(req: NextRequest) {
  const url = new URL(req.url);
  const keyParam = url.searchParams.get('key');
  const envPass = process.env.MAINTENANCE_PASSWORD;
  if (!envPass) {
    return NextResponse.json({ error: 'Maintenance mode unconfigured on server' }, { status: 500 });
  }

  const bufA = Buffer.from(String(keyParam || ''));
  const bufB = Buffer.from(String(envPass));
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const results: any = {
    timestamp: new Date().toISOString(),
    redisConfigured: Boolean(process.env.REDIS_URL),
    mongoConfigured: Boolean(process.env.MONGODB_URI),
    restaurantId: process.env.RESTAURANT_ID || 'Chennai-Thalappakattu',
    redisKeysFound: [],
    extractedCandidates: [],
    synced: false,
  };

  let redisClient: Redis | null = null;

  try {
    if (process.env.REDIS_URL) {
      redisClient = new Redis(process.env.REDIS_URL, {
        connectTimeout: 8000,
        maxRetriesPerRequest: 1,
      });

      const allKeys = await redisClient.keys('*');
      results.redisKeysFound = allKeys;

      for (const k of allKeys) {
        try {
          const type = await redisClient.type(k);
          if (type === 'string') {
            const raw = await redisClient.get(k);
            if (raw && (raw.startsWith('{') || raw.startsWith('['))) {
              try {
                const parsed = JSON.parse(raw);
                if (parsed.items && Array.isArray(parsed.items)) {
                  const withImg = parsed.items.filter((i: any) => i.image && i.image.trim() !== '');
                  results.extractedCandidates.push({
                    key: k,
                    categoriesCount: parsed.categories?.length || 0,
                    itemsCount: parsed.items.length,
                    itemsWithImagesCount: withImg.length,
                    sampleItem: parsed.items[0],
                    data: parsed,
                  });
                }
              } catch {
                // not json
              }
            }
          }
        } catch (e: any) {
          results[`key_err_${k}`] = e?.message;
        }
      }
    }

    // Determine candidate with ~161 items or maximum images
    let bestCandidate: any = null;
    if (results.extractedCandidates.length > 0) {
      // Prioritize candidate with ~161 items or highest images
      bestCandidate = results.extractedCandidates.find(
        (c: any) => c.itemsCount >= 150 && c.itemsCount <= 170
      );
      if (!bestCandidate) {
        // Fallback to one with most items or most images
        bestCandidate = results.extractedCandidates.sort(
          (a: any, b: any) => (b.itemsWithImagesCount - a.itemsWithImagesCount) || (b.itemsCount - a.itemsCount)
        )[0];
      }
    }

    const outletId = process.env.RESTAURANT_ID || 'Chennai-Thalappakattu';

    if (bestCandidate && bestCandidate.data) {
      const menuData = bestCandidate.data;
      results.selectedCandidateKey = bestCandidate.key;
      results.selectedItemsCount = bestCandidate.itemsCount;
      results.selectedItemsWithImages = bestCandidate.itemsWithImagesCount;

      const db = await getMongoDb();
      if (db) {
        // 1. Sync outlet
        await db.collection('outlets').updateOne(
          { outletId },
          {
            $set: {
              outletId,
              name: menuData.settings?.restaurantName || 'Chennai Thalappakattu',
              isActive: true,
              updatedAt: Date.now(),
            },
            $setOnInsert: { createdAt: Date.now() },
          },
          { upsert: true }
        );

        // 2. Sync settings
        if (menuData.settings) {
          await db.collection('outlet_settings').updateOne(
            { outletId },
            {
              $set: {
                outletId,
                settings: menuData.settings,
                updatedAt: Date.now(),
              },
            },
            { upsert: true }
          );
        }

        // 3. Sync Categories
        if (Array.isArray(menuData.categories) && menuData.categories.length > 0) {
          const catOps = menuData.categories.map((c: any, idx: number) => ({
            updateOne: {
              filter: { outletId, id: c.id },
              update: {
                $set: {
                  outletId,
                  id: c.id,
                  name: c.name,
                  status: c.status || 'Active',
                  sortOrder: idx + 1,
                },
              },
              upsert: true,
            },
          }));
          await db.collection('categories').bulkWrite(catOps, { ordered: false });
          const validCatIds = new Set(menuData.categories.map((c: any) => c.id).filter((id: any) => id != null));
          await db.collection('categories').deleteMany({ outletId, id: { $nin: Array.from(validCatIds) } });
        }

        // 4. Sync Items
        if (Array.isArray(menuData.items) && menuData.items.length > 0) {
          const itemOps = menuData.items.map((i: any, idx: number) => ({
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
                  sortOrder: idx + 1,
                },
              },
              upsert: true,
            },
          }));
          await db.collection('menu_items').bulkWrite(itemOps, { ordered: false });
          const validItemIds = new Set(menuData.items.map((i: any) => i.id).filter((id: any) => id != null));
          await db.collection('menu_items').deleteMany({ outletId, id: { $nin: Array.from(validItemIds) } });
        }

        // 5. Empty Orders as requested
        const delActive = await db.collection('orders_active').deleteMany({ outletId });
        const delHistory = await db.collection('orders_history').deleteMany({ outletId });
        results.ordersEmptied = {
          activeDeleted: delActive.deletedCount,
          historyDeleted: delHistory.deletedCount,
        };

        // Also empty orders in Redis
        if (redisClient) {
          const orderKeys = await redisClient.keys(`*orders*`);
          for (const ok of orderKeys) {
            await redisClient.del(ok);
          }
          results.redisOrdersKeysDeleted = orderKeys;

          // Keep Redis menu cache refreshed with this updated data
          const targetDbKey = `restaurant:${outletId}:restaurant_db`;
          await redisClient.set(targetDbKey, JSON.stringify(menuData));
          results.redisCacheUpdatedKey = targetDbKey;
        }

        results.synced = true;
      } else {
        results.mongoError = 'MongoDB connection failed';
      }
    } else {
      results.message = 'No candidate with items found in Redis.';
    }

    return NextResponse.json(results);
  } catch (err: any) {
    results.error = err?.message || String(err);
    return NextResponse.json(results, { status: 500 });
  } finally {
    if (redisClient) {
      redisClient.disconnect();
    }
  }
}
