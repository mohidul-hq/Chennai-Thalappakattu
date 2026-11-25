/**
 * Grand Opening Promotion Engine
 *
 * Eligible items:
 * 1. Chicken Dum Biryani (Catalog ID: 10, Price: ₹180)
 * 2. Chicken 65 Biryani (Catalog ID: 11, Price: ₹200)
 *
 * Rule: Buy 2 Get 1 Free on each eligible dish independently.
 * Example:
 * - 2 Dum Biryani -> 1 Free Dum Biryani
 * - 2 Chicken 65 Biryani -> 1 Free Chicken 65 Biryani
 * - 1 Dum + 1 65 -> 0 Free (no cross-dish mixing to qualify)
 * - 2 Dum + 2 65 -> 1 Free Dum + 1 Free 65
 *
 * Strictly calculated and validated centrally on the backend.
 */

export interface PromotionItemSnapshot {
  eligibleItemId: number;
  eligibleItemName: string;
  paidQuantity: number;
  freeQuantity: number;
  totalQuantity: number;
  unitPrice: number;
  promoDiscount: number;
}

export interface PromotionSnapshot {
  id: string;
  name: string;
  eligibleItemId?: number;
  eligibleItemName?: string;
  paidQuantity: number;
  freeQuantity: number;
  totalQuantity: number;
  unitPrice?: number;
  promoDiscount: number;
  items?: PromotionItemSnapshot[];
}

export interface PromoFreeItem {
  id: number;
  name: string;
  price: number;
  quantity: number;
  dietary: string;
  kitchen: string;
  isPromoFree: boolean;
  notes: string;
}

export interface OpeningOfferResult {
  freeItems: PromoFreeItem[];
  promotionSnapshot?: PromotionSnapshot;
}

export const PROMO_DISHES = [
  {
    id: 10,
    name: 'Chicken Dum Biryani',
    freePromoName: 'Chicken Dum Biryani (FREE PROMO)',
    defaultPrice: 180,
    dietary: 'Non-Veg',
    kitchen: 'Normal',
  },
  {
    id: 11,
    name: 'Chicken 65 Biryani',
    freePromoName: 'Chicken 65 Biryani (FREE PROMO)',
    defaultPrice: 200,
    dietary: 'Non-Veg',
    kitchen: 'Normal',
  },
] as const;

export function isDumBiryani(item: { id?: any; name?: string }): boolean {
  if (Number(item?.id) === 10) return true;
  const clean = String(item?.name || '').trim().toLowerCase();
  return clean === 'chicken dum biryani';
}

export function isChicken65Biryani(item: { id?: any; name?: string }): boolean {
  if (Number(item?.id) === 11) return true;
  const clean = String(item?.name || '').trim().toLowerCase();
  // Strictly single portion, not party packs like (3 Persons) etc.
  return clean === 'chicken 65 biryani';
}

export function isPromoEligibleDish(item: { id?: any; name?: string }): boolean {
  return isDumBiryani(item) || isChicken65Biryani(item);
}

export function calculateOpeningOffer(
  items: Array<{ id?: any; name: string; price?: number; quantity: number; [key: string]: any }>,
  isEnabled: boolean = true
): OpeningOfferResult {
  if (!isEnabled) {
    return { freeItems: [] };
  }

  // Strictly filter out any client-tampered or fake promo items first
  const legitimatePaidItems = items.filter(
    (it) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
  );

  const freeItems: PromoFreeItem[] = [];
  const snapshotItems: PromotionItemSnapshot[] = [];
  let totalPaidQty = 0;
  let totalFreeQty = 0;
  let totalDiscount = 0;

  for (const promoConfig of PROMO_DISHES) {
    const isMatcher = promoConfig.id === 10 ? isDumBiryani : isChicken65Biryani;
    const matchingItems = legitimatePaidItems.filter((it) => isMatcher(it));

    if (matchingItems.length === 0) continue;

    // Sum paid quantity for this specific dish
    const paidQty = matchingItems.reduce(
      (sum, it) => sum + Math.max(0, Math.floor(Number(it.quantity) || 0)),
      0
    );

    // Buy 2 Get 1 Free independent rule: floor(paidQty / 2)
    const freeQty = Math.floor(paidQty / 2);

    if (freeQty <= 0) continue;

    // Derive actual unit price from catalog item or cart item
    const unitPrice = Math.max(
      0,
      Number(matchingItems[0].price) || promoConfig.defaultPrice
    );
    const itemDiscount = freeQty * unitPrice;

    freeItems.push({
      id: promoConfig.id,
      name: promoConfig.freePromoName,
      price: 0,
      quantity: freeQty,
      dietary: promoConfig.dietary,
      kitchen: promoConfig.kitchen,
      isPromoFree: true,
      notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
    });

    snapshotItems.push({
      eligibleItemId: promoConfig.id,
      eligibleItemName: promoConfig.name,
      paidQuantity: paidQty,
      freeQuantity: freeQty,
      totalQuantity: paidQty + freeQty,
      unitPrice,
      promoDiscount: itemDiscount,
    });

    totalPaidQty += paidQty;
    totalFreeQty += freeQty;
    totalDiscount += itemDiscount;
  }

  if (freeItems.length === 0) {
    return { freeItems: [] };
  }

  const primaryItem = snapshotItems[0];
  const summaryName = snapshotItems.length > 1
    ? 'Grand Opening: Buy 2 Get 1 Free (Dum & 65 Biryani)'
    : `Grand Opening: Buy 2 Get 1 Free ${primaryItem.eligibleItemName}`;

  return {
    freeItems,
    promotionSnapshot: {
      id: 'opening-biryani-b2g1',
      name: summaryName,
      eligibleItemId: primaryItem.eligibleItemId,
      eligibleItemName: snapshotItems.length > 1
        ? snapshotItems.map((s) => s.eligibleItemName).join(' & ')
        : primaryItem.eligibleItemName,
      paidQuantity: totalPaidQty,
      freeQuantity: totalFreeQty,
      totalQuantity: totalPaidQty + totalFreeQty,
      unitPrice: snapshotItems.length === 1 ? primaryItem.unitPrice : undefined,
      promoDiscount: totalDiscount,
      items: snapshotItems,
    },
  };
}
