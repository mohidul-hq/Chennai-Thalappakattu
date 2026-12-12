export type PaymentSplit = {
  cashPaise: number;
  upiPaise: number;
  cardPaise: number;
};

export type BillCalculationInput = {
  menuTotalPaise: number;
  discountPaise?: number;
  packingChargePaise?: number;
  roundOffPaise?: number;
  taxRatePercent?: number;
  taxExempt?: boolean;
  isTakeaway?: boolean;
  packingFeeEnabled?: boolean;
};

export type BillCalculation = {
  menuTotalPaise: number;
  discountPaise: number;
  netMenuPaise: number;
  taxableBasePaise: number;
  taxPaise: number;
  packingChargePaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
};

export function rupeesToPaise(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function paiseToRupees(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value / 100;
}

export function calculateBill(input: BillCalculationInput): BillCalculation {
  const menuTotalPaise = Math.max(0, Math.round(input.menuTotalPaise));
  const discountPaise = Math.min(menuTotalPaise, Math.max(0, Math.round(input.discountPaise ?? 0)));
  const netMenuPaise = Math.max(0, menuTotalPaise - discountPaise);
  const taxRatePercent = input.taxRatePercent ?? 5;
  const taxExempt = input.taxExempt === true || taxRatePercent <= 0;

  let taxableBasePaise = netMenuPaise;
  let taxPaise = 0;
  if (!taxExempt) {
    taxableBasePaise = Math.round(netMenuPaise * 100 / (100 + taxRatePercent));
    taxPaise = netMenuPaise - taxableBasePaise;
  }

  let packingChargePaise = Math.max(0, Math.round(input.packingChargePaise ?? 0));
  if (input.isTakeaway && input.packingFeeEnabled && netMenuPaise > 50000) {
    if (input.packingChargePaise === undefined) {
      packingChargePaise = Math.round(netMenuPaise * 5 / 100);
    }
  } else {
    packingChargePaise = 0;
  }

  const roundOffPaise = Math.round(input.roundOffPaise ?? 0);
  const grandTotalPaise = Math.max(0, netMenuPaise + packingChargePaise + roundOffPaise);

  return {
    menuTotalPaise,
    discountPaise,
    netMenuPaise,
    taxableBasePaise,
    taxPaise,
    packingChargePaise,
    roundOffPaise,
    grandTotalPaise,
  };
}

export function validatePaymentSplit(
  grandTotalPaise: number,
  split: PaymentSplit,
): boolean {
  const cashPaise = Math.max(0, Math.round(split.cashPaise));
  const upiPaise = Math.max(0, Math.round(split.upiPaise));
  const cardPaise = Math.max(0, Math.round(split.cardPaise));
  return cashPaise + upiPaise + cardPaise === grandTotalPaise;
}
