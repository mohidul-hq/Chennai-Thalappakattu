import assert from 'node:assert/strict';

console.log('--- Testing KOT Free Promotional Item Normalization & Customer-Only Auto-Print Rules ---');

// 1. KOT Free Item Normalization Logic (reproducing PrinterService logic)
function resolveKotItems(items) {
  const rawKotItems = Array.isArray(items) ? [...items] : [];
  const hasPromoFreeItem = rawKotItems.some(
    (it) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')
  );

  if (!hasPromoFreeItem) {
    const paidBiryaniQty = rawKotItems
      .filter(
        (it) =>
          !it.isPromoFree &&
          !String(it.name || '').includes('(FREE PROMO)') &&
          (Number(it.id) === 10 || String(it.name || '').trim().toLowerCase() === 'chicken dum biryani')
      )
      .reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
    const freeBiryaniQty = Math.floor(paidBiryaniQty / 2);

    if (freeBiryaniQty > 0) {
      rawKotItems.push({
        id: 10,
        name: 'Chicken Dum Biryani (FREE PROMO)',
        price: 0,
        quantity: freeBiryaniQty,
        dietary: 'Non-Veg',
        kitchen: 'Normal',
        isPromoFree: true,
        notes: 'Grand Opening Offer: Buy 2 Get 1 Free',
      });
    }
  }

  return rawKotItems;
}

// Test 1: Single biryani -> no free promo item
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', quantity: 1, price: 199 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 1);
  assert.equal(resolved.some(i => i.isPromoFree), false);
  console.log('✓ Test 1 Passed: 1 Biryani does not trigger free promo item on KOT');
}

// Test 2: Two biryanis -> 1 free promo item automatically added to KOT
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2, price: 199 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2);
  const promo = resolved.find(i => i.isPromoFree);
  assert.ok(promo, 'Promo item must exist');
  assert.equal(promo.quantity, 1);
  assert.equal(promo.name, 'Chicken Dum Biryani (FREE PROMO)');
  assert.equal(promo.notes, 'Grand Opening Offer: Buy 2 Get 1 Free');
  console.log('✓ Test 2 Passed: 2 Biryanis automatically get 1 Free Promo Biryani on KOT');
}

// Test 3: Four biryanis -> 2 free promo items
{
  const items = [{ id: 10, name: 'Chicken Dum Biryani', quantity: 4, price: 199 }];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2);
  const promo = resolved.find(i => i.isPromoFree);
  assert.equal(promo.quantity, 2);
  console.log('✓ Test 3 Passed: 4 Biryanis automatically get 2 Free Promo Biryanis on KOT');
}

// Test 4: Already has promo item -> no duplicate added
{
  const items = [
    { id: 10, name: 'Chicken Dum Biryani', quantity: 2, price: 199 },
    { id: 10, name: 'Chicken Dum Biryani (FREE PROMO)', quantity: 1, price: 0, isPromoFree: true, notes: 'Grand Opening Offer: Buy 2 Get 1 Free' }
  ];
  const resolved = resolveKotItems(items);
  assert.equal(resolved.length, 2, 'Should not add duplicate promo item');
  console.log('✓ Test 4 Passed: Pre-existing free promo item not duplicated');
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

// Test 5: POS orders created by cashier must NEVER be auto-printed
{
  const posOrder1 = { id: 'ORD-101', isPosOrder: true, source: 'pos', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(posOrder1), false, 'POS order must NOT be eligible for background auto-print');

  const adminOrder = { id: 'ORD-102', source: 'admin', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(adminOrder), false, 'Admin order must NOT be eligible for background auto-print');
  console.log('✓ Test 5 Passed: Cashier POS and Admin orders are strictly excluded from background auto-print');
}

// Test 6: Customer orders placed via UI/QR must be eligible for background auto-print
{
  const customerOrder1 = { id: 'ORD-201', isCustomerOrder: true, source: 'customer', deviceId: 'dev-abc', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(customerOrder1), true, 'Customer UI order must be eligible');

  const qrOrder = { id: 'ORD-202', source: 'qr', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(qrOrder), true, 'QR order must be eligible');

  const onlineOrder = { id: 'ORD-203', source: 'online', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(onlineOrder), true, 'Online order must be eligible');

  const deviceOrder = { id: 'ORD-204', deviceId: 'dev-xyz', items: [{ id: 10, name: 'Chicken Dum Biryani', quantity: 2 }] };
  assert.equal(isAutoPrintEligibleCustomerOrder(deviceOrder), true, 'Device order must be eligible');
  console.log('✓ Test 6 Passed: Customer orders (UI, QR, Online, Device) are eligible for auto-print');
}

// Test 7: Auto-print execution simulation with settings ON/OFF
{
  function simulateAutoPrint(order, settings) {
    const isKotAuto = Boolean(settings.autoPrintKot);
    const isBillAuto = Boolean(settings.autoPrintFrontDesk);

    const eligible = isAutoPrintEligibleCustomerOrder(order);
    if (!eligible) {
      return { autoKotFired: false, autoBillFired: false, reason: 'Not an eligible customer order (Cashier/Admin manual)' };
    }

    return {
      autoKotFired: isKotAuto,
      autoBillFired: isBillAuto,
      reason: 'Customer order evaluated with settings'
    };
  }

  // Case A: Customer order with Auto KOT ON, Auto Bill ON
  const resA = simulateAutoPrint(
    { id: 'CUST-1', isCustomerOrder: true, source: 'customer' },
    { autoPrintKot: true, autoPrintFrontDesk: true }
  );
  assert.equal(resA.autoKotFired, true);
  assert.equal(resA.autoBillFired, true);

  // Case B: Customer order with Auto KOT OFF, Auto Bill OFF
  const resB = simulateAutoPrint(
    { id: 'CUST-2', isCustomerOrder: true, source: 'customer' },
    { autoPrintKot: false, autoPrintFrontDesk: false }
  );
  assert.equal(resB.autoKotFired, false);
  assert.equal(resB.autoBillFired, false);

  // Case C: Cashier POS order with Auto KOT ON and Auto Bill ON
  // Cashier clicked "Print KOT Only" on POS
  const resC = simulateAutoPrint(
    { id: 'POS-1', isPosOrder: true, source: 'pos' },
    { autoPrintKot: true, autoPrintFrontDesk: true }
  );
  assert.equal(resC.autoKotFired, false, 'POS order must NOT trigger background auto KOT');
  assert.equal(resC.autoBillFired, false, 'POS order must NOT trigger background auto Bill');
  console.log('✓ Test 7 Passed: Auto KOT and Bill work strictly for customer orders, zero interference with POS cashier actions');
}

console.log('\nAll 7 KOT & Auto-Print Unit Tests Passed Successfully!');
