'use server'

import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { exec } from 'child_process';
import util from 'util';
import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';
import crypto from 'crypto';
import Redis from 'ioredis';

const execPromise = util.promisify(exec);

const DB_PATH = path.join(process.cwd(), 'data.json');

// Initialize Redis connection
// We create the instance outside the function so it can be reused across invocations
const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL) : null;

/**
 * Returns the unique key prefix for this restaurant/project.
 * Every Vercel deployment MUST set RESTAURANT_ID in its environment variables.
 * This prevents different projects sharing the same Redis from mixing data.
 */
function getRedisPrefix(): string {
  const id = process.env.RESTAURANT_ID;
  if (!id) {
    throw new Error(
      'RESTAURANT_ID environment variable is not set. ' +
      'Each Vercel project must have a unique RESTAURANT_ID to avoid data collision.'
    );
  }
  return id;
}

// Pre-built key helpers — call these inside any function that touches Redis
const dbKey = () => `${getRedisPrefix()}:restaurant_db`;
const loginKey = (ip: string) => `${getRedisPrefix()}:login_attempts:${ip}`;

const ORDERS_DB_PATH = path.join(process.cwd(), 'orders.json');
const ordersKey = () => `${getRedisPrefix()}:orders_list`;
const latestOrderTimeKey = () => `${getRedisPrefix()}:latest_order_time`;

export async function getDb() {
  if (!redis) {
    // Fallback to local data.json if no Redis
    const localData = await fs.readFile(DB_PATH, 'utf-8');
    return JSON.parse(localData);
  }

  try {
    const rawData = await redis.get(dbKey());
    if (rawData) {
      return JSON.parse(rawData);
    }
    
    // If Redis has no data for this restaurant yet (first run), seed from data.json
    const localData = await fs.readFile(DB_PATH, 'utf-8');
    const parsedData = JSON.parse(localData);
    await redis.set(dbKey(), JSON.stringify(parsedData));
    return parsedData;
  } catch (error) {
    console.error("Redis Error in getDb:", error);
    throw new Error("Failed to connect or read from Redis.");
  }
}

export async function saveDb(data: any) {
  if (!redis) {
    // Fallback to local data.json if no Redis
    await fs.writeFile(DB_PATH, JSON.stringify(data, null, 2));
    return;
  }

  try {
    await redis.set(dbKey(), JSON.stringify(data));
  } catch (error) {
    console.error("Redis Error in saveDb:", error);
    throw new Error("Failed to save to Redis.");
  }
}

export async function getCategories() {
  const db = await getDb();
  return db.categories;
}

export async function getItems() {
  const db = await getDb();
  return db.items;
}

export async function getSettings() {
  const db = await getDb();
  return db.settings;
}

export async function getLoyaltySettings() {
  const db = await getDb();
  const loyalty = db.settings?.loyalty || { enabled: false };
  return { ...loyalty, social: db.settings?.social };
}

export async function trackVisitor() {
  const cookieStore = await cookies();
  const hasVisited = cookieStore.get('has_visited');
  
  if (!hasVisited) {
    const db = await getDb();
    if (!db.settings) db.settings = {};
    db.settings.visitors = (db.settings.visitors || 0) + 1;
    await saveDb(db);
    
    cookieStore.set('has_visited', 'true', { maxAge: 60 * 60 * 24, path: '/' });
  }
}

export async function addCategory(name: string) {
  const db = await getDb();
  const newId = db.categories.length > 0 ? Math.max(...db.categories.map((c: any) => c.id)) + 1 : 1;
  const newCat = { id: newId, name, status: 'Active' };
  db.categories.push(newCat);
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
}

export async function deleteCategory(id: number) {
  const db = await getDb();
  db.categories = db.categories.filter((c: any) => c.id !== id);
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
}

export async function updateCategory(id: number, data: any) {
  const db = await getDb();
  db.categories = db.categories.map((c: any) => (c.id === id ? { ...c, ...data } : c));
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
}

export async function reorderCategories(orderedIds: number[]) {
  const db = await getDb();
  const sortedCategories = [];
  
  // Sort according to orderedIds
  for (const id of orderedIds) {
    const cat = db.categories.find((c: any) => c.id === id);
    if (cat) sortedCategories.push(cat);
  }
  
  // Append any categories that weren't in the orderedIds list just in case
  for (const cat of db.categories) {
    if (!orderedIds.includes(cat.id)) sortedCategories.push(cat);
  }
  
  db.categories = sortedCategories;
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/categories');
}

export async function addItem(itemData: any) {
  const db = await getDb();
  const newId = db.items.length > 0 ? Math.max(...db.items.map((i: any) => i.id)) + 1 : 1;
  const newItem = { id: newId, ...itemData };
  db.items.push(newItem);
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/menu-items');
}

