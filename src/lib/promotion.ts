/**
 * Grand Opening Promotion Engine
 *
 * Eligible item: Chicken Dum Biryani (Catalog ID: 10, Price: ₹180)
 * Rule: Buy 2 Get 1 Free (freeQuantity = Math.floor(paidQuantity / 2))
 * Strictly calculated and validated centrally on the backend.
 */

export interface PromotionSnapshot {
  id: string;
  name: string;
  eligibleItemId: number;
  eligibleItemName: string;
  paidQuantity: number;
  freeQuantity: number;
  totalQuantity: number;
  unitPrice: number;
  promoDiscount: number;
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

export function calculateOpeningOffer(
  items: Array<{ id?: any; name: string; price: number; quantity: number; [key: string]: any }>,
  isEnabled: boolean = true
): OpeningOfferResult {
  if (!isEnabled) {
    return { freeItems: [] };
  }

  // Strictly filter out any client-tampered or fake promo items first
  const legitimatePaidItems = items.filter(
    (it) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
  );

  // Match eligible item: strictly Chicken Dum Biryani (Catalog ID 10, or exact name)
  const eligibleItem = legitimatePaidItems.find((it) => {
    const isIdMatch = Number(it.id) === 10;
    const isNameMatch = String(it.name || '').trim().toLowerCase() === 'chicken dum biryani';
    return isIdMatch || isNameMatch;
  });

  if (!eligibleItem) {
    return { freeItems: [] };
  }

  const paidQty = Math.max(0, Math.floor(Number(eligibleItem.quantity) || 0));
  const freeQty = Math.floor(paidQty / 2);

  if (freeQty <= 0) {
    return { freeItems: [] };
  }

  // Use the actual catalog price, never hardcode ₹180
  const unitPrice = Math.max(0, Number(eligibleItem.price) || 180);

  const freeItem: PromoFreeItem = {
    id: 10,
    name: 'Chicken Dum Biryani (FREE PROMO)',
    price: 0,
    quantity: freeQty,
    dietary: 'Non-Veg',
    kitchen: 'Normal',
    isPromoFree: true,
    notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
  };

  const promoDiscount = freeQty * unitPrice;

  return {
    freeItems: [freeItem],
    promotionSnapshot: {
      id: 'opening-dum-biryani-b2g1',
      name: 'Grand Opening: Buy 2 Get 1 Free Chicken Dum Biryani',
      eligibleItemId: 10,
      eligibleItemName: 'Chicken Dum Biryani',
      paidQuantity: paidQty,
      freeQuantity: freeQty,
      totalQuantity: paidQty + freeQty,
      unitPrice,
      promoDiscount,
    },
  };
}
