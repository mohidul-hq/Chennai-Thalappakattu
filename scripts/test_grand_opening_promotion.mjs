import { calculateOpeningOffer, isDumBiryani, isChicken65Biryani } from '../src/lib/promotion.ts';

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  } else {
    console.log(`✅ PASS: ${message}`);
  }
}

console.log('=== GRAND OPENING PROMOTION VERIFICATION SUITE (DUM & 65 BIRYANI) ===\n');

// Test 1: 1 Paid Dum Biryani -> 0 Free
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 0, '1 Chicken Dum Biryani yields 0 free plates (customer pays ₹180, gets 1)');
}

// Test 2: 1 Paid Chicken 65 Biryani -> 0 Free
{
  const items = [{ id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 1 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 0, '1 Chicken 65 Biryani yields 0 free plates (customer pays ₹200, gets 1)');
}

// Test 3: CRITICAL REQUIREMENT - 1 Dum Biryani + 1 Chicken 65 Biryani -> 0 Free (NO OFFER FOR 1+1 MIX)
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 1 },
  ];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 0, '1 Dum + 1 65 Biryani yields 0 free plates (dishes do NOT mix to satisfy Buy 2 requirement)');
}

// Test 4: 2 Paid Dum Biryani -> 1 Free Dum Biryani (Total 3 plates)
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 2 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1, '2 Chicken Dum Biryani yields 1 free item row');
  assert(res.freeItems[0].id === 10, 'Free item ID is 10 (Dum Biryani)');
  assert(res.freeItems[0].name === 'Chicken Dum Biryani (FREE PROMO)', 'Free item name matches Chicken Dum Biryani (FREE PROMO)');
  assert(res.freeItems[0].quantity === 1, 'Free quantity is exactly 1 plate');
  assert(res.freeItems[0].price === 0, 'Free item price is ₹0');
  assert(res.freeItems[0].isPromoFree === true, 'Free item isPromoFree flag is true');
  assert(res.promotionSnapshot.paidQuantity === 2, 'Snapshot paidQuantity is 2');
  assert(res.promotionSnapshot.freeQuantity === 1, 'Snapshot freeQuantity is 1');
  assert(res.promotionSnapshot.totalQuantity === 3, 'Snapshot totalQuantity is 3 (2 paid + 1 free, customer pays ₹360)');
  assert(res.promotionSnapshot.promoDiscount === 180, 'Snapshot promoDiscount is ₹180');
}

// Test 5: 2 Paid Chicken 65 Biryani -> 1 Free Chicken 65 Biryani (Total 3 plates)
{
  const items = [{ id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 2 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1, '2 Chicken 65 Biryani yields 1 free item row');
  assert(res.freeItems[0].id === 11, 'Free item ID is 11 (Chicken 65 Biryani)');
  assert(res.freeItems[0].name === 'Chicken 65 Biryani (FREE PROMO)', 'Free item name matches Chicken 65 Biryani (FREE PROMO)');
  assert(res.freeItems[0].quantity === 1, 'Free quantity is exactly 1 plate');
  assert(res.freeItems[0].price === 0, 'Free item price is ₹0');
  assert(res.promotionSnapshot.paidQuantity === 2, 'Snapshot paidQuantity is 2');
  assert(res.promotionSnapshot.freeQuantity === 1, 'Snapshot freeQuantity is 1');
  assert(res.promotionSnapshot.promoDiscount === 200, 'Snapshot promoDiscount is ₹200 (200 catalog price)');
}

// Test 6: 2 Dum Biryani + 1 Chicken 65 Biryani -> 1 Free Dum Biryani ONLY
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 2 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 1 },
  ];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1, '2 Dum + 1 65 yields exactly 1 free item');
  assert(res.freeItems[0].id === 10, 'Free item is Dum Biryani');
  assert(res.freeItems[0].quantity === 1, 'Free Dum Biryani quantity is 1');
  assert(res.promotionSnapshot.freeQuantity === 1, 'Snapshot freeQuantity is 1');
  assert(res.promotionSnapshot.promoDiscount === 180, 'Snapshot promoDiscount is ₹180');
}