export async function updateMenuItem(id: number, itemData: any) {
  console.log("updateMenuItem called with id:", id, "itemData:", itemData);
  try {
    const db = await getDb();
    db.items = db.items.map((i: any) => (i.id === id ? { ...i, ...itemData } : i));
    await saveDb(db);
    revalidatePath('/');
    revalidatePath('/menu');
    revalidatePath('/admin');
    revalidatePath('/admin/menu-items');
  } catch (error: any) {
    console.error("Error in updateItem:", error);
    throw new Error("Failed to update item on the server.");
  }
}

export async function deleteItem(id: number) {
  const db = await getDb();
  db.items = db.items.filter((i: any) => i.id !== id);
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/menu-items');
}

export async function updateSettings(settingsData: any) {
  const db = await getDb();
  db.settings = { ...db.settings, ...settingsData };
  await saveDb(db);
  revalidatePath('/');
  revalidatePath('/menu');
  revalidatePath('/admin');
  revalidatePath('/admin/settings');
  revalidatePath('/admin/pos');
  revalidatePath('/loyalty');
}

export async function verifyMaintenancePassword(password: string): Promise<{ success: boolean; error?: string }> {
  const envPass = process.env.MAINTENANCE_PASSWORD;
  if (!envPass || password !== envPass) {
    return { success: false, error: 'Invalid maintenance password' };
  }
  return { success: true };
}

export async function toggleMaintenanceMode(password: string, status: boolean) {
  const envPass = process.env.MAINTENANCE_PASSWORD;
  if (!envPass || password !== envPass) {
    return { success: false, error: 'Invalid password' };
  }

  const db = await getDb();
  if (!db.settings) db.settings = {};
  db.settings.isMaintenanceMode = status;
  await saveDb(db);
  
  revalidatePath('/');
  revalidatePath('/menu');
  return { success: true };
}

export async function uploadImage(formData: FormData) {
  const file = formData.get('file') as File | null;
  if (!file) {
    throw new Error('No file uploaded');
  }

  const bytes = await file.arrayBuffer();
  const buffer = Buffer.from(bytes);

  const filename = `${Date.now()}-${file.name.replace(/[^a-zA-Z0-9.]/g, '_')}`;
  const uploadDir = path.join(process.cwd(), 'public', 'uploads');

  try {
    await fs.mkdir(uploadDir, { recursive: true });
  } catch (err) {}

  const filepath = path.join(uploadDir, filename);
  await fs.writeFile(filepath, buffer);

  return `/uploads/${filename}`;
}

const failedAttempts = new Map<string, { count: number, timestamp: number }>();
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

export async function loginAdmin(user: string, pass: string) {
  const headersList = await headers();
  const ip = headersList.get('x-forwarded-for') || headersList.get('x-real-ip') || 'unknown';
  
  if (redis) {
    const attempts = await redis.get(loginKey(ip));
    if (attempts && parseInt(attempts) >= MAX_ATTEMPTS) {
      return { success: false, error: 'Too many login attempts. Please try again later.' };
    }
  } else {
    const record = failedAttempts.get(ip);
    if (record) {
      if (Date.now() - record.timestamp < LOCKOUT_MS) {
        if (record.count >= MAX_ATTEMPTS) {
          return { success: false, error: 'Too many login attempts. Please try again later.' };
        }
      } else {
        failedAttempts.delete(ip);
      }
    }
  }

  const envUser = process.env.ADMIN_USER;
  const envPass = process.env.ADMIN_PASS;

  if (user === envUser && pass === envPass) {
    if (redis) {
      await redis.del(loginKey(ip));
    } else {
      failedAttempts.delete(ip);
    }
    
    (await cookies()).set('admin_session', 'authenticated', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 2, // 2 hours
      path: '/',
    });
    return { success: true };
  }
  
  if (redis) {
    const current = await redis.incr(loginKey(ip));
    if (current === 1) {
      await redis.expire(loginKey(ip), 15 * 60);
    }
  } else {
    const record = failedAttempts.get(ip) || { count: 0, timestamp: Date.now() };
    record.count += 1;
    record.timestamp = Date.now();
    failedAttempts.set(ip, record);
  }

  return { success: false, error: 'Invalid credentials' };
}

export async function logoutAdmin() {
  (await cookies()).delete('admin_session');
}

// ==========================================
// NEW ORDER SYSTEM (SCALABLE)
// ==========================================

export async function getOrders() {
  if (redis) {
    const ordersData = await redis.lrange(ordersKey(), 0, -1);
    return ordersData.map(o => JSON.parse(o));
  } else {
    try {
      const data = await fs.readFile(ORDERS_DB_PATH, 'utf-8');
      return JSON.parse(data);
    } catch (e) {
      return [];
    }
  }
}

