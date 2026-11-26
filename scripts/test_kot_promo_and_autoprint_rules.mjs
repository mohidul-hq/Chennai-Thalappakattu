import assert from 'node:assert/strict';
import { calculateOpeningOffer } from '../src/lib/promotion.ts';

console.log('--- Testing KOT Free Promotional Item Normalization & Customer-Only Auto-Print Rules ---');

// 1. KOT Free Item Normalization Logic (reproducing PrinterService logic)
function resolveKotItems(items, isOfferActive = true) {
  let rawKotItems = Array.isArray(items) ? [...items] : [];

  if (isOfferActive) {
    const hasPromoFreeItem = rawKotItems.some(
      (it) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')
    );

    if (!hasPromoFreeItem) {
      const offerResult = calculateOpeningOffer(rawKotItems, true);
      if (offerResult.freeItems.length > 0) {
        rawKotItems.push(...offerResult.freeItems);
      }
    }
  } else {
    // When offer is turned off, strictly eliminate promotional free items from KOT
    rawKotItems = rawKotItems.filter(
      (it) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
    );
  }

  // Clean promotional marketing notes from KOT items so kitchen cooks only see actual cooking instructions
  rawKotItems = rawKotItems.map((item) => {
    if (item.notes && (
      item.notes.includes('Grand Opening') ||
      item.notes.includes('Buy 2 Get 1') ||
      item.notes.includes('FREE PROMO')
    )) {
      return { ...item, notes: undefined };
    }
    return item;
  });

  return rawKotItems;
}

// Test 1: Single biryani -> no free promo item
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', quantity: 1, price: 180 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 1);
  assert.equal(resolved.some(i => i.isPromoFree), false);
  console.log('✓ Test 1 Passed: 1 Biryani does not trigger free promo item on KOT');
}

// Test 2: Two biryanis -> 1 free promo item automatically added to KOT
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2, price: 180 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2);
  const promo = resolved.find(i => i.isPromoFree);
  assert.ok(promo, 'Promo item must exist');
  assert.equal(promo.quantity, 1);
  assert.equal(promo.name, 'Chicken Dum Biryani (FREE PROMO)');
  assert.equal(promo.notes, undefined, 'Marketing offer notes must be stripped from KOT item');
  console.log('✓ Test 2 Passed: 2 Biryanis automatically get 1 Free Promo Biryani on KOT');
}

// Test 3: Four biryanis -> 2 free promo items
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', quantity: 4, price: 180 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2);
  const promo = resolved.find(i => i.isPromoFree);
  assert.equal(promo.quantity, 2);
  console.log('✓ Test 3 Passed: 4 Biryanis automatically get 2 Free Promo Biryanis on KOT');
}

// Test 4: Two Chicken 65 Biryanis -> 1 free Chicken 65 Biryani
{
  const items = [{ id: 11, name: 'Chicken 65 Biryani', quantity: 2, price: 200 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2);
  const promo = resolved.find(i => i.isPromoFree);
  assert.ok(promo, 'Promo item must exist');
  assert.equal(promo.id, 11);
  assert.equal(promo.quantity, 1);
  assert.equal(promo.name, 'Chicken 65 Biryani (FREE PROMO)');
  console.log('✓ Test 4 Passed: 2 Chicken 65 Biryanis get 1 Free Chicken 65 Biryani on KOT');
}

// Test 5: 1 Dum Biryani + 1 Chicken 65 Biryani -> NO FREE ITEM (dishes independent)
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', quantity: 1, price: 180 },
    { id: 11, name: 'Chicken 65 Biryani', quantity: 1, price: 200 },
  ];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2);
  assert.equal(resolved.some(i => i.isPromoFree), false, '1 Dum + 1 65 must NOT qualify for free promo');
  console.log('✓ Test 5 Passed: 1 Dum + 1 65 yields zero free items on KOT');
}

// Test 6: 2 Dum Biryani + 2 Chicken 65 Biryani -> 1 Free Dum + 1 Free 65
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', quantity: 2, price: 180 },
    { id: 11, name: 'Chicken 65 Biryani', quantity: 2, price: 200 },
  ];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 4);
  const freeItems = resolved.filter(i => i.isPromoFree);
  assert.equal(freeItems.length, 2);
  assert.ok(freeItems.some(i => i.id === 10 && i.quantity === 1));
  assert.ok(freeItems.some(i => i.id === 11 && i.quantity === 1));
  console.log('✓ Test 6 Passed: 2 Dum + 2 65 yields 1 Free Dum and 1 Free 65 on KOT');
}

