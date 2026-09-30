'use server'

import fs from 'fs/promises';
import path from 'path';
import { revalidatePath, unstable_noStore as noStore } from 'next/cache';
import { cookies } from 'next/headers';
import { kv } from '@vercel/kv';

const DB_PATH = path.join(process.cwd(), 'data.json');

export async function getDb() {
  noStore();
  if (process.env.VERCEL && (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN)) {
    // If on Vercel without KV, we should not silently fallback to reading the stale local file
    // unless we strictly want to show the initial template, but to prevent silent save failures
    // we should warn. However, for getDb, returning the local file is okay for initial render.
  }

  try {
    if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
      let db = await kv.get('restaurant_db');
      if (!db) {
        // Seed from local file if KV is empty
        const data = await fs.readFile(DB_PATH, 'utf-8');
        db = JSON.parse(data);
        await kv.set('restaurant_db', db);
      }
      return db;
    }
  } catch (kvError) {
    console.error("KV Error in getDb:", kvError);
  }

  // Fallback to local file
  try {
    const data = await fs.readFile(DB_PATH, 'utf-8');
    return JSON.parse(data);
  } catch (fsError) {
    return { categories: [], items: [], settings: {} };
  }
}

export async function saveDb(data: any) {
  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    await kv.set('restaurant_db', data);
  } else if (process.env.VERCEL) {
    throw new Error("Vercel KV is not configured. Please connect the KV database to this project in the Vercel Dashboard.");
  }

  // Always try to save locally for development persistence
  try {
    await fs.writeFile(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (fsError) {
    // Expected to fail on Vercel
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

export async function loginAdmin(user: string, pass: string) {
  const envUser = process.env.ADMIN_USER;
  const envPass = process.env.ADMIN_PASS;

  if (user === envUser && pass === envPass) {
    (await cookies()).set('admin_session', 'authenticated', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 2, // 2 hours
      path: '/',
    });
    return { success: true };
  }
  return { success: false, error: 'Invalid credentials' };
}

export async function logoutAdmin() {
  (await cookies()).delete('admin_session');
}