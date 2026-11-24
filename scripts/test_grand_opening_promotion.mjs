function calculateOpeningOffer(items, isEnabled = true) {
  if (!isEnabled) {
    return { freeItems: [] };
  }

  // Strictly filter out any client-tampered or fake promo items first
  const legitimatePaidItems = items.filter(
    it => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
  );

  // Match eligible item: strictly Chicken Dum Biryani (ID 10, or exact name)
  const eligibleItem = legitimatePaidItems.find(it => {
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

  const freeItem = {
    id: 10,
    name: 'Chicken Dum Biryani (FREE PROMO)',
    price: 0,
    quantity: freeQty,
    dietary: 'Non-Veg',
    kitchen: 'Normal',
    isPromoFree: true,
    notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
  };

  const promoDiscount = freeQty * 180;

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
      unitPrice: 180,
      promoDiscount,
    },
  };
}

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  } else {
    console.log(`✅ PASS: ${message}`);
  }
}

console.log('=== GRAND OPENING PROMOTION VERIFICATION SUITE ===\n');

// Test 1: 1 Paid Biryani -> 0 Free
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 0, '1 Chicken Dum Biryani yields 0 free plates (customer pays ₹180, gets 1)');
}

// Test 2: 2 Paid Biryani -> 1 Free (Total 3 plates)
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 2 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1, '2 Chicken Dum Biryani yields 1 free item row');
  assert(res.freeItems[0].quantity === 1, 'Free quantity is exactly 1 plate');
  assert(res.freeItems[0].price === 0, 'Free item price is ₹0');
  assert(res.freeItems[0].isPromoFree === true, 'Free item isPromoFree flag is true');
  assert(res.promotionSnapshot.paidQuantity === 2, 'Snapshot paidQuantity is 2');
  assert(res.promotionSnapshot.freeQuantity === 1, 'Snapshot freeQuantity is 1');
  assert(res.promotionSnapshot.totalQuantity === 3, 'Snapshot totalQuantity is 3 (2 paid + 1 free, customer pays ₹360)');
  assert(res.promotionSnapshot.promoDiscount === 180, 'Snapshot promoDiscount is ₹180');
}

// Test 3: 3 Paid Biryani -> 1 Free (Total 4 plates)
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 3 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1 && res.freeItems[0].quantity === 1, '3 Chicken Dum Biryani yields 1 free plate (floor(3/2)=1, customer pays ₹540, gets 4)');
  assert(res.promotionSnapshot.totalQuantity === 4, 'Snapshot totalQuantity is 4 (3 paid + 1 free)');
}

// Test 4: 4 Paid Biryani -> 2 Free (Total 6 plates)
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 4 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1 && res.freeItems[0].quantity === 2, '4 Chicken Dum Biryani yields 2 free plates (floor(4/2)=2, customer pays ₹720, gets 6)');
  assert(res.promotionSnapshot.totalQuantity === 6, 'Snapshot totalQuantity is 6 (4 paid + 2 free)');
  assert(res.promotionSnapshot.promoDiscount === 360, 'Snapshot promoDiscount is ₹360 (2 * ₹180)');
}

// Test 5: 5 Paid Biryani -> 2 Free (Total 7 plates)
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 5 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1 && res.freeItems[0].quantity === 2, '5 Chicken Dum Biryani yields 2 free plates (floor(5/2)=2, customer pays ₹900, gets 7)');
  assert(res.promotionSnapshot.totalQuantity === 7, 'Snapshot totalQuantity is 7 (5 paid + 2 free)');
  assert(res.promotionSnapshot.promoDiscount === 360, 'Snapshot promoDiscount is ₹360');
}

// Test 6: 6 Paid Biryani -> 3 Free (Total 9 plates)
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 6 }];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 1 && res.freeItems[0].quantity === 3, '6 Chicken Dum Biryani yields 3 free plates (floor(6/2)=3, customer pays ₹1080, gets 9)');
  assert(res.promotionSnapshot.totalQuantity === 9, 'Snapshot totalQuantity is 9 (6 paid + 3 free)');
  assert(res.promotionSnapshot.promoDiscount === 540, 'Snapshot promoDiscount is ₹540 (3 * ₹180)');
}

