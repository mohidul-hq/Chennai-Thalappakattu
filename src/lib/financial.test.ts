import { describe, expect, it } from 'vitest';
import { calculateBill, rupeesToPaise, validatePaymentSplit } from './financial';

describe('integer-paise financial calculations', () => {
  it('calculates inclusive 5 percent GST', () => {
    const bill = calculateBill({ menuTotalPaise: rupeesToPaise(105) });
    expect(bill.taxableBasePaise).toBe(10000);
    expect(bill.taxPaise).toBe(500);
    expect(bill.grandTotalPaise).toBe(10500);
  });

  it('applies discount before GST and packing', () => {
    const bill = calculateBill({
      menuTotalPaise: 60000,
      discountPaise: 10000,
      isTakeaway: true,
      packingFeeEnabled: true,
    });
    expect(bill.netMenuPaise).toBe(50000);
    expect(bill.packingChargePaise).toBe(0);
    expect(bill.taxPaise).toBe(2381);
  });

  it('calculates takeaway packing at 5 percent', () => {
    const bill = calculateBill({
      menuTotalPaise: 60000,
      isTakeaway: true,
      packingFeeEnabled: true,
    });
    expect(bill.packingChargePaise).toBe(3000);
  });

  it('rejects split payments that do not match the grand total', () => {
    expect(validatePaymentSplit(10000, {
      cashPaise: 4000,
      upiPaise: 6000,
      cardPaise: 0,
    })).toBe(true);
    expect(validatePaymentSplit(10000, {
      cashPaise: 4000,
      upiPaise: 5000,
      cardPaise: 0,
    })).toBe(false);
  });
});
