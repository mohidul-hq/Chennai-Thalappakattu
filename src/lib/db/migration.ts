import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { Db } from 'mongodb';
import { getMongoDb } from './mongodb';
import { ensureMongoIndexes } from './indexes';

function getOutletMigrationFilePath(baseName: string, outletId: string): string {
  if (outletId && outletId !== 'shifa-hotel') {
    const candidates = [
      `${baseName}.${outletId}.json`,
      `${baseName}.${outletId.toLowerCase()}.json`,
      `${baseName}.${outletId.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`,
      `${baseName}.Chennai-Thalappakattu.json`,
      `${baseName}.chennai-thala.json`,
    ];
    for (const cand of candidates) {
      const p = path.join(/*turbopackIgnore: true*/ process.cwd(), cand);
      if (fsSync.existsSync(/*turbopackIgnore: true*/ p)) return p;
    }
  }
  return path.join(process.cwd(), `${baseName}.json`);
}

export async function runAutoMigration(outletId: string = 'shifa-hotel'): Promise<{
  migrated: boolean;
  categoriesCount: number;
  itemsCount: number;
  activeOrdersCount: number;
  historyOrdersCount: number;
  dailyReportsCount: number;
  message: string;
}> {
  const db = await getMongoDb();
  if (!db) {
    return {
      migrated: false,
      categoriesCount: 0,
      itemsCount: 0,
      activeOrdersCount: 0,
      historyOrdersCount: 0,
      dailyReportsCount: 0,
      message: 'MongoDB not connected. Skipping migration.',
    };
  }

  await ensureMongoIndexes(db);

  // Check if this outlet already has data in MongoDB
  const existingItemsCount = await db.collection('menu_items').countDocuments({ outletId });
  if (existingItemsCount > 0) {
    return {
      migrated: false,
      categoriesCount: 0,
      itemsCount: existingItemsCount,
      activeOrdersCount: 0,
      historyOrdersCount: 0,
      dailyReportsCount: 0,
      message: `Outlet "${outletId}" already has data in MongoDB. Migration skipped.`,
    };
  }

  console.log(`[MongoDB Migration] Seeding initial data for outlet: ${outletId}...`);

  let categoriesCount = 0;
  let itemsCount = 0;
  let activeOrdersCount = 0;
  let historyOrdersCount = 0;
  let dailyReportsCount = 0;

  // 1. Ensure Outlet record exists
  await db.collection('outlets').updateOne(
    { outletId },
    {
      $setOnInsert: {
        outletId,
        name: 'Shifa Hotel',
        isActive: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    },
    { upsert: true }
  );

  // 2. Migrate data.json (categories, items, settings)
  try {
    const dataJsonPath = getOutletMigrationFilePath('data', outletId);
    const rawData = await fs.readFile(/*turbopackIgnore: true*/ dataJsonPath, 'utf-8');
    const parsedData = JSON.parse(rawData);

    if (Array.isArray(parsedData.categories) && parsedData.categories.length > 0) {
      const catDocs = parsedData.categories.map((c: any, index: number) => ({
        outletId,
        id: c.id,
        name: c.name,
        status: c.status || 'Active',
        sortOrder: index + 1,
      }));
      await db.collection('categories').insertMany(catDocs);
      categoriesCount = catDocs.length;
    }

    if (Array.isArray(parsedData.items) && parsedData.items.length > 0) {
      const itemDocs = parsedData.items.map((i: any, index: number) => ({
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
      }));
      await db.collection('menu_items').insertMany(itemDocs);
      itemsCount = itemDocs.length;
    }

    if (parsedData.settings) {
      await db.collection('outlet_settings').updateOne(
        { outletId },
        {
          $set: {
            outletId,
            settings: parsedData.settings,
            updatedAt: Date.now(),
          },
        },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn('[MongoDB Migration] Error reading data.json:', (err as Error)?.message);
  }

  // 3. Migrate active orders from orders.json
  try {
    const ordersJsonPath = getOutletMigrationFilePath('orders', outletId);
    const rawOrders = await fs.readFile(/*turbopackIgnore: true*/ ordersJsonPath, 'utf-8');
    const parsedOrders = JSON.parse(rawOrders);

    if (Array.isArray(parsedOrders) && parsedOrders.length > 0) {
      const orderDocs = parsedOrders.map((o: any) => ({
        ...o,
        outletId,
        businessDateKey: o.businessDateKey || new Date(o.createdAt || Date.now()).toISOString().split('T')[0],
      }));
      await db.collection('orders_active').insertMany(orderDocs);
      activeOrdersCount = orderDocs.length;
    }
  } catch (err) {
    console.warn('[MongoDB Migration] Error reading orders.json:', (err as Error)?.message);
  }

  // 4. Migrate history orders from orders_history.json
  try {
    const historyJsonPath = getOutletMigrationFilePath('orders_history', outletId);
    const rawHistory = await fs.readFile(/*turbopackIgnore: true*/ historyJsonPath, 'utf-8');
    const parsedHistory = JSON.parse(rawHistory);

    if (Array.isArray(parsedHistory) && parsedHistory.length > 0) {
      const histDocs = parsedHistory.map((o: any) => ({
        ...o,
        outletId,
        businessDateKey: o.businessDateKey || new Date(o.createdAt || Date.now()).toISOString().split('T')[0],
      }));
      await db.collection('orders_history').insertMany(histDocs);
      historyOrdersCount = histDocs.length;
    }
  } catch (err) {
    console.warn('[MongoDB Migration] Error reading orders_history.json:', (err as Error)?.message);
  }

  // 5. Migrate daily reports from daily_reports.json
  try {
    const reportsJsonPath = getOutletMigrationFilePath('daily_reports', outletId);
    const rawReports = await fs.readFile(/*turbopackIgnore: true*/ reportsJsonPath, 'utf-8');
    const parsedReports = JSON.parse(rawReports);

    if (Array.isArray(parsedReports.reports) && parsedReports.reports.length > 0) {
      const reportDocs = parsedReports.reports.map((r: any) => ({
        ...r,
        outletId,
        createdAt: r.closedAt || Date.now(),
        updatedAt: Date.now(),
      }));
      await db.collection('daily_sales_reports').insertMany(reportDocs);
      dailyReportsCount = reportDocs.length;
    }
  } catch (err) {
    console.warn('[MongoDB Migration] Error reading daily_reports.json:', (err as Error)?.message);
  }

  return {
    migrated: true,
    categoriesCount,
    itemsCount,
    activeOrdersCount,
    historyOrdersCount,
    dailyReportsCount,
    message: `Migration completed for outlet "${outletId}": ${itemsCount} items, ${activeOrdersCount} active orders, ${historyOrdersCount} historical orders, ${dailyReportsCount} daily reports seeded.`,
  };
}
