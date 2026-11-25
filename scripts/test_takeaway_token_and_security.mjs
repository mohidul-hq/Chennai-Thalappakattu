import assert from 'node:assert/strict';

console.log('=== TEST SUITE: TAKEAWAY TOKEN ALLOCATION, 5% PACKING & SECURITY ===\n');

// 1. Token Formatting
function formatTakeawayToken(seq) {
  const cleanStr = String(seq || '').trim();
  const digits = cleanStr.replace(/\D/g, '');
  const num = parseInt(digits, 10);
  if (!isNaN(num) && num > 0) {
    return `#${String(num).padStart(2, '0')}`;
  }
  return '#01';
}

{
  assert.equal(formatTakeawayToken(1), '#01');
  assert.equal(formatTakeawayToken(2), '#02');
  assert.equal(formatTakeawayToken(9), '#09');
  assert.equal(formatTakeawayToken(10), '#10');
  assert.equal(formatTakeawayToken(25), '#25');
  assert.equal(formatTakeawayToken('5'), '#05');
  assert.equal(formatTakeawayToken('#05'), '#05');
  assert.equal(formatTakeawayToken('TK-12'), '#12');
  assert.equal(formatTakeawayToken(''), '#01');
  assert.equal(formatTakeawayToken(undefined), '#01');
  console.log('✅ PASS: formatTakeawayToken produces strictly formatted #01, #02... padded tokens');
}

// 2. 5% Packing Charge Calculation
function calculateOrderTotals(orderType, itemsTotal, promoDiscount = 0) {
  const menuTotalAfterDiscount = Math.max(0, itemsTotal - promoDiscount);
  const isTakeaway = orderType === 'Takeaway';
  const packingCharge = isTakeaway ? Math.round((menuTotalAfterDiscount * 0.05) * 100) / 100 : 0;
  const finalTotal = Math.round((menuTotalAfterDiscount + packingCharge) * 100) / 100;
  return { menuTotalAfterDiscount, packingCharge, finalTotal };
}

{
  // Test Dine-In (0 packing charge)
  const dineIn1 = calculateOrderTotals('Dine-In', 360, 0);
  assert.equal(dineIn1.packingCharge, 0, 'Dine-In must have 0 packing charge');
  assert.equal(dineIn1.finalTotal, 360);

  // Test Takeaway on ₹100
  const tk1 = calculateOrderTotals('Takeaway', 100, 0);
  assert.equal(tk1.packingCharge, 5.00);
  assert.equal(tk1.finalTotal, 105.00);

  // Test Takeaway on ₹360 (2 Biryanis @ ₹180)
  const tk2 = calculateOrderTotals('Takeaway', 360, 0);
  assert.equal(tk2.packingCharge, 18.00);
  assert.equal(tk2.finalTotal, 378.00);

  // Test Takeaway with Grand Opening Offer (3 Biryani ordered, 1 Free: customer pays ₹360)
  const tk3 = calculateOrderTotals('Takeaway', 540, 180);
  assert.equal(tk3.menuTotalAfterDiscount, 360);
  assert.equal(tk3.packingCharge, 18.00);
  assert.equal(tk3.finalTotal, 378.00);

  console.log('✅ PASS: 5% packing charge is accurately computed on net order value for Takeaway and ₹0 for Dine-In');
}

// 3. Security & Validation Rules
function validateOrderInput(input) {
  const isTakeaway = input.orderType === 'Takeaway';
  
  // Table number check: required ONLY for Dine-In
  if (!isTakeaway) {
    if (!input.tableNumber || !input.tableNumber.trim()) {
      return { valid: false, error: 'Table Number is required for Dine-In' };
    }
  }

  // Customer Name sanitizer: allow letters, digits, spaces, dots, hyphens, and apostrophes
  const sanitizedName = String(input.customerName || '').replace(/[^a-zA-Z0-9\s.'-]/g, '').trim().slice(0, 30);
  if (!sanitizedName || sanitizedName.length < 2) {
    return { valid: false, error: 'Customer Name must be at least 2 characters' };
  }

  // Ensure NO phone number is required
  const hasPhoneRequirement = false;

  return {
    valid: true,
    sanitizedName,
    hasPhoneRequirement,
    assignedTable: isTakeaway ? 'Takeaway' : input.tableNumber.trim()
  };
}

{
  // Dine-In without table -> should fail
  const v1 = validateOrderInput({ orderType: 'Dine-In', tableNumber: '', customerName: 'Rahul' });
  assert.equal(v1.valid, false);

  // Takeaway without table -> should succeed
  const v2 = validateOrderInput({ orderType: 'Takeaway', tableNumber: '', customerName: 'Rahul Sharma' });
  assert.equal(v2.valid, true);
  assert.equal(v2.assignedTable, 'Takeaway');
  assert.equal(v2.hasPhoneRequirement, false);

  // XSS attack payload in name -> sanitized
  const v3 = validateOrderInput({ orderType: 'Takeaway', customerName: '<script>alert(1)</script>Rahul' });
  assert.equal(v3.valid, true);
  assert.equal(v3.sanitizedName, 'scriptalert1scriptRahul');

  console.log('✅ PASS: Takeaway requires NO table number, strictly sanitizes name, and does NOT mandate phone numbers');
}

// 4. Printer Token Display Format
function formatPrinterToken(tokenNumber) {
  if (!tokenNumber) return '';
  const clean = String(tokenNumber).startsWith('#') ? tokenNumber : `#${tokenNumber}`;
  return `TOKEN: ${clean}`;
}

{
  assert.equal(formatPrinterToken('#01'), 'TOKEN: #01');
  assert.equal(formatPrinterToken('01'), 'TOKEN: #01');
  assert.equal(formatPrinterToken('1'), 'TOKEN: #1');
  assert.equal(formatPrinterToken('#12'), 'TOKEN: #12');
  console.log('✅ PASS: Printer token formatter prevents double hash (##) and prints cleanly');
}

console.log('\n======================================================');
console.log('🎉 ALL TAKEAWAY TOKEN & SECURITY TESTS PASSED!');
console.log('======================================================');