export async function getOrderBadgeCount() {
  const orders = await getOrders();
  const pending = orders.filter((o: any) => o.status === 'New' || o.status === 'Preparing').length;
  const newCount = orders.filter((o: any) => o.status === 'New').length;
  return {
    pendingCount: pending,
    newCount,
    totalCount: orders.length,
    count: pending > 0 ? pending : newCount,
  };
}

async function saveOrders(orders: any[]) {
  if (!redis) {
    await fs.writeFile(ORDERS_DB_PATH, JSON.stringify(orders, null, 2));
  }
}

export async function placeOrder(orderData: any, idempotencyKey: string) {
  const timestamp = Date.now();
  let newOrder = null;
  const trackingToken = crypto.randomUUID();

  if (redis) {
    // Check for idempotency using a simple hash check for this specific order
    const hasOrder = await redis.hget(`${getRedisPrefix()}:idempotency`, idempotencyKey);
    if (hasOrder) {
      return { success: true, orderId: hasOrder, note: 'duplicate_prevented' };
    }

    const orderId = `ORD-${Math.floor(Math.random() * 1000000)}`;
    newOrder = {
      id: orderId,
      trackingToken,
      ...orderData,
      status: orderData.status || 'New',
      createdAt: timestamp,
    };

    // LPUSH for the list, set idempotency, update latest time atomically
    const multi = redis.multi();
    multi.lpush(ordersKey(), JSON.stringify(newOrder));
    multi.hset(`${getRedisPrefix()}:idempotency`, idempotencyKey, orderId);
    multi.set(latestOrderTimeKey(), timestamp.toString());
    await multi.exec();

  } else {
    // Local JSON fallback (Locks are simulated by sequential execution in Node for small scale)
    const orders = await getOrders();
    const existing = orders.find((o: any) => o.idempotencyKey === idempotencyKey);
    if (existing) {
      return { success: true, orderId: existing.id, trackingToken: existing.trackingToken, note: 'duplicate_prevented' };
    }

    const orderId = `ORD-${Math.floor(Math.random() * 1000000)}`;
    newOrder = {
      id: orderId,
      trackingToken,
      ...orderData,
      idempotencyKey,
      status: orderData.status || 'New',
      createdAt: timestamp,
    };
    
    orders.unshift(newOrder); // Add to beginning
    await saveOrders(orders);
  }

  // Optionally revalidate admin order views
  revalidatePath('/admin/orders');
  
  return { success: true, orderId: newOrder.id, trackingToken };
}

export async function updateOrderStatus(orderId: string, status: string) {
  if (redis) {
    // In a real prod setup, updating an item in a Redis list is tricky.
    // For this Next.js app, it's easier to read, update, and write back, or use Hash/ZSet.
    // Given the scale, we'll read all, update, and rewrite the list. 
    // This is a trade-off for not migrating the entire structure to Hashes immediately.
    const ordersData = await redis.lrange(ordersKey(), 0, -1);
    const orders = ordersData.map(o => JSON.parse(o));
    const index = orders.findIndex(o => o.id === orderId);
    
    if (index !== -1) {
      orders[index].status = status;
      // Rewrite list
      const multi = redis.multi();
      multi.del(ordersKey());
      for (let i = orders.length - 1; i >= 0; i--) { // Reverse to maintain order (unshift equivalent)
        multi.lpush(ordersKey(), JSON.stringify(orders[i]));
      }
      multi.set(latestOrderTimeKey(), Date.now().toString());
      await multi.exec();
    }
  } else {
    const orders = await getOrders();
    const index = orders.findIndex((o: any) => o.id === orderId);
    if (index !== -1) {
      orders[index].status = status;
      await saveOrders(orders);
    }
  }
  
  revalidatePath('/admin/orders');
  return { success: true };
}