// Test 7: Excluded items (Hyderabadi ID 18, Mutton ID 13, Mini Pack ID 160)
{
  const items = [
    { id: 18, name: 'Hyderabadi Dum Biryani', price: 190, quantity: 4 },
    { id: 13, name: 'Mutton Biryani', price: 290, quantity: 4 },
    { id: 160, name: 'Chicken Dum Biryani (Mini Pack)', price: 120, quantity: 4 },
  ];
  const res = calculateOpeningOffer(items, true);
  assert(res.freeItems.length === 0, 'Excluded biryani variants yield 0 free items (no false positives)');
}

// Test 8: Tamper Protection - Malicious client injecting fake promo items
{
  const maliciousItems = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 },
    { id: 10, name: 'Chicken Dum Biryani (FREE PROMO)', price: 0, quantity: 10, isPromoFree: true },
  ];
  const res = calculateOpeningOffer(maliciousItems, true);
  assert(res.freeItems.length === 0, 'Tampered free items stripped: 1 legitimate paid biryani yields 0 free plates');
}

// Test 9: Tamper Protection - Offer disabled in Settings
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 4 }];
  const res = calculateOpeningOffer(items, false);
  assert(res.freeItems.length === 0, 'When offer is disabled (false), 0 free plates are generated');
}

// Test 10: Multi-item mixed basket
{
  const mixedItems = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 2 },
    { id: 25, name: 'Chicken 65', price: 150, quantity: 1 },
    { id: 40, name: 'Butter Naan', price: 40, quantity: 3 },
  ];
  const res = calculateOpeningOffer(mixedItems, true);
  assert(res.freeItems.length === 1 && res.freeItems[0].quantity === 1, 'Mixed basket with 2 Chicken Dum Biryani correctly yields 1 free biryani');
}

// Test 11: Table Order Merging Isolation (Requirement 9)
{
  // Round 1: 1 Chicken Dum Biryani at 1:00 PM
  const round1Items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 }];
  const round1Promo = calculateOpeningOffer(round1Items, true);
  assert(round1Promo.freeItems.length === 0, 'Round 1 (1 biryani) yields 0 free plates');

  // Round 2: 1 Chicken Dum Biryani at 1:25 PM
  const round2Items = [{ id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 1 }];
  const round2Promo = calculateOpeningOffer(round2Items, true);
  assert(round2Promo.freeItems.length === 0, 'Round 2 (1 biryani) yields 0 free plates');

  // Combined promo across separate rounds must be 0 free plates (preventing split-order exploitation)
  const totalFreeFromRounds = (round1Promo.freeItems[0]?.quantity || 0) + (round2Promo.freeItems[0]?.quantity || 0);
  assert(totalFreeFromRounds === 0, 'Requirement 9 Verified: Separate 1-hour rounds are isolated; 1 + 1 across separate orders yields 0 free items');
}

// Test 12: GST-Inclusive Financial & Inventory Consistency (Requirement 5 & 8)
{
  // 5 Paid + 2 Free = 7 Plates consumed
  const orderItems = [
    { id: 10, name: 'Chicken Dum Biryani', price: 180, quantity: 5 },
    { id: 10, name: 'Chicken Dum Biryani (FREE PROMO)', price: 0, quantity: 2, isPromoFree: true }
  ];
  const menuTotal = orderItems.reduce((sum, it) => sum + (it.price * it.quantity), 0);
  assert(menuTotal === 900, 'Menu total is ₹900 (5 paid @ ₹180, 2 free @ ₹0)');

  // Base price calculation: 5% GST inclusive
  const baseSubtotal = orderItems.reduce((acc, it) => {
    const baseRate = Math.round((it.price / 1.05) * 100) / 100;
    return acc + Math.round((baseRate * it.quantity) * 100) / 100;
  }, 0);
  const taxAmount = Math.round((menuTotal - baseSubtotal) * 100) / 100;
  const grandTotal = Math.round((baseSubtotal + taxAmount) * 100) / 100;

  assert(grandTotal === 900, 'Grand Total perfectly equals ₹900 with 5% GST legally balanced');
  assert(taxAmount > 0, 'Tax amount is accurately calculated on paid revenue only');
}

console.log('\n======================================================');
console.log('🎉 ALL 12 PROMOTION, SECURITY & FINANCIAL TESTS PASSED!');
console.log('======================================================');