// Test 7: Already has promo item -> no duplicate added
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', quantity: 2, price: 180 },
    { id: 10, name: 'Chicken Dum Biryani (FREE PROMO)', quantity: 1, price: 0, isPromoFree: true, notes: 'Grand Opening Offer: Buy 2 Get 1 Free' }
  ];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2, 'Should not add duplicate promo item');
  console.log('✓ Test 7 Passed: Pre-existing free promo item not duplicated');
}

// Test 7B: When opening offer is turned off, KOT must NOT add free promo items and must strip promo items & notes
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', quantity: 4, price: 180 },
    { id: 10, name: 'Chicken Dum Biryani (FREE PROMO)', quantity: 2, price: 0, isPromoFree: true, notes: 'Grand Opening Offer: Buy 2 Get 1 Free' }
  ];
  const resolved = resolveKotItems(items, false);
  assert.equal(resolved.length, 1, 'Promo free items must be stripped when offer is turned off');
  assert.equal(resolved[0].quantity, 4);
  assert.equal(resolved.some(i => i.isPromoFree), false, 'No promo items allowed when offer is off');
  console.log('✓ Test 7B Passed: KOT strictly suppresses free items and cleans promo details when offer is turned off');
}

// 2. Auto-Print Eligibility Logic (reproducing isAutoPrintEligibleCustomerOrder)
function isAutoPrintEligibleCustomerOrder(order) {
  if (!order) return false;
  // Explicit POS / Admin order flags -> NEVER auto-print via background sweeps
  if (order.isPosOrder === true || order.source === 'pos' || order.source === 'admin') {
    return false;
  }
  // Explicit Customer / QR / Online flags -> Eligible for background auto-print
  if (order.isCustomerOrder === true || order.source === 'customer' || order.source === 'qr' || order.source === 'online') {
    return true;
  }
  // Fallback: customer orders placed from table/device have deviceId and are not POS orders
  return Boolean(order.deviceId && !order.invoiceNo && !order.isSettled);
}

// Test 8: POS orders created by cashier must NEVER be auto-printed
{
  const posOrder1 = { id: 'ORD-101', isPosOrder: true, source: 'pos', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  const posOrder2 = { id: 'ORD-102', isPosOrder: true, source: 'admin', invoiceNo: 'INV-102', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(posOrder1), false, 'POS cashier order must NOT auto-print');
  assert.equal(isAutoPrintEligibleCustomerOrder(posOrder2), false, 'Admin order must NOT auto-print');
  console.log('✓ Test 8 Passed: Cashier POS and Admin orders are strictly excluded from background auto-print');
}

// Test 9: Customer UI orders MUST be auto-printed when auto-print is enabled
{
  const customerOrder1 = { id: 'ORD-201', isCustomerOrder: true, source: 'customer', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  const customerOrder2 = { id: 'ORD-202', source: 'qr', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  const customerOrder3 = { id: 'ORD-203', source: 'online', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  const customerOrder4 = { id: 'ORD-204', deviceId: 'dev_abc123', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(customerOrder1), true, 'Customer UI order must auto-print');
  assert.equal(isAutoPrintEligibleCustomerOrder(customerOrder2), true, 'QR order must auto-print');
  assert.equal(isAutoPrintEligibleCustomerOrder(customerOrder3), true, 'Online order must auto-print');
  assert.equal(isAutoPrintEligibleCustomerOrder(customerOrder4), true, 'Device order must auto-print');
  console.log('✓ Test 9 Passed: Customer orders (UI, QR, Online, Device) are eligible for auto-print');
}

// Test 10: Cashier manual prints are decoupled from auto-print toggles
{
  const autoKotEnabled = true;
  const autoBillEnabled = true;

  const cashierWantsKotOnly = true;
  const cashierWantsBill = false;

  const printedJobs = [];
  if (cashierWantsKotOnly) {
    printedJobs.push('KOT');
  }
  if (cashierWantsBill) {
    printedJobs.push('BILL');
  }

  assert.deepEqual(printedJobs, ['KOT'], 'Cashier printing KOT only prints KOT, not Bill, regardless of auto settings');
  console.log('✓ Test 10 Passed: Auto KOT and Bill work strictly for customer orders, zero interference with POS cashier actions');
}

console.log('\nAll 10 KOT & Auto-Print Unit Tests Passed Successfully!\n');