// Test 7: 1 Dum Biryani + 2 Chicken 65 Biryani -> 1 Free Chicken 65 Biryani ONLY
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 2 },
  ];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1, '1 Dum + 2 65 yields exactly 1 free item');
  assert(res.freeItems[0].id === 11, 'Free item is Chicken 65 Biryani');
  assert(res.freeItems[0].quantity === 1, 'Free 65 Biryani quantity is 1');
  assert(res.promotionSnapshot.promoDiscount === 200, 'Snapshot promoDiscount is ₹200');
}

// Test 8: 2 Dum Biryani + 2 Chicken 65 Biryani -> 1 Free Dum Biryani AND 1 Free Chicken 65 Biryani
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 2 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 2 },
  ];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 2, '2 Dum + 2 65 yields 2 free item rows (one of each)');
  const freeDum = res.freeItems.find(it => it.id === 10);
  const free65 = res.freeItems.find(it => it.id === 11);
  assert(freeDum && freeDum.quantity === 1, 'Exactly 1 Free Dum Biryani');
  assert(free65 && free65.quantity === 1, 'Exactly 1 Free Chicken 65 Biryani');
  assert(res.promotionSnapshot.paidQuantity === 4, 'Snapshot paidQuantity is 4 (2+2)');
  assert(res.promotionSnapshot.freeQuantity === 2, 'Snapshot freeQuantity is 2 (1+1)');
  assert(res.promotionSnapshot.promoDiscount === 380, 'Snapshot promoDiscount is ₹380 (180+200)');
  assert(res.promotionSnapshot.items.length === 2, 'Snapshot items breakdown has 2 entries');
}

// Test 9: 4 Dum Biryani + 2 Chicken 65 Biryani -> 2 Free Dum Biryani + 1 Free Chicken 65 Biryani
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 4 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 2 },
  ];
  const res = calculateOpeningOffer(items, true);
  const freeDum = res.freeItems.find(it => it.id === 10);
  const free65 = res.freeItems.find(it => it.id === 11);
  assert(freeDum.quantity === 2, '4 Dum Biryani gives 2 free plates');
  assert(free65.quantity === 1, '2 Chicken 65 Biryani gives 1 free plate');
  assert(res.promotionSnapshot.freeQuantity === 3, 'Total free quantity is 3');
  assert(res.promotionSnapshot.promoDiscount === 560, 'Total discount is ₹560 (2*180 + 1*200)');
}

// Test 10: Party packs excluded - "Chicken 65 Biryani (3 Persons)" does NOT get free items
{
  const items = [
    { id: 268, name: 'Chicken 65 Biryani (3 Persons)', price: 550, quantity: 2 },
    { id: 269, name: 'Chicken 65 Biryani (5 Persons)', price: 850, quantity: 2 },
  ];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 0, 'Party packs (3 Persons, 5 Persons) are strictly excluded from B2G1 offer');
}

// Test 11: Tamper Protection - Malicious client injecting fake promo items
{
  const maliciousItems = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 1 },
    { id: 10, name: 'Chicken Dum Biryani (FREE PROMO)', price: 0, quantity: 10, isPromoFree: true },
    { id: 11, name: 'Chicken 65 Biryani (FREE PROMO)', price: 0, quantity: 10, isPromoFree: true },
  ];
  const res = calculateOpeningOffer(maliciousItems, true);
  assert(res.freeItems.length === 0, 'Tampered free items stripped: 1 Dum + 1 65 legitimate paid biryani yields 0 free plates');
}

// Test 12: Offer disabled in Settings
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 4 },
    { id: 11, name: 'Chicken 65 Biryani', price: 200, quantity: 4 },
  ];
  const res = calculateOpeningOffer(items, false);
  assert(res.freeItems.length === 0, 'When offer is disabled (false), 0 free plates are generated');
}

console.log('\n======================================================');
console.log('🎉 ALL 12 PROMOTION VERIFICATION TESTS PASSED!');
console.log('======================================================');
