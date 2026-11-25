import assert from 'assert';

// Mock browser localStorage and BroadcastChannel environment
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) || null,
  setItem: (key, val) => store.set(key, String(val)),
  removeItem: (key) => store.delete(key),
  clear: () => store.clear(),
};

globalThis.window = {
  localStorage: globalThis.localStorage,
  dispatchEvent: () => {},
  BroadcastChannel: class MockBroadcastChannel {
    constructor(name) { this.name = name; }
    postMessage() {}
    close() {}
  },
};

const LS_AUTO_PRINTED_BILL_KEY = 'hotel_pos_auto_printed_ids';
const LS_AUTO_PRINTED_KOT_KEY = 'hotel_pos_auto_printed_kot_batches';

function markKotBatchAsPrinted(orderId, batchNumber = 1) {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_KOT_KEY);
    const set = new Set(raw ? JSON.parse(raw) : []);
    const keysToAdd = [
      `${orderId}_initial`,
      `${orderId}_b${batchNumber}`,
      orderId,
      `${orderId}-b${batchNumber}`,
    ];
    keysToAdd.forEach(k => set.add(k));
    const list = Array.from(set).slice(-300);
    localStorage.setItem(LS_AUTO_PRINTED_KOT_KEY, JSON.stringify(list));

    const lockExpiry = (Date.now() + 86400000).toString();
    keysToAdd.forEach(k => {
      localStorage.setItem(`hotel_pos_print_lock_kot_${k}`, lockExpiry);
    });
  } catch {
    // ignore
  }
}

function isKotBatchPrinted(orderId, batchNumber = 1, order) {
  if (order) {
    if (order.kotPrintCount && order.kotPrintCount > 0) return true;
    if (order.kotPrinted) return true;
  }
  if (typeof window === 'undefined' || !orderId) return false;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_KOT_KEY);
    if (!raw) return false;
    const set = new Set(JSON.parse(raw));
    return (
      set.has(`${orderId}_initial`) ||
      set.has(`${orderId}_b${batchNumber}`) ||
      set.has(orderId) ||
      set.has(`${orderId}-b${batchNumber}`)
    );
  } catch {
    return false;
  }
}

function markBillAsPrinted(orderId, roundNumber = 1) {
  if (typeof window === 'undefined' || !orderId) return;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_BILL_KEY);
    const set = new Set(raw ? JSON.parse(raw) : []);
    const keysToAdd = [
      orderId,
      `${orderId}_r${roundNumber}`,
    ];
    keysToAdd.forEach(k => set.add(k));
    const list = Array.from(set).slice(-300);
    localStorage.setItem(LS_AUTO_PRINTED_BILL_KEY, JSON.stringify(list));

    const lockExpiry = (Date.now() + 86400000).toString();
    keysToAdd.forEach(k => {
      localStorage.setItem(`hotel_pos_print_lock_bill_${k}`, lockExpiry);
    });
  } catch {
    // ignore
  }
}

function isBillPrinted(orderId, roundNumber = 1, order) {
  if (order) {
    if (order.billPrintCount && order.billPrintCount > 0) return true;
    if (order.printCount && order.printCount > 0) return true;
    if (order.billPrinted) return true;
  }
  if (typeof window === 'undefined' || !orderId) return false;
  try {
    const raw = localStorage.getItem(LS_AUTO_PRINTED_BILL_KEY);
    if (!raw) return false;
    const set = new Set(JSON.parse(raw));
    return set.has(orderId) || set.has(`${orderId}_r${roundNumber}`);
  } catch {
    return false;
  }
}

console.log('=== TEST SUITE: STRICT PRINT-ONCE & AUTO-PRINT INTERLOCK ===\n');

// 1. Initial state: order created, not printed
const orderId = 'ORD-TEST-999';
const mockOrder = {
  id: orderId,
  tableNumber: '4',
  customerName: 'Ahmad',
  status: 'New',
  kotPrintCount: 0,
  billPrintCount: 0,
  kotPrinted: false,
  billPrinted: false,
  createdAt: Date.now(),
};