export async function getOrderStatus(orderId: string, trackingToken?: string) {
  if (!orderId || typeof orderId !== 'string') {
    return { success: false, error: 'Order ID is required' };
  }
  try {
    const orders = await getOrders();
    const order = orders.find((o: any) => o.id === orderId);
    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    // Security check: Admin can view all orders. Regular users MUST provide the matching tracking token.
    const cookieStore = await cookies();
    const isAdmin = cookieStore.get('admin_session')?.value === 'true';

    if (!isAdmin) {
      if (!order.trackingToken || !trackingToken || trackingToken !== order.trackingToken) {
        return {
          success: false,
          error: 'Unauthorized: You do not have permission to view this order.',
          isUnauthorized: true,
        };
      }
    }

    return {
      success: true,
      order: {
        id: order.id,
        tableNumber: order.tableNumber || '',
        status: order.status || 'New',
        createdAt: order.createdAt || Date.now(),
        items: (order.items || []).map((item: any) => ({
          id: item.id,
          name: item.name,
          price: item.price,
          quantity: item.quantity,
          dietary: item.dietary,
        })),
        totalAmount: order.totalAmount || 0,
        kotPrintCount: order.kotPrintCount || 0,
        printCount: order.printCount || 0,
      },
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to fetch order status' };
  }
}

export async function getLatestOrderTimestamp() {
  if (redis) {
    const time = await redis.get(latestOrderTimeKey());
    return time || '0';
  } else {
    // Local fallback: return last modified time of orders.json
    try {
      const stats = await fs.stat(ORDERS_DB_PATH);
      return stats.mtimeMs.toString();
    } catch {
      return '0';
    }
  }
}

export async function recordOrderPrint(orderId: string, type: 'kot' | 'bill') {
  const orders = await getOrders();
  const index = orders.findIndex((o: any) => o.id === orderId);
  if (index !== -1) {
    if (type === 'bill') {
      orders[index].printCount = (orders[index].printCount || 0) + 1;
    } else {
      orders[index].kotPrintCount = (orders[index].kotPrintCount || 0) + 1;
    }

    if (redis) {
      const multi = redis.multi();
      multi.del(ordersKey());
      for (let i = orders.length - 1; i >= 0; i--) {
        multi.lpush(ordersKey(), JSON.stringify(orders[i]));
      }
      await multi.exec();
    } else {
      await saveOrders(orders);
    }
  }
  return { success: true };
}

export async function getNextInvoiceNumber(): Promise<string> {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const orders = await getOrders();
  // Count today's orders
  const todayOrders = orders.filter((o: any) => {
    if (!o.createdAt) return false;
    const orderDate = new Date(o.createdAt).toISOString().slice(0, 10).replace(/-/g, '');
    return orderDate === today;
  });
  const seq = (todayOrders.length + 1).toString().padStart(3, '0');
  return `INV-${seq}`;
}

export async function getDailySalesSummary(): Promise<any> {
  const today = new Date().toISOString().slice(0, 10);
  const orders = await getOrders();
  
  const todayOrders = orders.filter((o: any) => {
    if (!o.createdAt) return false;
    const orderDate = new Date(o.createdAt).toISOString().slice(0, 10);
    return orderDate === today && o.status !== 'Cancelled';
  });

  let totalRevenue = 0;
  let cashRevenue = 0;
  let upiRevenue = 0;
  let cardRevenue = 0;
  let dineInOrders = 0;
  let takeawayOrders = 0;
  let totalDiscount = 0;
  let totalTax = 0;

  todayOrders.forEach((o: any) => {
    const total = Number(o.totalAmount) || 0;
    totalRevenue += total;
    totalDiscount += Number(o.discountAmount) || 0;
    totalTax += Number(o.taxAmount) || 0;

    const mode = (o.paymentMode || 'Cash').toLowerCase();
    if (mode === 'cash') cashRevenue += total;
    else if (mode === 'upi') upiRevenue += total;
    else if (mode === 'card') cardRevenue += total;
    else cashRevenue += total; // default

    if (o.tableNumber && o.tableNumber.toLowerCase().includes('takeaway')) {
      takeawayOrders++;
    } else {
      dineInOrders++;
    }
  });

  return {
    date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    totalOrders: todayOrders.length,
    dineInOrders,
    takeawayOrders,
    totalRevenue,
    cashRevenue,
    upiRevenue,
    cardRevenue,
    totalDiscount,
    totalTax,
    topSellingItems: [],
  };
}

export async function getInstalledWindowsPrinters(): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execPromise(
      'powershell -NoProfile -Command "Get-Printer | Select-Object -ExpandProperty Name"'
    );
    return stdout
      .split('\n')
      .map(p => p.trim())
      .filter(p => Boolean(p));
  } catch (e) {
    console.error('Error fetching Windows printers:', e);
    return [];
  }
}

export async function printSilentViaWindows(
  textContent: string,
  printerName?: string
): Promise<{ success: boolean; message?: string }> {
  if (process.platform !== 'win32') {
    return { success: false, message: 'Direct Windows spooler is only supported on Windows.' };
  }

  try {
    const tempFile = path.join(os.tmpdir(), `receipt_${Date.now()}.txt`);
    await fs.writeFile(tempFile, textContent, 'utf-8');

    const printerArg = printerName ? `-Name "${printerName.replace(/"/g, '`"')}"` : '';
    const cmd = `powershell -NoProfile -Command "Get-Content -LiteralPath '${tempFile.replace(/'/g, "''")}' -Raw | Out-Printer ${printerArg}"`;

    await execPromise(cmd);

    // Clean up temp file
    try {
      await fs.unlink(tempFile);
    } catch {
      // ignore
    }

    return { success: true };
  } catch (err: any) {
    console.error('Silent Windows print error:', err);
    return { success: false, message: err.message || 'Windows silent print failed' };
  }
}