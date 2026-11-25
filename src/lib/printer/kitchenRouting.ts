/**
 * Multi-Kitchen Routing Logic: Normal Kitchen vs Tandoor Kitchen
 */

export type KitchenStation = 'Normal' | 'Tandoor';

export interface RouteableItem {
  id?: number | string;
  name?: string;
  quantity?: number;
  notes?: string;
  dietary?: string;
  categoryName?: string;
  categoryId?: number;
  kitchen?: string;
  station?: string;
  [key: string]: any;
}

/**
 * Determines whether a given menu item or order item belongs to the Tandoor Kitchen.
 * Rules:
 * 1. If explicit item.kitchen / item.station is set to 'Tandoor' -> true, 'Normal' -> false
 * 2. If category name contains 'tandoor' / 'tandoori' -> true
 * 3. If item name contains 'tandoor', 'tandoori', 'tikka', 'kebab', 'kabab', 'naan', 'kulcha', 'roti' -> true
 * 4. Otherwise -> false (routes to Normal / Main Kitchen)
 */
export function isTandoorItem(item: RouteableItem): boolean {
  if (!item) return false;

  // 1. Explicit override on item
  const explicit = String(item.kitchen || item.station || '').toLowerCase().trim();
  if (explicit === 'tandoor') return true;
  if (explicit === 'normal' || explicit === 'main') return false;

  // 2. Category name check
  const cat = String(item.categoryName || '').toLowerCase().trim();
  if (cat.includes('tandoor') || cat.includes('tandoori')) return true;

  // 3. Item name check (common tandoor preparations in Indian cuisine)
  const name = String(item.name || '').toLowerCase().trim();
  if (
    name.includes('tandoor') ||
    name.includes('tandoori') ||
    name.includes('tikka') ||
    name.includes('kebab') ||
    name.includes('kabab') ||
    name.includes('naan') ||
    name.includes('kulcha') ||
    name.includes('roti')
  ) {
    return true;
  }

  return false;
}

/**
 * Splits a list of items into Normal Kitchen items and Tandoor Kitchen items.
 */
export function splitKOTItemsByStation<T extends RouteableItem>(
  items: T[]
): { normalItems: T[]; tandoorItems: T[] } {
  const normalItems: T[] = [];
  const tandoorItems: T[] = [];

  for (const it of items || []) {
    if (isTandoorItem(it)) {
      tandoorItems.push(it);
    } else {
      normalItems.push(it);
    }
  }

  return { normalItems, tandoorItems };
}