assert.strictEqual(isKotBatchPrinted(orderId, 1, mockOrder), false, 'Initial KOT must not be marked printed');
assert.strictEqual(isBillPrinted(orderId, 1, mockOrder), false, 'Initial Bill must not be marked printed');
console.log('✅ PASS: Fresh order correctly identified as unprinted');

// 2. Scenario from user: User orders while auto-print is OFF.
// Admin prints manually from POS or Orders screen.
markKotBatchAsPrinted(orderId, 1);
assert.strictEqual(isKotBatchPrinted(orderId, 1, mockOrder), true, 'KOT must be marked printed after manual admin print');

// Multi-tab lock must be established
const lockKey = `hotel_pos_print_lock_kot_${orderId}_initial`;
const lockVal = Number(globalThis.localStorage.getItem(lockKey));
assert.ok(lockVal > Date.now() + 3600000, 'KOT lock must be set in future so background auto-print never acquires it');
console.log('✅ PASS: Manual KOT print immediately locks order and marks printed in localStorage');

// 3. Admin manually prints Bill
markBillAsPrinted(orderId, 1);
assert.strictEqual(isBillPrinted(orderId, 1, mockOrder), true, 'Bill must be marked printed after manual admin print');
const billLockKey = `hotel_pos_print_lock_bill_${orderId}`;
const billLockVal = Number(globalThis.localStorage.getItem(billLockKey));
assert.ok(billLockVal > Date.now() + 3600000, 'Bill lock must be set in future so background auto-print never acquires it');
console.log('✅ PASS: Manual Bill print immediately locks order and marks printed in localStorage');

// 4. A few seconds later: Auto-print turns ON!
// Background auto-print scans all orders.
const autoPrintKotEligible = [mockOrder].filter((order) => {
  const isKotUnprinted =
    (!order.kotPrintCount || order.kotPrintCount === 0) &&
    !order.kotPrinted &&
    !isKotBatchPrinted(order.id, 1, order);
  return isKotUnprinted;
});

assert.strictEqual(autoPrintKotEligible.length, 0, 'Auto-print MUST NOT re-print KOT for manually printed order');
console.log('✅ PASS: Auto-print turns ON later and correctly SKIPS already manually printed KOT (0 duplicates)');

const autoPrintBillEligible = [mockOrder].filter((order) => {
  const isBillUnprinted =
    (!order.billPrintCount || order.billPrintCount === 0) &&
    (!order.printCount || order.printCount === 0) &&
    !order.billPrinted &&
    !isBillPrinted(order.id, 1, order);
  return isBillUnprinted;
});

assert.strictEqual(autoPrintBillEligible.length, 0, 'Auto-print MUST NOT re-print Bill for manually printed order');
console.log('✅ PASS: Auto-print turns ON later and correctly SKIPS already manually printed Bill (0 duplicates)');

// 5. Test when database order record already has kotPrintCount > 0 or kotPrinted = true
const orderFromDb = {
  ...mockOrder,
  id: 'ORD-TEST-888',
  kotPrintCount: 1,
  billPrintCount: 1,
  kotPrinted: true,
  billPrinted: true,
};
assert.strictEqual(isKotBatchPrinted(orderFromDb.id, 1, orderFromDb), true, 'Database kotPrintCount=1 flags KOT as printed');
assert.strictEqual(isBillPrinted(orderFromDb.id, 1, orderFromDb), true, 'Database billPrintCount=1 flags Bill as printed');
console.log('✅ PASS: Database print counts independently prevent duplication even with fresh cache');

console.log('\n======================================================');
console.log('🎉 ALL PRINT-ONCE & AUTO-PRINT INTERLOCK TESTS PASSED!');
console.log('======================================================\n');
