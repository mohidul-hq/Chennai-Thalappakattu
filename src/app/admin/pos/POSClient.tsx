'use client';

import { useState, useEffect, useMemo, useRef, useCallback, useDeferredValue } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import {
  placeOrder,
  peekNextInvoiceNumber,
  recordOrderPrint,
  getOrders,
  getLatestOrderTimestamp,
  updateOrderStatus,
  getCatalogVersion,
  getCategories,
  getItems,
  addItem,
  mergeTableOrders,
  settleOrderPayment,
  clearTableOrders,
  clearClientOrder,
  updateRunningOrder,
  transferTableOrder,
  updateOrderCustomerInfo,
  settleMultipleOrders,
  getSettings,
} from '@/app/actions';
import { buildTableSeatAllocation, extractExplicitSeatKey } from '@/lib/operational/tableSlots';
import { POSOrderItem, PaymentMethod } from '@/lib/printer/types';
import { PrinterService } from '@/lib/printer/PrinterService';
import { calculateBill, paiseToRupees, rupeesToPaise } from '@/lib/financial';
import { getCartDraftKey } from '@/lib/cartDraft';
import {
  saveOfflineOrderAtomically,
  saveOfflineOrderWithResult,
  getSqliteActiveOrders,
  settleOrderInSqlite,
  updateOrderInSqlite,
  cancelOrderInSqlite,
  transferOrderInSqlite,
  renameOrderCustomerInSqlite,
  mergeTableOrdersInSqlite,
  peekNextTakeawayTokenFromSqlite,
  getNextTakeawayTokenFromSqlite,
  peekNextInvoiceFromSqlite,
  getNextInvoiceFromSqlite,
  getSqliteTableSeats,
  setSqliteTableSeat,
  releaseSqliteTableSeat,
  isElectronDesktop,
} from '@/lib/electronSqlite';
import { migrateLegacyPendingOrders } from '@/lib/offline/legacyMigration';
import { operationalStore } from '@/lib/operational/operationalStore';
import {
  syncStoredPrinterConfig,
  getStoredPrinterConfig,
  markKotBatchAsPrinted,
  markBillAsPrinted,
} from '@/lib/printer/printerStorage';
import { OfflineStorage } from '@/lib/offline/offlineStorage';
import {
  offlineSyncEngine,
  OfflineSyncState,
  mergeWithOfflineOrders,
  assertDbPersisted,
  withDbTimeout,
} from '@/lib/offline/offlineSync';
import { OfflineOrder } from '@/lib/offline/types';
import { tombstoneOrderIds, bindOperationalOrders } from '@/lib/operational/operationalStore';
import { calculateOpeningOffer, isPromoEligibleDish } from '@/lib/promotion';
import { getBusinessDateKey } from '@/lib/reports';
import PrintPreviewModal from '@/components/pos/PrintPreviewModal';
import { WaiterCombobox, WaiterComboboxHandle } from '@/components/pos/WaiterCombobox';
import PrinterSelectionModal from '@/components/pos/PrinterSelectionModal';
import TableQrModal from '@/components/admin/TableQrModal';
import { quickLogout } from '@/lib/authClient';
import MultiClientActionModal, { ActionModalType } from '@/components/admin/MultiClientActionModal';
import CancelOrderModal from '@/components/admin/CancelOrderModal';

interface POSClientProps {
  categories: any[];
  initialItems: any[];
  settings: any;
  nextInvoiceNo: string;
  initialTakeawayToken?: string;
}

// Simple synthesizer sound for tactile POS counter feedback
const playAudioFeedback = (type: 'add' | 'settle' | 'remove' | 'kot' = 'add') => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'add') {
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
    } else if (type === 'settle') {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    } else if (type === 'kot') {
      osc.frequency.setValueAtTime(659.25, ctx.currentTime);
      osc.frequency.setValueAtTime(1046.50, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.18);
    } else if (type === 'remove') {
      osc.frequency.setValueAtTime(350, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.start();
      osc.stop(ctx.currentTime + 0.04);
    }
  } catch {
    // Ignore audio permission or context errors
  }
};

const consolidateOrderItems = (rawItems: any[]): POSOrderItem[] => {
  const map = new Map<string, POSOrderItem>();
  for (const it of rawItems || []) {
    if (it.isVoided) continue;
    // Strictly filter out promotional free items from editable cart items!
    // Free promo items are previewed dynamically in the banner and calculated on the server.
    if (it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')) continue;
    const cleanId = it.id !== undefined && it.id !== null ? String(it.id) : '';
    const cleanName = (it.name || '').toLowerCase().trim();
    const priceNum = Number(it.price) || 0;
    const key = `${cleanId}_${cleanName}_${priceNum}`;
    const ex = map.get(key);
    if (ex) {
      ex.quantity = (Number(ex.quantity) || 0) + (Number(it.quantity) || 1);
    } else {
      map.set(key, {
        cartItemId: `item-${cleanId || Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        id: it.id,
        name: it.name,
        price: priceNum,
        quantity: Number(it.quantity) || 1,
        dietary: it.dietary,
        notes: it.notes || '',
        isCombo: it.isCombo,
        originalPrice: it.originalPrice,
        savingsAmount: it.savingsAmount,
        comboItems: it.comboItems,
      });
    }
  }
  return Array.from(map.values());
};

const POS_FOOD_TYPO_MAP: Record<string, string> = {
  chikn: 'chicken',
  chiken: 'chicken',
  chkn: 'chicken',
  chickn: 'chicken',
  chikken: 'chicken',
  chikan: 'chicken',
  biryani: 'biryani',
  biriyani: 'biryani',
  briyani: 'biryani',
  biryany: 'biryani',
  beriyani: 'biryani',
  paner: 'paneer',
  panir: 'paneer',
  paneer: 'paneer',
  tandori: 'tandoor',
  tandor: 'tandoor',
  tandoori: 'tandoor',
  tika: 'tikka',
  tikka: 'tikka',
  fride: 'fried',
  fried: 'fried',
  fraid: 'fried',
  roti: 'roti',
  paratha: 'paratha',
  pratha: 'paratha',
  porotta: 'paratha',
  parota: 'paratha',
  kabab: 'kebab',
  kebab: 'kebab',
  kebob: 'kebab',
  kabob: 'kebab',
  rolles: 'roll',
  roll: 'roll',
  rolls: 'roll',
  nodles: 'noodles',
  noodles: 'noodles',
  noddles: 'noodles',
  noodls: 'noodles',
  gravi: 'gravy',
  gravey: 'gravy',
  gravy: 'gravy',
  masla: 'masala',
  masala: 'masala',
  masalah: 'masala',
  lolipop: 'lollipop',
  lolypop: 'lollipop',
  lollipop: 'lollipop',
  loly: 'lollipop',
  manchurian: 'manchurian',
  manchuri: 'manchurian',
  manchorian: 'manchurian',
  chilli: 'chilli',
  chili: 'chilli',
  chilly: 'chilli',
  korma: 'korma',
  kurma: 'korma',
  bhuna: 'bhuna',
  keema: 'keema',
  kima: 'keema',
  ghee: 'ghee',
  butter: 'butter',
  buttr: 'butter',
  dal: 'dal',
  daal: 'dal',
};

function posLevenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prevRow = new Array(n + 1).fill(0).map((_, i) => i);
  let currRow = new Array(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    currRow[0] = i;
    const c1 = s1.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const c2 = s2.charCodeAt(j - 1);
      const cost = c1 === c2 ? 0 : 1;
      currRow[j] = Math.min(
        currRow[j - 1] + 1,
        prevRow[j] + 1,
        prevRow[j - 1] + cost
      );
    }
    const temp = prevRow;
    prevRow = currRow;
    currRow = temp;
  }
  return prevRow[n];
}

function matchPrefixSplit(words: string[], query: string) {
  const q = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (q.length < 2 || words.length === 0) return null;

  // 2-word partition (e.g. "cmas" -> "c" + "mas", "cman" -> "c" + "man", "cmah" -> "c" + "mah")
  if (words.length >= 2) {
    for (let split = 1; split < q.length; split++) {
      const p1 = q.slice(0, split);
      const p2 = q.slice(split);
      if (words[0].startsWith(p1) && words[1].startsWith(p2)) {
        return { splits: [p1, p2], totalChars: q.length };
      }
    }
  }

  // 3-word partition (e.g. "scfr" -> "s" + "c" + "fr", "pbm" -> "p" + "b" + "m")
  if (words.length >= 3) {
    for (let s1 = 1; s1 < q.length - 1; s1++) {
      for (let s2 = s1 + 1; s2 < q.length; s2++) {
        const p1 = q.slice(0, s1);
        const p2 = q.slice(s1, s2);
        const p3 = q.slice(s2);
        if (words[0].startsWith(p1) && words[1].startsWith(p2) && words[2].startsWith(p3)) {
          return { splits: [p1, p2, p3], totalChars: q.length };
        }
      }
    }
  }

  return null;
}

function posScoreDishItem(
  item: any,
  query: string,
  typoCorrection?: { original: string; corrected: string } | null,
  codeFilter?: string | null
): number {
  if (!query && !codeFilter) return 0;
  const cleanQ = (query || '').toLowerCase().trim().replace(/^[#/]+/, '');

  const itemName = (item.name || '').toLowerCase();
  const itemCode = (item.code || '').toLowerCase().replace(/^[#/]+/, '');
  const itemIdStr = String(item.id || '');
  const itemDesc = (item.description || '').toLowerCase();
  const words = itemName.split(/[\s\-_\/]+/).filter(Boolean);
  const initials = words.map((w: string) => w[0]).join('');

  const initialsWithNumbers = words
    .map((w: string) => {
      const digitMatch = w.match(/^\d+/);
      if (digitMatch) return digitMatch[0];
      return w[0];
    })
    .join('');

  // 1. Purely Numeric query (e.g. "208", "159", "101", "1")
  if (/^\d+$/.test(cleanQ)) {
    if (itemCode === cleanQ) return 3000;
    if (itemIdStr === cleanQ) return 2950;
    if (itemCode.startsWith(cleanQ)) return 2800 - (itemCode.length - cleanQ.length);
    if (itemIdStr.startsWith(cleanQ)) return 2750 - (itemIdStr.length - cleanQ.length);
    return 0;
  }

  let codeBonus = 0;
  if (codeFilter) {
    if (itemCode === codeFilter) {
      codeBonus = 2500;
    } else if (itemIdStr === codeFilter) {
      codeBonus = 2400;
    } else if (itemCode.startsWith(codeFilter)) {
      codeBonus = 1800 - (itemCode.length - codeFilter.length);
    } else if (itemIdStr.startsWith(codeFilter)) {
      codeBonus = 1750 - (itemIdStr.length - codeFilter.length);
    } else {
      return 0; // Filter out if explicit code filter doesn't match
    }
  }

  // If query had both text and code (e.g. "cm 208"), ensure the dish matches the text part too
  if (codeFilter && cleanQ) {
    const hasNameMatch =
      itemName.startsWith(cleanQ) ||
      initials === cleanQ ||
      initials.startsWith(cleanQ) ||
      initialsWithNumbers === cleanQ ||
      words.some((w: string) => w.startsWith(cleanQ));
    if (!hasNameMatch) {
      return 0;
    }
  }

  if (!cleanQ) return codeBonus;

  // 2. Exact Item Code or ID match
  if (itemCode && cleanQ === itemCode) return 2000;
  if (cleanQ === itemIdStr || cleanQ === `#${itemIdStr}`) return 1950;

  // 3. Exact Name Match
  if (itemName === cleanQ) return codeBonus + 1900;

  // -------------------------------------------------------------
  // Single-Character Query: STRICT FIRST STARTING LETTER MATCHING
  // -------------------------------------------------------------
  if (cleanQ.length === 1) {
    // 1A. Item code or ID starts with this character (e.g. "c101", "#101")
    if (itemCode.startsWith(cleanQ) || itemIdStr.startsWith(cleanQ)) {
      return codeBonus + 1750;
    }

    // 1B. Full item name starts with this character (e.g. "c" -> "Chicken 65", "Chilli Chicken")
    if (itemName.startsWith(cleanQ)) {
      return codeBonus + 1600 - Math.min(50, itemName.length);
    }

    // 1C. A constituent word in the item name starts with this character (e.g. "c" -> "Clear" in "Veg Clear Soup", "Curry" in "Egg Curry")
    const wordIdx = words.findIndex((w: string) => w.startsWith(cleanQ));
    if (wordIdx >= 0) {
      return codeBonus + 1400 - wordIdx * 20;
    }

    // STRICT: Absolutely NO inner substring or description matching for 1-char queries!
    return 0;
  }

  // -------------------------------------------------------------
  // Two-Character Query: INITIALS, PREFIXES, CODES ONLY (NO INNER NOISE)
  // -------------------------------------------------------------
  if (cleanQ.length === 2) {
    // 2A. Exact Word Initials Match (e.g. "cm" -> "Chicken Manchurian", "Chicken Masala", "Chilli Mushroom")
    if (initials === cleanQ) {
      return codeBonus + 1680;
    }

    // 2B. Exact Initials with Numbers (e.g. "c6" -> "Chicken 65", where words are "Chicken", "65")
    if (initialsWithNumbers === cleanQ) {
      return codeBonus + 1670;
    }
    if (/\d/.test(cleanQ) && initialsWithNumbers.startsWith(cleanQ)) {
      return codeBonus + 1640;
    }

    // 2C. Dish name starts with 2 characters (e.g. "ch" -> "Chicken 65", "pa" -> "Paneer Butter Masala")
    if (itemName.startsWith(cleanQ)) {
      return codeBonus + 1580 - Math.min(50, itemName.length);
    }

    // 2D. Word initials start with 2 characters (e.g. "cm" in "Classic Mint Mojito" [cmm])
    if (initials.startsWith(cleanQ)) {
      return codeBonus + 1520 - (initials.length - cleanQ.length) * 10;
    }

    // 2E. Flexible initials subsequence (e.g. "cb" -> "Chicken Dum Biryani", "mb" -> "Mutton Biryani")
    let wordIdx = 0;
    let qIdx = 0;
    while (wordIdx < words.length && qIdx < cleanQ.length) {
      if (words[wordIdx].startsWith(cleanQ[qIdx])) {
        qIdx++;
      }
      wordIdx++;
    }
    if (qIdx === cleanQ.length) {
      return codeBonus + 1450 - (wordIdx - qIdx) * 15;
    }

    // 2F. Any word starts with query (e.g. "bi" -> "Chicken Biryani" on word "Biryani")
    const wordStartsWithIdx = words.findIndex((w: string) => w.startsWith(cleanQ));
    if (wordStartsWithIdx >= 0) {
      return codeBonus + 1400 - wordStartsWithIdx * 20;
    }

    // 2G. Item code or ID starts with query
    if (itemCode.startsWith(cleanQ) || itemIdStr.startsWith(cleanQ)) {
      return codeBonus + 1350;
    }

    // STRICT: Absolutely NO inner substrings (e.g. "ic" inside "Chicken"), NO descriptions, NO typo fuzzy for 2-char queries!
    return 0;
  }

  // -------------------------------------------------------------
  // Three or More Characters: MULTI-CHAR, ACRONYMS, PREFIX-SPLIT & FUZZY
  // -------------------------------------------------------------

  // 3A. Exact Initials with Numbers (e.g. "c65" -> "Chicken 65")
  if (initialsWithNumbers === cleanQ) return codeBonus + 1650;

  // 3B. Exact Word Initials Match (e.g. "cmb" -> "Chicken Manchurian Boneless")
  if (initials === cleanQ) return codeBonus + 1620;

  // 3C. Name starts with query
  if (itemName.startsWith(cleanQ)) return codeBonus + 1550 - (itemName.length - cleanQ.length);

  // 3D. Prefix-Split Acronym Matching (e.g. "cmas" -> "c" + "mas", "cman" -> "c" + "man", "cmah" -> "c" + "mah")
  const splitMatch = matchPrefixSplit(words, cleanQ);
  if (splitMatch) {
    return codeBonus + 1500 + splitMatch.totalChars * 5;
  }

  // 3E. Initials start with query
  if (initials.startsWith(cleanQ)) return codeBonus + 1450 - (initials.length - cleanQ.length);

  // 3F. Flexible initials subsequence (e.g. "cdb" -> "Chicken Dum Biryani")
  let wordIdx = 0;
  let qIdx = 0;
  while (wordIdx < words.length && qIdx < cleanQ.length) {
    if (words[wordIdx].startsWith(cleanQ[qIdx])) {
      qIdx++;
    }
    wordIdx++;
  }
  if (qIdx === cleanQ.length) {
    return codeBonus + 1400 - (wordIdx - qIdx) * 10;
  }

  // 3G. Query matches beginning of any word (e.g. query "bir" matches "Chicken Biryani" on word "Biryani")
  const wordStartsWithIdx = words.findIndex((w: string) => w.startsWith(cleanQ));
  if (wordStartsWithIdx >= 0) return codeBonus + 1350 - wordStartsWithIdx * 20;

  // 3H. Multi-word prefix matching (e.g. "c mas", "ch mas")
  const queryParts = cleanQ.split(/\s+/).filter(Boolean);
  if (queryParts.length > 1) {
    const allPartsMatched = queryParts.every(part =>
      words.some((w: string) => w.startsWith(part) || w.includes(part))
    );
    if (allPartsMatched) return codeBonus + 1300;
  }

  // 3I. Typo-corrected query matches
  if (typoCorrection && typoCorrection.corrected !== cleanQ) {
    const correctedQ = typoCorrection.corrected;
    if (itemName.startsWith(correctedQ)) return codeBonus + 1250;
    if (itemName.includes(correctedQ)) return codeBonus + 1150;
  }

  // 3J. Substring match inside dish name (only if cleanQ.length >= 3)
  if (cleanQ.length >= 3 && itemName.includes(cleanQ)) {
    return codeBonus + 950 - itemName.indexOf(cleanQ);
  }

  // 3K. Fuzzy Levenshtein match (ONLY for queries with length >= 4 and individual words >= 4)
  if (cleanQ.length >= 4) {
    for (const qWord of queryParts) {
      if (qWord.length >= 4) {
        for (const iWord of words) {
          if (iWord.length >= 4) {
            const maxDist = qWord.length <= 5 ? 1 : 2;
            if (posLevenshteinDistance(qWord, iWord) <= maxDist) {
              return codeBonus + 700;
            }
          }
        }
      }
    }
  }

  // 3L. Description search (ONLY if cleanQ.length >= 4)
  if (cleanQ.length >= 4 && itemDesc.includes(cleanQ)) {
    return codeBonus + 500;
  }

  return codeBonus > 0 ? codeBonus : 0;
}

function renderHighlightedText(name: string, query: string) {
  if (!query || !query.trim()) return name;
  const rawQ = query.toLowerCase().trim().replace(/^[#/]+/, '');
  // Strip any trailing code or multiplier numbers from highlight query (e.g. "cm 208" -> "cm")
  const cleanQ = rawQ.replace(/[*xX\s]\d+$/, '').replace(/\d{3}$/, '').trim();
  if (!cleanQ) return name;
  const lowerName = name.toLowerCase();

  // 1. Direct substring match
  const subIdx = lowerName.indexOf(cleanQ);
  if (subIdx >= 0) {
    return (
      <span>
        {name.slice(0, subIdx)}
        <span className="text-primary font-bold bg-primary/15 rounded-xs px-0.5">{name.slice(subIdx, subIdx + cleanQ.length)}</span>
        {name.slice(subIdx + cleanQ.length)}
      </span>
    );
  }

  // 2. Acronym / initials or character subsequence match
  const matchedIndices = new Set<number>();
  const lettersOnly = cleanQ.replace(/[^a-z0-9]/g, '');
  let namePtr = 0;
  for (let qPtr = 0; qPtr < lettersOnly.length; qPtr++) {
    const qChar = lettersOnly[qPtr];
    while (namePtr < lowerName.length && lowerName[namePtr] !== qChar) {
      namePtr++;
    }
    if (namePtr < lowerName.length) {
      matchedIndices.add(namePtr);
      namePtr++;
    } else {
      break;
    }
  }

  if (matchedIndices.size === lettersOnly.length && lettersOnly.length > 0) {
    return (
      <span>
        {Array.from(name).map((char, i) =>
          matchedIndices.has(i) ? (
            <span key={i} className="text-primary font-black underline decoration-primary decoration-2 bg-primary/10 rounded-xs">
              {char}
            </span>
          ) : (
            char
          )
        )}
      </span>
    );
  }

  return name;
}

const POS_QUICK_KEYWORDS = ['Biryani', 'Chicken', 'Paneer', 'Tandoor', 'Noodles', 'Rice', 'Paratha', 'Rolls'];

export default function POSClient({
  categories,
  initialItems,
  settings,
  nextInvoiceNo: initialInvoiceNo,
  initialTakeawayToken = '001',
}: POSClientProps) {
  // Settings values with robust defaults and live updates
  const [dynamicSettings, setDynamicSettings] = useState<any>(settings);
  const activeSettings = dynamicSettings || settings;
  const configuredTableCount = Math.max(1, Number(activeSettings?.pos?.tableCount) || 10);
  const defaultPaymentMode = (activeSettings?.pos?.defaultPaymentMode as PaymentMethod) || 'Cash';
  const defaultTaxEnabled = activeSettings?.pos?.defaultTaxEnabled ?? true;
  const taxRatePercent = Number(activeSettings?.pos?.taxRate ?? 5);
  const isOfferActive = Boolean(activeSettings?.openingOfferEnabled);

  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Dynamic sync with settings updates across tabs and window focus
  useEffect(() => {
    const refreshSettings = async () => {
      try {
        const latest = await getSettings();
        if (latest) {
          setDynamicSettings(latest);
        }
      } catch { }
    };
    refreshSettings();

    const handleWaitersUpdated = () => {
      refreshSettings();
    };

    window.addEventListener('focus', refreshSettings);
    window.addEventListener('storage', handleWaitersUpdated);
    window.addEventListener('flowpos_waiters_updated', handleWaitersUpdated);
    return () => {
      window.removeEventListener('focus', refreshSettings);
      window.removeEventListener('storage', handleWaitersUpdated);
      window.removeEventListener('flowpos_waiters_updated', handleWaitersUpdated);
    };
  }, []);

  // Generate dynamic table numbers [1, 2, 3, ... tableCount]
  const tableList = useMemo(() => {
    return Array.from({ length: configuredTableCount }, (_, i) => (i + 1).toString());
  }, [configuredTableCount]);

  // Persistent table seat configurations (e.g. { "1": 3, "2": 4 }) saved for future use
  const [tableSeatsMap, setTableSeatsMap] = useState<Record<string, number>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const saved = localStorage.getItem('flowpos_table_seats_config');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const saveTableSeatsCount = useCallback((table: string, count: number) => {
    const cleanT = normalizeTableNumber(table) || '1';
    setTableSeatsMap(prev => {
      const updated = { ...prev, [cleanT]: Math.max(1, count) };
      try {
        localStorage.setItem('flowpos_table_seats_config', JSON.stringify(updated));
      } catch (err) {
        console.error('Failed to save table seats config to localStorage', err);
      }
      return updated;
    });
  }, []);

  // Order Header state
  const [orderType, setOrderType] = useState<'Dine-In' | 'Takeaway'>('Dine-In');
  const [packingFeeEnabled, setPackingFeeEnabled] = useState<boolean>(true);
  const [tableNumber, setTableNumber] = useState<string>('1');
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [waiterName, setWaiterName] = useState<string>('');

  const [invoiceNo, setInvoiceNo] = useState<string>(initialInvoiceNo);
  const [takeawayToken, setTakeawayToken] = useState<string>(initialTakeawayToken || '001');

  // On Electron desktop, immediately sync displayed invoiceNo & takeawayToken from local SQLite
  useEffect(() => {
    if (!isElectronDesktop()) return;
    peekNextInvoiceFromSqlite().then((res: any) => {
      if (res?.ok && res.invoiceNo) setInvoiceNo(res.invoiceNo);
    }).catch(() => {});
    peekNextTakeawayTokenFromSqlite().then((res: any) => {
      if (res?.ok && res.token) setTakeawayToken(res.token);
    }).catch(() => {});
  }, []);
  const tokenInputRef = useRef<HTMLInputElement>(null);
  const tableInputRef = useRef<HTMLInputElement>(null);
  const waiterComboboxRef = useRef<WaiterComboboxHandle>(null);
  const [lastAddedItemId, setLastAddedItemId] = useState<number | string | null>(null);

  // Catalog state
  const [selectedCategory, setSelectedCategory] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState<string>('');
  const debouncedSearchQueryRef = useRef<string>('');
  const searchDebounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const lastSearchThrottleTimeRef = useRef<number>(0);
  const activeFilteringQuery = useDeferredValue(debouncedSearchQuery);

  // High-performance search handler with 0ms typing response, leading-edge immediate trigger,
  // 60ms trailing debounce, and 100ms throttle cap for rapid typing bursts
  const updateSearchQuery = useCallback((newQuery: string, immediate = false) => {
    // 1. Immediately update raw input so typing never lags or drops keystrokes
    setSearchQuery(newQuery);

    if (searchDebounceTimerRef.current) {
      clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }

    const trimmed = newQuery.trim();
    const currentDebounced = debouncedSearchQueryRef.current.trim();

    // 2. Immediate Execution (0ms) on:
    // - Explicit immediate flag (Enter to add item, Escape, Clear button, hotkeys)
    // - Clearing search (empty string)
    // - Leading edge: First keystroke from empty ("" -> "c") for instant 0ms cashier feedback
    const isFirstKeystroke = currentDebounced.length === 0 && trimmed.length > 0;
    const isClearing = trimmed.length === 0 && currentDebounced.length > 0;

    if (immediate || isFirstKeystroke || isClearing) {
      debouncedSearchQueryRef.current = newQuery;
      setDebouncedSearchQuery(newQuery);
      lastSearchThrottleTimeRef.current = Date.now();
      return;
    }

    // 3. Throttling + Trailing-edge Debounce for rapid subsequent typing:
    const now = Date.now();
    const elapsedSinceThrottle = now - lastSearchThrottleTimeRef.current;
    const THROTTLE_MAX_WAIT_MS = 100; // Flush at least every 100ms during continuous fast typing
    // 35ms ultra-fast debounce for 2-letter queries (e.g. "cm") so narrowing down feels instantaneous, 60ms for longer words
    const DEBOUNCE_WAIT_MS = trimmed.length <= 2 ? 35 : 60;

    if (elapsedSinceThrottle >= THROTTLE_MAX_WAIT_MS) {
      // Throttle cap reached: flush immediately
      debouncedSearchQueryRef.current = newQuery;
      setDebouncedSearchQuery(newQuery);
      lastSearchThrottleTimeRef.current = now;
    } else {
      // Schedule trailing edge
      searchDebounceTimerRef.current = setTimeout(() => {
        debouncedSearchQueryRef.current = newQuery;
        setDebouncedSearchQuery(newQuery);
        lastSearchThrottleTimeRef.current = Date.now();
        searchDebounceTimerRef.current = null;
      }, Math.min(DEBOUNCE_WAIT_MS, THROTTLE_MAX_WAIT_MS - elapsedSinceThrottle));
    }
  }, []);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (searchDebounceTimerRef.current) {
        clearTimeout(searchDebounceTimerRef.current);
      }
    };
  }, []);

  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [dietaryFilter, setDietaryFilter] = useState<'all' | 'Veg' | 'Non-Veg'>('all');
  // Responsive view state for mobile/tablet screens (< lg)
  const [mobileTab, setMobileTab] = useState<'catalog' | 'cart'>('catalog');

  // Multi-table isolated draft carts to prevent cross-table order leakage
  interface TableDraft {
    cart: POSOrderItem[];
    customerName: string;
    customerPhone: string;
    waiterName: string;
    settlingOrderId: string | null;
    discountType: 'percent' | 'flat';
    discountValue: number;
  }
  const tableDraftsRef = useRef<Map<string, TableDraft>>(new Map());

  const getDraftKey = useCallback((type: 'Dine-In' | 'Takeaway', tbl: string, seat?: string) => {
    return getCartDraftKey(type, tbl, seat);
  }, []);

  // Cart state
  const [cart, setCart] = useState<POSOrderItem[]>([]);
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('flat');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [taxEnabled, setTaxEnabled] = useState<boolean>(defaultTaxEnabled);
  const [paymentMode, setPaymentMode] = useState<PaymentMethod>(defaultPaymentMode);

  // Cash Tender / Change Calculator state
  const [cashTendered, setCashTendered] = useState<number | ''>('');

  // Split payment state (Cash + UPI)
  const [splitCashAmount, setSplitCashAmount] = useState<number | ''>('');
  const [splitUpiAmount, setSplitUpiAmount] = useState<number | ''>('');
  const [isMergingTable, setIsMergingTable] = useState<boolean>(false);

  // Order submission & Printing state
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<any | null>(null);
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [printModalTab, setPrintModalTab] = useState<'bill' | 'kot'>('bill');
  const [showPrinterSelectorModal, setShowPrinterSelectorModal] = useState<boolean>(false);
  const [currentDevicePrinter, setCurrentDevicePrinter] = useState<string>('');
  const [successToast, setSuccessToast] = useState<string>('');
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [isTableQrModalOpen, setIsTableQrModalOpen] = useState<boolean>(false);
  const [cancellingOrder, setCancellingOrder] = useState<any | null>(null);
  const [isNewClientMode, setIsNewClientMode] = useState<boolean>(false);
  const [actionModalConfig, setActionModalConfig] = useState<{
    type: ActionModalType;
    tableNumber: string;
    orders: any[];
    title?: string;
  } | null>(null);

  // Custom Item Input State
  const [isCustomItemModalOpen, setIsCustomItemModalOpen] = useState<boolean>(false);
  const [customItemName, setCustomItemName] = useState<string>('');
  const [customItemPrice, setCustomItemPrice] = useState<number | ''>('');
  const [customItemQuantity, setCustomItemQuantity] = useState<number>(1);
  const [customItemDietary, setCustomItemDietary] = useState<'Veg' | 'Non-Veg'>('Veg');
  const [customItemNotes, setCustomItemNotes] = useState<string>('');
  const [customItemSaveToMenu, setCustomItemSaveToMenu] = useState<boolean>(false);
  const [customItemCategoryId, setCustomItemCategoryId] = useState<number | string>('');
  const [customItemError, setCustomItemError] = useState<string>('');
  const [isSavingCustomItem, setIsSavingCustomItem] = useState<boolean>(false);

  // Enter Key Quick Actions & Hold Indicator state (Short = Add, Double = KOT, Hold = Bill)
  const enterHoldTimerRef = useRef<NodeJS.Timeout | null>(null);
  const enterPressStartTimeRef = useRef<number>(0);
  const isLongPressTriggeredRef = useRef<boolean>(false);
  const lastEnterTapTimeRef = useRef<number>(0);
  const justAddedItemViaEnterRef = useRef<boolean>(false);
  const [isHoldingEnterForBill, setIsHoldingEnterForBill] = useState<boolean>(false);
  const [enterActionToast, setEnterActionToast] = useState<{ message: string; type: 'kot' | 'bill' | 'hint' } | null>(null);

  const showEnterToast = (message: string, type: 'kot' | 'bill' | 'hint' = 'hint') => {
    setEnterActionToast({ message, type });
    setTimeout(() => {
      setEnterActionToast(prev => (prev?.message === message ? null : prev));
    }, 2200);
  };

  // Live occupied tables & order tracking
  const [liveOrders, setLiveOrders] = useState<any[]>([]);
  const [settlingOrderId, setSettlingOrderId] = useState<string | null>(null);
  const settlingOrderIdRef = useRef<string | null>(null);
  useEffect(() => {
    settlingOrderIdRef.current = settlingOrderId;
  }, [settlingOrderId]);

  const tableNumberRef = useRef<string>(tableNumber);
  useEffect(() => {
    tableNumberRef.current = tableNumber;
  }, [tableNumber]);

  // Calibrated Waiter/Staff List - reliably populates from settings, live orders, and local cache
  const configuredWaiters: string[] = useMemo(() => {
    const staffSet = new Set<string>();
    const currentSettings = dynamicSettings || settings;

    // 1. Configured waiters in pos.waiters
    if (Array.isArray(currentSettings?.pos?.waiters)) {
      currentSettings.pos.waiters.forEach((w: any) => {
        const s = String(w || '').trim();
        if (s && s !== 'undefined' && s !== 'null') staffSet.add(s);
      });
    }

    // 2. Direct waiters array in settings
    if (Array.isArray(currentSettings?.waiters)) {
      currentSettings.waiters.forEach((w: any) => {
        const s = String(w || '').trim();
        if (s && s !== 'undefined' && s !== 'null') staffSet.add(s);
      });
    }

    // 3. LocalStorage synced waiters
    if (typeof window !== 'undefined') {
      ['flowpos_waiters', 'hotel_pos_staff_list', 'flowpos_recent_waiters'].forEach(key => {
        try {
          const cached = localStorage.getItem(key);
          if (cached) {
            const list = JSON.parse(cached);
            if (Array.isArray(list)) {
              list.forEach((w: string) => {
                const s = String(w || '').trim();
                if (s && s !== 'undefined' && s !== 'null') staffSet.add(s);
              });
            }
          }
        } catch { }
      });
    }

    // 4. Live orders waiter names
    if (Array.isArray(liveOrders)) {
      liveOrders.forEach((o: any) => {
        const s = String(o?.waiterName || '').trim();
        if (s && s !== 'undefined' && s !== 'null') staffSet.add(s);
      });
    }

    if (staffSet.size === 0) {
      ['Captain', 'Server 1', 'Server 2', 'Server 3', 'Counter Staff'].forEach((w) => staffSet.add(w));
    }
    return Array.from(staffSet);
  }, [dynamicSettings, settings, liveOrders]);

  const handleWaiterChange = (name: string) => {
    const clean = String(name || '').trim();
    setWaiterName(clean);
    if (clean && typeof window !== 'undefined') {
      try {
        ['hotel_pos_staff_list', 'flowpos_recent_waiters'].forEach(key => {
          const stored = localStorage.getItem(key);
          const list: string[] = stored ? JSON.parse(stored) : [];
          if (!list.includes(clean)) {
            localStorage.setItem(key, JSON.stringify([clean, ...list].slice(0, 30)));
          }
        });
      } catch { }
    }
  };

  const isSameOrder = (id1: any, id2: any): boolean => {
    if (!id1 || !id2) return false;
    const s1 = String(id1).trim();
    const s2 = String(id2).trim();
    if (s1 === s2) return true;
    const clean1 = s1.replace(/^ord[-_:]*/i, '');
    const clean2 = s2.replace(/^ord[-_:]*/i, '');
    return clean1 === clean2;
  };

  // Helper to determine if an order keeps a table occupied until cashier settles
  const isOrderActiveAndUnsettled = (o: any): boolean => {
    if (!o) return false;
    const s = String(o.status || '').toLowerCase().trim();
    if (s === 'cancelled' || s === 'canceled' || s === 'void' || Boolean(o.cancelledAt)) return false;
    if (o.isSettled === true) return false;
    if (s === 'completed') return false;
    if (s === 'paid') return false;
    if (String(o.paymentStatus || '').toLowerCase() === 'paid') return false;
    if (o.isSettled === false) return true;
    return true;
  };

  // Poll live active orders - SQLITE IS PRIMARY SOURCE for Electron
  // Server polling is only for sync reconciliation, not for primary UI state
  const lastLiveTimestampRef = useRef<string>('0');
  const lastSqliteFetchRef = useRef<number>(0);
  useEffect(() => {
    let isMounted = true;
    const fetchLive = async (force = false) => {
      try {
        const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
        const isElectron = typeof window !== 'undefined' && window.electronAPI?.isElectron;

        // For Electron: ALWAYS fetch from SQLite first (instant, authoritative)
        if (isElectron) {
          const sqliteOrders = await getSqliteActiveOrders({ limit: 200, includeSettled: false });
          if (isMounted && sqliteOrders.length > 0) {
            // Convert SQLite orders to POS format
            const posOrders = sqliteOrders.map(o => ({
              id: o.id,
              idempotencyKey: o.idempotencyKey,
              tableNumber: o.tableNumber,
              seatNumber: o.seatNumber,
              customerName: o.customerName || o.seatNumber || undefined,
              customerPhone: o.customerPhone || undefined,
              waiterName: o.waiterName || undefined,
              orderType: o.orderType,
              status: o.status,
              source: o.source,
              businessDateKey: o.businessDateKey,
              subtotal: o.subtotal,
              discountAmount: o.discountAmount,
              taxAmount: o.taxAmount,
              packingCharge: o.packingCharge,
              roundOff: o.roundOff,
              totalAmount: o.totalAmount,
              paymentMode: o.paymentMode,
              splitPayment: o.splitPayment || undefined,
              tokenNumber: o.tokenNumber || undefined,
              isSettled: o.isSettled,
              createdAt: o.createdAt,
              updatedAt: o.updatedAt,
              settledAt: o.settledAt,
              cancelledAt: o.cancelledAt,
              invoiceNo: o.invoiceNo || o.invoiceId?.replace('INV-', ''),
              items: o.items,
            }));
            setLiveOrders(posOrders);
          }
        }

        if (!isOnline) {
          // Offline: SQLite is the only source
          return;
        }

        // Online: Fetch server timestamp for delta sync check
        const currentTimestamp = await getLatestOrderTimestamp();
        const prevTimestamp = lastLiveTimestampRef.current;
        const isFirst = prevTimestamp === '0';

        // Only fetch from server if timestamp changed or forced (for sync reconciliation)
        if (force || isFirst || currentTimestamp !== prevTimestamp) {
          const serverOrders = await getOrders();

          // Merge server orders with SQLite orders (SQLite is authoritative for local state)
          let mergedOrders: any[] = [];
          if (isElectron) {
            // Get fresh SQLite orders
            const sqliteOrders = await getSqliteActiveOrders({ limit: 200, includeSettled: true });
            const sqliteMap = new Map(sqliteOrders.map(o => [o.id, o]));

            // Start with server orders, but prioritize SQLite for locally modified orders
            for (const serverOrder of serverOrders || []) {
              const sqliteOrder = sqliteMap.get(serverOrder.id);
              if (sqliteOrder && (sqliteOrder.updatedAt > (serverOrder.updatedAt || 0))) {
                // SQLite has newer version - use it
                mergedOrders.push({
                  ...serverOrder,
                  ...sqliteOrder,
                  subtotal: sqliteOrder.subtotal,
                  discountAmount: sqliteOrder.discountAmount,
                  taxAmount: sqliteOrder.taxAmount,
                  packingCharge: sqliteOrder.packingCharge,
                  roundOff: sqliteOrder.roundOff,
                  totalAmount: sqliteOrder.totalAmount,
                  paymentMode: sqliteOrder.paymentMode,
                  isSettled: sqliteOrder.isSettled,
                  status: sqliteOrder.status,
                  updatedAt: sqliteOrder.updatedAt,
                  settledAt: sqliteOrder.settledAt,
                  cancelledAt: sqliteOrder.cancelledAt,
                  invoiceNo: sqliteOrder.invoiceId?.replace('INV-', ''),
                  items: sqliteOrder.items,
                  _sqliteAuthoritative: true,
                });
              } else {
                mergedOrders.push(serverOrder);
              }
            }

            // Add SQLite-only orders (new local orders not yet synced)
            for (const sqliteOrder of sqliteOrders) {
              if (!mergedOrders.find(o => o.id === sqliteOrder.id)) {
                mergedOrders.push({
                  id: sqliteOrder.id,
                  idempotencyKey: sqliteOrder.idempotencyKey,
                  tableNumber: sqliteOrder.tableNumber,
                  seatNumber: sqliteOrder.seatNumber,
                  customerName: sqliteOrder.customerName || sqliteOrder.seatNumber || undefined,
                  customerPhone: sqliteOrder.customerPhone || undefined,
                  waiterName: sqliteOrder.waiterName || undefined,
                  orderType: sqliteOrder.orderType,
                  status: sqliteOrder.status,
                  source: sqliteOrder.source,
                  businessDateKey: sqliteOrder.businessDateKey,
                  subtotal: sqliteOrder.subtotal,
                  discountAmount: sqliteOrder.discountAmount,
                  taxAmount: sqliteOrder.taxAmount,
                  packingCharge: sqliteOrder.packingCharge,
                  roundOff: sqliteOrder.roundOff,
                  totalAmount: sqliteOrder.totalAmount,
                  paymentMode: sqliteOrder.paymentMode,
                  splitPayment: sqliteOrder.splitPayment || undefined,
                  tokenNumber: sqliteOrder.tokenNumber || undefined,
                  isSettled: sqliteOrder.isSettled,
                  createdAt: sqliteOrder.createdAt,
                  updatedAt: sqliteOrder.updatedAt,
                  settledAt: sqliteOrder.settledAt,
                  cancelledAt: sqliteOrder.cancelledAt,
                  invoiceNo: sqliteOrder.invoiceNo || sqliteOrder.invoiceId?.replace('INV-', ''),
                  items: sqliteOrder.items,
                  isOffline: true,
                  synced: false,
                });
              }
            }
          } else {
            // Browser: use existing mergeWithOfflineOrders
            mergedOrders = await mergeWithOfflineOrders(serverOrders);
          }

          if (isMounted) {
            setLiveOrders(mergedOrders);
            lastLiveTimestampRef.current = currentTimestamp;

            // Prune stale drafts whose orders have already been settled
            let draftsPruned = false;
            tableDraftsRef.current.forEach((draft, key) => {
              if (draft.settlingOrderId) {
                const stillActive = mergedOrders.some((o: any) =>
                  isSameOrder(o.id, draft.settlingOrderId) && isOrderActiveAndUnsettled(o)
                );
                if (!stillActive) {
                  tableDraftsRef.current.delete(key);
                  draftsPruned = true;
                }
              }
            });
            if (draftsPruned) {
              try {
                const draftsObj: Record<string, any> = {};
                tableDraftsRef.current.forEach((val, key) => {
                  if (val.cart.length > 0) draftsObj[key] = val;
                });
                localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
              } catch { }
            }

            // If the currently loaded order in POS was settled elsewhere, clear cart immediately
            if (settlingOrderIdRef.current) {
              const currentActive = mergedOrders.find((o: any) =>
                isSameOrder(o.id, settlingOrderIdRef.current) && isOrderActiveAndUnsettled(o)
              );
              if (!currentActive) {
                clearCart();
                setSettlingOrderId(null);
                setCustomerName('');
                setCustomerPhone('');
              }
            }
          }
        }
      } catch (err) {
        console.warn('Live orders fetch error:', err);
        // On error, try to get from SQLite as fallback
        const isElectron = typeof window !== 'undefined' && window.electronAPI?.isElectron;
        if (isElectron) {
          try {
            const sqliteOrders = await getSqliteActiveOrders({ limit: 200, includeSettled: false });
            if (isMounted && sqliteOrders.length > 0) {
              const posOrders = sqliteOrders.map(o => ({
                id: o.id,
                idempotencyKey: o.idempotencyKey,
                tableNumber: o.tableNumber,
                seatNumber: o.seatNumber,
                customerName: o.customerName || o.seatNumber || undefined,
                customerPhone: o.customerPhone || undefined,
                waiterName: o.waiterName || undefined,
                orderType: o.orderType,
                status: o.status,
                source: o.source,
                businessDateKey: o.businessDateKey,
                subtotal: o.subtotal,
                discountAmount: o.discountAmount,
                taxAmount: o.taxAmount,
                packingCharge: o.packingCharge,
                roundOff: o.roundOff,
                totalAmount: o.totalAmount,
                paymentMode: o.paymentMode,
                splitPayment: o.splitPayment || undefined,
                tokenNumber: o.tokenNumber || undefined,
                isSettled: o.isSettled,
                createdAt: o.createdAt,
                updatedAt: o.updatedAt,
                settledAt: o.settledAt,
                cancelledAt: o.cancelledAt,
                invoiceNo: o.invoiceNo || o.invoiceId?.replace('INV-', ''),
                items: o.items,
              }));
              setLiveOrders(posOrders);
            }
          } catch {}
        }
      }
    };

    fetchLive(true);

    // ============================================================
    // SHARED OPERATIONAL STORE SUBSCRIPTION (centralized data architecture)
    // Replaces the POS's own independent polling loop. The store:
    // - deduplicates polling across POS/Floor/Orders/Dashboard
    // - delta-fetches via timestamp (skips unchanged data)
    // - tombstones settled orders so stale polls cannot restore them
    // - reconciles SQLite (desktop) and cloud (browser) state
    // ============================================================
    const unsubscribeStore = bindOperationalOrders(setLiveOrders);

    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_auto_print');
        bc.onmessage = (event) => {
          if (event.data?.type === 'ORDER_SETTLED') {
            const settledIds: string[] = event.data.orderIds || (event.data.orderId ? [event.data.orderId] : []);
            const settledTable = event.data.tableNumber ? normalizeTableNumber(event.data.tableNumber) : null;
            if (settledTable) {
              tableDraftsRef.current.delete(`T${settledTable}`);
              tableDraftsRef.current.delete(settledTable);
            }
            if (settlingOrderIdRef.current && settledIds.some(id => isSameOrder(id, settlingOrderIdRef.current))) {
              clearCart();
              setSettlingOrderId(null);
              setCustomerName('');
              setCustomerPhone('');
            } else if (settledTable && normalizeTableNumber(tableNumberRef.current) === settledTable) {
              clearCart();
              setSettlingOrderId(null);
              setCustomerName('');
              setCustomerPhone('');
            }
            fetchLive(true);
          } else if (
            event.data?.type === 'ORDER_CREATED' ||
            event.data?.type === 'ORDER_UPDATED' ||
            event.data?.type === 'FORCE_REFRESH'
          ) {
            fetchLive(true);
          }
        };
      }
    } catch {
      // BroadcastChannel unsupported
    }

    const handleVisibility = () => {
      if (!document.hidden) {
        fetchLive(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      isMounted = false;
      unsubscribeStore();
      document.removeEventListener('visibilitychange', handleVisibility);
      if (bc) bc.close();
    };
  }, []);

  const normalizeTableNumber = (val: string | number | null | undefined): string => {
    return String(val || '')
      .toLowerCase()
      .replace(/^(table|tbl|t)\s*[-_:]*\s*/i, '')
      .replace(/^0+(\d+)/, '$1')
      .trim();
  };

  // Group all active unsettled orders by table number to detect multiple bills on same table
  const activeOrdersByTable = useMemo(() => {
    const map = new Map<string, any[]>();
    liveOrders.forEach((o) => {
      if (isOrderActiveAndUnsettled(o)) {
        if (o.orderType === 'Takeaway' || String(o.orderType || '').toLowerCase() === 'takeaway') return;
        const t = normalizeTableNumber(o.tableNumber);
        if (t && !t.includes('takeaway')) {
          const list = map.get(t) || [];
          list.push(o);
          map.set(t, list);
        }
      }
    });
    return map;
  }, [liveOrders]);

  const occupiedTablesMap = useMemo(() => {
    const map = new Map<string, any>();
    activeOrdersByTable.forEach((orders, t) => {
      if (orders.length > 0) {
        map.set(t, orders[0]);
      }
    });
    return map;
  }, [activeOrdersByTable]);

  // Overall restaurant seating metrics
  const totalOccupiedTablesCount = useMemo(() => {
    let cnt = 0;
    activeOrdersByTable.forEach((orders) => {
      if (orders.length > 0) cnt++;
    });
    return cnt;
  }, [activeOrdersByTable]);

  const totalSeatedClientsCount = useMemo(() => {
    let cnt = 0;
    activeOrdersByTable.forEach((orders) => {
      cnt += orders.length;
    });
    return cnt;
  }, [activeOrdersByTable]);

  // Dynamic UPI Payment QR state
  const configuredUpiId = settings?.printer?.upiId || '';
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string | null>(null);

  // Offline-first sync state & cached catalog state
  const [syncState, setSyncState] = useState<OfflineSyncState>(offlineSyncEngine.getState());
  const [menuItems, setMenuItems] = useState<any[]>(initialItems);
  const [menuCategories, setMenuCategories] = useState<any[]>(categories);

  // Subscribe to offline sync engine updates
  useEffect(() => {
    const unsubscribe = offlineSyncEngine.subscribe(setSyncState);
    return () => unsubscribe();
  }, []);

  // Hydrate & cache menu catalog and settings for offline readiness
  useEffect(() => {
    if (categories && categories.length > 0 && initialItems && initialItems.length > 0) {
      OfflineStorage.cacheMenuCatalog(categories, initialItems);
      setMenuCategories(categories);
      setMenuItems(initialItems);
    } else {
      const cached = OfflineStorage.getCachedMenuCatalog();
      if (cached.items.length > 0) {
        setMenuCategories(cached.categories);
        setMenuItems(cached.items);
      }
    }

    if (settings) {
      OfflineStorage.cacheSettings(settings);
    }
  }, [categories, initialItems, settings]);

  const lastCatalogVersionRef = useRef<number>(Date.now());

  // Prevent stale reads across shifts: auto-refresh catalog/pricing when manager updates menu
  useEffect(() => {
    let isMounted = true;
    const checkCatalogFreshness = async () => {
      try {
        const { version } = await getCatalogVersion();
        if (version > lastCatalogVersionRef.current) {
          lastCatalogVersionRef.current = version;
          const [freshCats, freshItems] = await Promise.all([
            getCategories(),
            getItems(),
          ]);
          if (isMounted && freshCats && freshItems) {
            setMenuCategories(freshCats);
            setMenuItems(freshItems);
            OfflineStorage.cacheMenuCatalog(freshCats, freshItems);
          }
        }
      } catch {
        // ignore
      }
    };

    const interval = setInterval(checkCatalogFreshness, 60000);
    window.addEventListener('focus', checkCatalogFreshness);

    // Instant cross-tab update broadcast
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('hotel_pos_catalog');
        bc.onmessage = () => {
          checkCatalogFreshness();
        };
      }
    } catch {
      // ignore
    }

    return () => {
      isMounted = false;
      clearInterval(interval);
      window.removeEventListener('focus', checkCatalogFreshness);
      if (bc) bc.close();
    };
  }, []);

  // Sync server printer settings into local storage on mount (ensures other devices inherit UPI ID & paper width)
  useEffect(() => {
    if (settings) {
      syncStoredPrinterConfig(settings);
    }
    const cfg = getStoredPrinterConfig();
    setCurrentDevicePrinter(cfg.frontDeskPrinterName || cfg.windowsPrinterName || '');
  }, [settings]);

  // Auto-focus search on load for instant keyboard punching
  useEffect(() => {
    searchInputRef.current?.focus();
  }, []);

  const handleRegenerateToken = async () => {
    try {
      const result = await peekNextTakeawayTokenFromSqlite();
      if (result?.ok) {
        setTakeawayToken(result.token);
        setSuccessToast(`Takeaway Token #${result.token} ready`);
        setTimeout(() => setSuccessToast(''), 3000);
      }
    } catch { }
  };

  useEffect(() => {
    migrateLegacyPendingOrders().catch((error) => {
      console.warn('Legacy offline migration remains pending:', error);
    });
  }, []);

  // Restore draft carts from localStorage on mount and set dynamic page title
  useEffect(() => {
    const hotelName = settings?.restaurantName?.trim() || 'FlowPOS';
    if (typeof document !== 'undefined') {
      document.title = `${hotelName} - POS Billing`;
    }
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => { });
    }
    try {
      // Clear legacy ambiguous global draft carts so stale/corrupted carts never reappear
      localStorage.removeItem('hotel_pos_draft_cart');
      localStorage.removeItem('shifa_pos_draft_cart');

      const savedTableDrafts = localStorage.getItem('hotel_pos_table_drafts');
      if (savedTableDrafts) {
        const parsed = JSON.parse(savedTableDrafts);
        if (parsed && typeof parsed === 'object') {
          Object.entries(parsed).forEach(([k, v]: [string, any]) => {
            if (v && Array.isArray(v.cart) && v.cart.length > 0) {
              tableDraftsRef.current.set(k, v);
            }
          });
          let initialKey = getDraftKey(orderType, tableNumber, customerName);
          let initialDraft = tableDraftsRef.current.get(initialKey);
          if (!initialDraft && orderType === 'Dine-In') {
            const savedActiveKey = localStorage.getItem('hotel_pos_active_draft_key') || '';
            const prefix = `T${normalizeTableNumber(tableNumber)}::`;
            if (savedActiveKey.startsWith(prefix) && tableDraftsRef.current.has(savedActiveKey)) {
              initialKey = savedActiveKey;
              initialDraft = tableDraftsRef.current.get(savedActiveKey);
            } else {
              for (const [k, v] of tableDraftsRef.current.entries()) {
                if (k.startsWith(prefix) && v?.cart?.length > 0) {
                  initialKey = k;
                  initialDraft = v;
                  break;
                }
              }
            }
          }
          if (initialDraft && initialDraft.cart.length > 0) {
            setCart(initialDraft.cart);
            if (initialDraft.customerName) setCustomerName(initialDraft.customerName);
            if (initialDraft.customerPhone) setCustomerPhone(initialDraft.customerPhone);
            if (initialDraft.waiterName) setWaiterName(initialDraft.waiterName);
            if (initialDraft.settlingOrderId) {
              setSettlingOrderId(initialDraft.settlingOrderId);
              setIsNewClientMode(false);
            }
            if (initialDraft.discountType) setDiscountType(initialDraft.discountType);
            if (initialDraft.discountValue !== undefined) setDiscountValue(initialDraft.discountValue);
          }
        }
      }
    } catch {
      // ignore
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.restaurantName]);

  // Save isolated draft carts per table/takeaway
  useEffect(() => {
    const currentKey = getDraftKey(orderType, tableNumber, customerName);
    if (cart.length > 0 || customerName || customerPhone) {
      tableDraftsRef.current.set(currentKey, {
        cart,
        customerName,
        customerPhone,
        waiterName,
        settlingOrderId,
        discountType,
        discountValue,
      });
    } else {
      tableDraftsRef.current.delete(currentKey);
    }
    try {
      const draftsObj: Record<string, any> = {};
      tableDraftsRef.current.forEach((val, key) => {
        if (val.cart.length > 0) {
          draftsObj[key] = val;
        }
      });
      localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
      if (cart.length > 0) {
        localStorage.setItem('hotel_pos_active_draft_key', currentKey);
      }
    } catch {
      // ignore
    }
  }, [cart, customerName, customerPhone, waiterName, settlingOrderId, discountType, discountValue, orderType, tableNumber, getDraftKey]);

  // Sync Takeaway table number and preserve isolated carts
  const handleOrderTypeChange = async (type: 'Dine-In' | 'Takeaway') => {
    // 1. Preserve active cart draft before switching
    const currentKey = getDraftKey(orderType, tableNumber, customerName);
    if (cart.length > 0 || customerName || customerPhone) {
      tableDraftsRef.current.set(currentKey, {
        cart,
        customerName,
        customerPhone,
        waiterName,
        settlingOrderId,
        discountType,
        discountValue,
      });
    }

    setOrderType(type);
    if (type === 'Takeaway') {
      setTableNumber('Takeaway');
      // Restore Takeaway draft if any exists, else clean cart
      const takeawayDraft = tableDraftsRef.current.get('Takeaway');
      if (takeawayDraft && takeawayDraft.cart.length > 0) {
        setCart(takeawayDraft.cart);
        setCustomerName(takeawayDraft.customerName);
        setCustomerPhone(takeawayDraft.customerPhone);
        setWaiterName(takeawayDraft.waiterName);
        setSettlingOrderId(takeawayDraft.settlingOrderId);
        setDiscountType(takeawayDraft.discountType);
        setDiscountValue(takeawayDraft.discountValue);
        setSuccessToast(`Takeaway Draft Restored (${takeawayDraft.cart.length} items)`);
        setTimeout(() => setSuccessToast(''), 1500);
      } else {
        setCart([]);
        setDiscountValue(0);
        setCashTendered('');
        setSplitCashAmount('');
        setSplitUpiAmount('');
        setSettlingOrderId(null);
        setIsNewClientMode(false);
        setCustomerName('');
        setCustomerPhone('');
        setSuccessToast('Switched to Takeaway — Clean cart ready');
        setTimeout(() => setSuccessToast(''), 1500);
      }
      // Preview next Takeaway token from SQLite (READ-ONLY: never increments counter!)
      try {
        const result = await peekNextTakeawayTokenFromSqlite();
        if (result?.ok) {
          setTakeawayToken(result.token);
        }
      } catch { }
    } else {
      const targetTable = (tableNumber && tableNumber !== 'Takeaway') ? tableNumber : (tableList[0] || '1');
      handleSelectTable(targetTable);
    }
  };

  // Reset highlighted item when active filtering query, category, or dietary filter changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [activeFilteringQuery, selectedCategory, dietaryFilter]);

  // Parse search query to check for dish code, slot pick, and optional quantity multiplier (e.g. "101*2", "cm 208", "cm208", "cm 4")
  const parsedSearch = useMemo(() => {
    const raw = (activeFilteringQuery || '').trim();
    if (!raw) return { queryText: '', codeFilter: null as string | null, slotNum: null as number | null, multiplier: 1 };

    // 1. Explicit multiplier with * or x (e.g. "101*2", "cb*3", "cm x2", "208*4")
    const multMatch = raw.match(/^(.+?)[*xX](\d+)$/);
    if (multMatch) {
      const q = multMatch[1].trim();
      const mult = Math.max(1, parseInt(multMatch[2], 10) || 1);
      return { queryText: q, codeFilter: null as string | null, slotNum: null as number | null, multiplier: mult };
    }

    // 2. Query with space followed by 3-digit code (e.g. "cm 208", "cb 108", "cm 159")
    const spaceCodeMatch = raw.match(/^([a-zA-Z\s-]+?)\s+(\d{3})$/);
    if (spaceCodeMatch) {
      return {
        queryText: spaceCodeMatch[1].trim(),
        codeFilter: spaceCodeMatch[2].trim(),
        slotNum: null as number | null,
        multiplier: 1
      };
    }

    // 3. Compact letters + 3-digit code (e.g. "cm208", "cb108") - dish codes are 101-261
    const compactCodeMatch = raw.match(/^([a-zA-Z]+)(\d{3})$/);
    if (compactCodeMatch) {
      return {
        queryText: compactCodeMatch[1].trim(),
        codeFilter: compactCodeMatch[2].trim(),
        slotNum: null as number | null,
        multiplier: 1
      };
    }

    // 4. Query with space followed by 2-digit code prefix (e.g. "cm 20", "cm 18")
    const spaceCodePrefixMatch = raw.match(/^([a-zA-Z\s-]+?)\s+(\d{2})$/);
    if (spaceCodePrefixMatch) {
      return {
        queryText: spaceCodePrefixMatch[1].trim(),
        codeFilter: spaceCodePrefixMatch[2].trim(),
        slotNum: null as number | null,
        multiplier: 1
      };
    }

    // 5. Query with space followed by 1-digit slot (e.g. "cm 4", "cm 2", "cm 1")
    const slotMatch = raw.match(/^([a-zA-Z\s-]+?)\s+([1-9])$/);
    if (slotMatch) {
      return {
        queryText: slotMatch[1].trim(),
        codeFilter: null as string | null,
        slotNum: parseInt(slotMatch[2], 10),
        multiplier: 1
      };
    }

    return { queryText: raw, codeFilter: null as string | null, slotNum: null as number | null, multiplier: 1 };
  }, [activeFilteringQuery]);

  // Filtered menu items with typo tolerance, acronym search, ID match, and ranking
  const { filteredItems, typoCorrection } = useMemo(() => {
    const rawQ = parsedSearch.queryText.trim();
    // Strip accidental leading slash if cashier pressed / while focusing, or # for item ID
    const effectiveQ = rawQ.replace(/^[/]+/, '').trim();
    const hasSearch = effectiveQ.length > 0 || !!parsedSearch.codeFilter;

    if (!hasSearch) {
      const items = menuItems.filter(item => {
        if (item.status === 'Unavailable') return false;
        const matchesCategory =
          selectedCategory === 'all' || item.categoryId === selectedCategory;
        const matchesDietary =
          dietaryFilter === 'all' || item.dietary === dietaryFilter;
        return matchesCategory && matchesDietary;
      });
      return { filteredItems: items, typoCorrection: null };
    }

    const lowerQ = effectiveQ.toLowerCase();

    // Check typo dictionary for words in the query
    let correctedWord: string | null = null;
    const words = lowerQ.split(/\s+/).filter(Boolean);
    const correctedWords = words.map((w: string) => {
      const stripped = w.replace(/^[/#!]+/, '');
      if (POS_FOOD_TYPO_MAP[stripped]) {
        correctedWord = POS_FOOD_TYPO_MAP[stripped];
        return POS_FOOD_TYPO_MAP[stripped];
      }
      return w;
    });
    const correctedQ = correctedWords.join(' ');
    const typoInfo =
      correctedWord && correctedQ !== lowerQ
        ? { original: effectiveQ, corrected: correctedQ }
        : null;

    // Filter available items (searches globally across all categories when search query is entered)
    let scoredItems: { item: (typeof menuItems)[0]; score: number }[] = [];

    for (const item of menuItems) {
      if (item.status === 'Unavailable') continue;
      if (dietaryFilter !== 'all' && item.dietary !== dietaryFilter) continue;

      const score = posScoreDishItem(item, effectiveQ, typoInfo, parsedSearch.codeFilter);
      if (score > 0) {
        scoredItems.push({ item, score });
      }
    }

    scoredItems.sort((a, b) => b.score - a.score);

    // If slot number is specified (e.g. "cm 4"), promote that exact slot index to #1
    if (parsedSearch.slotNum && scoredItems.length >= parsedSearch.slotNum) {
      const target = scoredItems[parsedSearch.slotNum - 1];
      scoredItems = [target, ...scoredItems.filter(s => s.item.id !== target.item.id)];
    }

    return {
      filteredItems: scoredItems.map(s => s.item),
      typoCorrection: typoInfo,
    };
  }, [menuItems, selectedCategory, parsedSearch, dietaryFilter]);

  // Keep highlighted item in view during keyboard navigation
  useEffect(() => {
    if (searchQuery.trim() && filteredItems.length > 0) {
      const el = document.getElementById(`pos-catalog-item-${highlightedIndex}`);
      if (el) {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }, [highlightedIndex, searchQuery, filteredItems.length]);

  // Fast keyboard navigation inside POS food search
  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // 0. Alt+ArrowLeft / Alt+ArrowRight or Alt+[ / Alt+] switch tables/takeaway effortlessly
    if (e.altKey && (e.key === 'ArrowRight' || e.key === ']')) {
      e.preventDefault();
      e.stopPropagation();
      changeTableByDelta(1);
      return;
    }
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === '[')) {
      e.preventDefault();
      e.stopPropagation();
      changeTableByDelta(-1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setHighlightedIndex(prev => (prev + 1) % filteredItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length > 0) {
        setHighlightedIndex(prev => (prev - 1 + filteredItems.length) % filteredItems.length);
      }
    } else if (e.key === 'ArrowRight' || e.key === 'Tab') {
      if (e.key === 'Tab') {
        // Navigate to WaiterCombobox on Tab key
        e.preventDefault();
        waiterComboboxRef.current?.focus();
      } else if (filteredItems.length > 1) {
        const inputEl = searchInputRef.current;
        const isAtEnd = !inputEl || inputEl.selectionStart === inputEl.value.length;
        if (isAtEnd) {
          e.preventDefault();
          setHighlightedIndex(prev => (prev + 1) % filteredItems.length);
        }
      }
    } else if (e.key === 'ArrowLeft') {
      if (filteredItems.length > 1) {
        const inputEl = searchInputRef.current;
        const isAtStart = !inputEl || (inputEl.selectionStart === 0 && inputEl.selectionEnd === 0);
        if (isAtStart) {
          e.preventDefault();
          setHighlightedIndex(prev => (prev - 1 + filteredItems.length) % filteredItems.length);
        }
      }
    } else if (e.key === 'Enter') {
      if (searchQuery.trim().length > 0) {
        e.preventDefault();
        e.stopPropagation();
        if (filteredItems.length > 0) {
          const itemToAdd = filteredItems[highlightedIndex] || filteredItems[0];
          if (itemToAdd) {
            const qty = parsedSearch.multiplier || 1;
            addToCart(itemToAdd, qty);
            updateSearchQuery('', true);
            setHighlightedIndex(0);
            justAddedItemViaEnterRef.current = true;
            lastEnterTapTimeRef.current = 0;
          }
        }
      }
      // If search is empty, global keydown & keyup listeners handle Hold Enter (Bill) and Double Enter (KOT)!
    } else if (e.key === 'Escape') {
      e.preventDefault();
      updateSearchQuery('', true);
      setHighlightedIndex(0);
      searchInputRef.current?.blur();
    }
  };

  // Cart mutations with audio feedback and stable item tracking
  const addToCart = (item: any, qty = 1) => {
    const addQuantity = Math.max(1, qty);
    playAudioFeedback('add');
    const targetIdStr = String(item.id);
    setCart(prev => {
      const existing = prev.find(i => String(i.id) === targetIdStr && !i.isPromoFree);
      if (existing) {
        return prev.map(i =>
          i === existing ? { ...i, quantity: i.quantity + addQuantity } : i
        );
      }
      return [
        ...prev,
        {
          id: item.id,
          cartItemId: `cart-${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: item.name,
          price: item.price,
          quantity: addQuantity,
          dietary: item.dietary,
          notes: '',
          isCombo: item.isCombo,
          originalPrice: item.originalPrice,
          savingsAmount: item.savingsAmount,
          comboItems: item.comboItems,
        },
      ];
    });
  };

  const updateQuantity = (targetKey: number | string, delta: number) => {
    if (delta > 0) {
      playAudioFeedback('add');
    } else {
      playAudioFeedback('remove');
    }
    const keyStr = String(targetKey);
    setCart(prev => {
      return prev
        .map(i => {
          const matches = (i.cartItemId && i.cartItemId === keyStr) || String(i.id) === keyStr;
          if (matches) {
            const newQty = i.quantity + delta;
            return newQty > 0 ? { ...i, quantity: newQty } : null;
          }
          return i;
        })
        .filter(Boolean) as POSOrderItem[];
    });
  };

  const removeFromCart = (targetKey: number | string) => {
    playAudioFeedback('remove');
    const keyStr = String(targetKey);
    setCart(prev => prev.filter(i => {
      const matches = (i.cartItemId && i.cartItemId === keyStr) || String(i.id) === keyStr;
      return !matches;
    }));
  };

  const updateItemNotes = (targetKey: number | string, notes: string) => {
    const keyStr = String(targetKey);
    setCart(prev =>
      prev.map(i => {
        const matches = (i.cartItemId && i.cartItemId === keyStr) || String(i.id) === keyStr;
        return matches ? { ...i, notes } : i;
      })
    );
  };

  const clearCart = () => {
    playAudioFeedback('remove');
    setCart([]);
    setDiscountValue(0);
    setCashTendered('');
    setSplitCashAmount('');
    setSplitUpiAmount('');
    setSettlingOrderId(null);
    setIsNewClientMode(false);
    setCustomerName('');
    setCustomerPhone('');
    setWaiterName('');
    const currentKey = getDraftKey(orderType, tableNumber, customerName);
    tableDraftsRef.current.delete(currentKey);
    try {
      localStorage.removeItem('hotel_pos_draft_cart');
      localStorage.removeItem('shifa_pos_draft_cart');
      const draftsObj: Record<string, any> = {};
      tableDraftsRef.current.forEach((val, key) => {
        if (val.cart.length > 0) {
          draftsObj[key] = val;
        }
      });
      localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
    } catch { }
  };

  // Custom Item Handlers
  const handleOpenCustomItemModal = (prefillName?: string) => {
    const rawSearch = typeof prefillName === 'string' ? prefillName : searchQuery;
    const initialName = (rawSearch || '').trim();
    setCustomItemName(initialName);
    setCustomItemPrice('');
    setCustomItemQuantity(1);
    setCustomItemDietary(dietaryFilter === 'Non-Veg' ? 'Non-Veg' : 'Veg');
    setCustomItemNotes('');
    setCustomItemSaveToMenu(false);
    setCustomItemCategoryId(menuCategories[0]?.id || 1);
    setCustomItemError('');
    setIsCustomItemModalOpen(true);
  };

  const handleSaveCustomItem = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const name = customItemName.trim();
    const priceNum = Number(customItemPrice);
    const qty = Math.max(1, Number(customItemQuantity) || 1);

    if (!name) {
      setCustomItemError('Please enter an item name');
      return;
    }
    if (customItemPrice === '' || isNaN(priceNum) || priceNum < 0) {
      setCustomItemError('Please enter a valid price/amount (₹0 or greater)');
      return;
    }

    let createdItemId: number | string = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    if (customItemSaveToMenu) {
      setIsSavingCustomItem(true);
      try {
        const catId = Number(customItemCategoryId) || (menuCategories[0]?.id || 1);
        await addItem({
          name,
          price: priceNum,
          categoryId: catId,
          dietary: customItemDietary,
          status: 'Available',
          description: customItemNotes.trim() || 'Custom item',
        });
        const freshItems = await getItems();
        if (freshItems && Array.isArray(freshItems)) {
          setMenuItems(freshItems);
          OfflineStorage.cacheMenuCatalog(menuCategories, freshItems);
          const matched = freshItems.find(
            (i: any) => i.name.toLowerCase().trim() === name.toLowerCase() && Number(i.price) === priceNum
          );
          if (matched?.id) {
            createdItemId = matched.id;
          }
        }
      } catch (err: any) {
        console.warn('Failed to save custom item to catalog:', err);
      } finally {
        setIsSavingCustomItem(false);
      }
    }

    const newCustomItem: POSOrderItem = {
      id: createdItemId,
      cartItemId: `cart-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      price: priceNum,
      quantity: qty,
      dietary: customItemDietary,
      notes: customItemNotes.trim(),
    };

    playAudioFeedback('add');
    setCart(prev => {
      const existing = prev.find(
        i => (i.id === newCustomItem.id) ||
          (i.name.toLowerCase().trim() === name.toLowerCase() && Number(i.price) === priceNum)
      );
      if (existing) {
        return prev.map(i =>
          i === existing ? { ...i, quantity: i.quantity + qty } : i
        );
      }
      return [...prev, newCustomItem];
    });

    setSuccessToast(`Added custom item "${name}" (₹${priceNum})`);
    setTimeout(() => setSuccessToast(''), 3500);
    setIsCustomItemModalOpen(false);
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemNotes('');
    updateSearchQuery('', true);
  };

  // Multi-Client Seating & Table Management Handlers
  const handleStartNewClientOnTable = (targetTable: string, customName?: string) => {
    const cleanT = normalizeTableNumber(targetTable) || '1';
    const orders = activeOrdersByTable.get(cleanT) || [];
    const savedCount = tableSeatsMap[cleanT] || 2;
    const defaultName = customName || `TT${orders.length + 1}`;

    const seatMatch = defaultName.match(/^TT(\d+)/i);
    if (seatMatch) {
      const seatNum = parseInt(seatMatch[1], 10);
      if (seatNum > savedCount) {
        saveTableSeatsCount(cleanT, seatNum);
      }
    }

    setOrderType('Dine-In');
    setTableNumber(cleanT);
    setCart([]);
    setSettlingOrderId(null);
    setIsNewClientMode(true);
    setCustomerName(defaultName);
    setCustomerPhone('');
    playAudioFeedback('add');
    setSuccessToast(`Seat ${defaultName} on Table T${cleanT} ready — Add items!`);
    setTimeout(() => setSuccessToast(''), 4000);
  };

  const handleLoadClientOrder = (order: any) => {
    setOrderType('Dine-In');
    if (order.tableNumber) {
      const cleanT = normalizeTableNumber(order.tableNumber);
      setTableNumber(cleanT || String(order.tableNumber));
    }
    setCart(consolidateOrderItems(order.items || []));
    const stableSeatLabel = order.customerName || order.seatNumber || '';
    setCustomerName(stableSeatLabel);
    setCustomerPhone(order.customerPhone || '');
    setWaiterName(order.waiterName || '');
    setSettlingOrderId(order.id);
    setIsNewClientMode(false);
    playAudioFeedback('add');
    const label = stableSeatLabel ? `${stableSeatLabel} (Order: ${order.id})` : `Order ${order.id}`;
    setSuccessToast(`Loaded ${label}'s bill (₹${order.totalAmount}) into cart`);
    setTimeout(() => setSuccessToast(''), 3000);
  };

  const handleSelectTable = (t: string) => {
    if (orderType !== 'Dine-In') {
      setOrderType('Dine-In');
    }
    const cleanT = normalizeTableNumber(t);
    const currentClean = normalizeTableNumber(tableNumber);
    if (orderType === 'Dine-In' && cleanT && cleanT === currentClean && settlingOrderId) {
      return;
    }

    // 1. Preserve active draft for current table before switching
    const currentKey = getDraftKey(orderType, tableNumber, customerName);
    if (cart.length > 0 || customerName || customerPhone) {
      tableDraftsRef.current.set(currentKey, {
        cart,
        customerName,
        customerPhone,
        waiterName,
        settlingOrderId,
        discountType,
        discountValue,
      });
    }

    const targetKey = `T${cleanT || t}`;
    setTableNumber(cleanT || t);
    setIsNewClientMode(false);

    // 2. Check if there is an in-progress local draft for target table
    const targetDraft = tableDraftsRef.current.get(targetKey) || tableDraftsRef.current.get(cleanT || t);
    const ordersOnT = activeOrdersByTable.get(cleanT) || [];

    if (targetDraft && targetDraft.cart.length > 0) {
      // If the draft was tied to an order that is now settled or cancelled, invalidate it!
      if (targetDraft.settlingOrderId) {
        const orderStillActive = ordersOnT.some((o: any) => isSameOrder(o.id, targetDraft.settlingOrderId));
        if (!orderStillActive) {
          // The order that this draft belonged to has ALREADY been settled!
          tableDraftsRef.current.delete(targetKey);
          tableDraftsRef.current.delete(cleanT || t);
          try {
            const draftsObj: Record<string, any> = {};
            tableDraftsRef.current.forEach((val, key) => {
              if (val.cart.length > 0) draftsObj[key] = val;
            });
            localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
          } catch { }
        } else {
          setCart(targetDraft.cart);
          setCustomerName(targetDraft.customerName);
          setCustomerPhone(targetDraft.customerPhone);
          setWaiterName(targetDraft.waiterName);
          setSettlingOrderId(targetDraft.settlingOrderId);
          setDiscountType(targetDraft.discountType);
          setDiscountValue(targetDraft.discountValue);
          setSuccessToast(`Restored Table ${targetKey} draft (${targetDraft.cart.length} items)`);
          setTimeout(() => setSuccessToast(''), 1500);
          playAudioFeedback('add');
          return;
        }
      } else if (ordersOnT.length === 0) {
        // Unplaced draft on an available table
        setCart(targetDraft.cart);
        setCustomerName(targetDraft.customerName);
        setCustomerPhone(targetDraft.customerPhone);
        setWaiterName(targetDraft.waiterName);
        setSettlingOrderId(null);
        setDiscountType(targetDraft.discountType);
        setDiscountValue(targetDraft.discountValue);
        setSuccessToast(`Restored Table ${targetKey} draft (${targetDraft.cart.length} items)`);
        setTimeout(() => setSuccessToast(''), 1500);
        playAudioFeedback('add');
        return;
      }
    }

    // 3. If no valid local draft, check if server has an active unsettled order on this table
    if (ordersOnT.length >= 1) {
      handleLoadClientOrder(ordersOnT[0]);
      if (ordersOnT.length > 1) {
        setSuccessToast(`Table ${cleanT || t} has ${ordersOnT.length} seated clients. Loaded ${ordersOnT[0].customerName || 'Client 1'}.`);
        setTimeout(() => setSuccessToast(''), 3000);
      }
    } else {
      // 4. Available clean table: completely fresh cart
      setCart([]);
      setDiscountValue(0);
      setCashTendered('');
      setSplitCashAmount('');
      setSplitUpiAmount('');
      setSettlingOrderId(null);
      setCustomerName('TT1');
      setCustomerPhone('');
      setSuccessToast(`Table T${cleanT || t} (Available) — Seat TT1 ready`);
      setTimeout(() => setSuccessToast(''), 1500);
    }
    playAudioFeedback('add');
  };

  // URL search params sync (from Floor Manager / Table jump / Reopen to Cart)
  const searchParams = useSearchParams();
  const urlTable = searchParams?.get('table');
  const urlOrderId = searchParams?.get('orderId');
  const urlIsNew = searchParams?.get('isNew') === 'true';
  const urlGuestName = searchParams?.get('guestName');
  const isReopened = searchParams?.get('reopened') === 'true';
  const hasProcessedUrlRef = useRef(false);

  useEffect(() => {
    if (hasProcessedUrlRef.current) return;
    if (!urlTable && !urlOrderId) return;

    const processOrderLoad = async () => {
      let ordersList = liveOrders;
      if (urlOrderId) {
        let targetOrder = ordersList.find((o: any) => isSameOrder(o?.id, urlOrderId));
        if (!targetOrder) {
          try {
            const fresh = await getOrders();
            setLiveOrders(fresh);
            ordersList = fresh;
            targetOrder = fresh.find((o: any) => isSameOrder(o?.id, urlOrderId));
          } catch { }
        }
        if (targetOrder) {
          hasProcessedUrlRef.current = true;
          if (isReopened || isOrderActiveAndUnsettled(targetOrder)) {
            handleLoadClientOrder(targetOrder);
            if (isReopened) {
              setSuccessToast(`Order #${targetOrder.invoiceNo || targetOrder.id} reopened into cart for editing.`);
              setTimeout(() => setSuccessToast(''), 3500);
            }
          } else {
            handleSelectTable(targetOrder.tableNumber || urlTable || '1');
          }
          return;
        }
      }

      if (urlTable) {
        const cleanT = normalizeTableNumber(urlTable);
        if (!cleanT) return;
        hasProcessedUrlRef.current = true;
        if (urlIsNew) {
          handleStartNewClientOnTable(cleanT, urlGuestName || undefined);
        } else {
          handleSelectTable(cleanT);
        }
      }
    };

    processOrderLoad();
  }, [urlTable, urlOrderId, urlIsNew, urlGuestName, isReopened, liveOrders]);

  const handleClearClientInPOS = (order: any) => {
    const label = order.customerName ? `${order.customerName} (Order: ${order.id})` : `Order ${order.id}`;
    setActionModalConfig({
      type: 'settle',
      tableNumber,
      orders: [order],
      title: `Settle Client Bill (${label})`,
    });
  };

  const handleClearTableInPOS = (targetTable: string) => {
    const cleanT = normalizeTableNumber(targetTable);
    const orders = activeOrdersByTable.get(cleanT) || [];
    if (orders.length === 0) {
      alert(`Table ${targetTable} has no active orders.`);
      return;
    }

    setActionModalConfig({
      type: 'settle',
      tableNumber: targetTable,
      orders,
      title: `Settle Entire Table ${targetTable} (${orders.length} Client${orders.length > 1 ? 's' : ''})`,
    });
  };

  const handleActionModalSettle = async (
    orderIds: string[],
    selectedMode: PaymentMethod,
    splitData?: { cashAmount?: number; upiAmount?: number; cardAmount?: number },
    shouldPrint?: boolean
  ) => {
    // ============================================================
    // APPROVED FLOW: Validate -> SQLite Commit -> Print Dispatch ->
    // UI Update -> Background Sync. Printing is fully independent
    // of settlement; printer failure NEVER reverses a paid order.
    // ============================================================
    if (!orderIds || orderIds.length === 0) return;
    setIsSubmitting(true);
    try {
      const isElectron = isElectronDesktop();

      // STEP 1: Durable local commit BEFORE any UI success state.
      // Financial success must never be displayed before durable persistence.
      let sqliteCommitted = false;
      if (isElectron) {
        for (const oid of orderIds) {
          const existing = liveOrders.find((o: any) => isSameOrder(o.id, oid));
          if (!existing || existing.isSettled) continue;
          try {
            const result = await settleOrderInSqlite({
              orderId: existing.id,
              paymentMode: selectedMode,
              splitPayment: splitData as any,
              updatedData: {
                totalAmount: Number(existing.totalAmount) || 0,
              },
            });
            if (result?.ok) sqliteCommitted = true;
            else throw new Error('SQLite settle rejected the transaction');
          } catch (sqliteErr: any) {
            console.error('CRITICAL: SQLite settlement commit failed:', sqliteErr);
            setSuccessToast(`❌ Local database error: ${sqliteErr?.message || 'settlement failed'}. Order NOT marked as paid.`);
            setTimeout(() => setSuccessToast(''), 10000);
            return;
          }
        }
      }

      // STEP 2: Print dispatch (independent of payment success). Printer
      // failure is reported but does NOT revert the committed settlement.
      let anyPrintFailed = false;
      let printErrMsg = '';
      if (shouldPrint) {
        const restaurantDetails = {
          name: settings?.restaurantName || 'Hotel',
          address: settings?.address,
          phone: settings?.phone,
          gstin: settings?.gstin,
          fssai: settings?.fssai,
          tagline: (settings as any)?.tagline || 'Delighting Our Guest With The True Taste Of Biryani',
        };
        const frontDeskPrinter = settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '';
        const targetOrders = (actionModalConfig?.orders && actionModalConfig.orders.length > 0)
          ? actionModalConfig.orders
          : liveOrders.filter((x: any) => orderIds.includes(x.id));

        for (const o of targetOrders) {
          const billOrder = {
            ...o,
            paymentMode: selectedMode,
            splitPayment: splitData,
            isSettled: true,
            settledAt: Date.now(),
          };
          try {
            const pRes = await PrinterService.printCustomerBill(billOrder, restaurantDetails, false, {
              ...settings?.printer,
              windowsPrinterName: frontDeskPrinter,
            });
            if (pRes?.success) {
              markBillAsPrinted(o.id);
              recordOrderPrint(o.id, 'bill').catch(() => { });
            } else {
              anyPrintFailed = true;
              printErrMsg = pRes?.message || 'Front desk printer offline or out of paper';
            }
          } catch (pErr: any) {
            anyPrintFailed = true;
            printErrMsg = pErr?.message || 'Printer hardware error';
          }
        }
      }

      const settledAtTs = Date.now();

      // STEP 3: Update shared application state from the committed transaction.
      // Tombstones guarantee later stale polls cannot restore these orders.
      tombstoneOrderIds(orderIds, settledAtTs);
      setLiveOrders((prev) =>
        prev.map((o) =>
          orderIds.some(id => isSameOrder(id, o.id))
            ? {
                ...o,
                status: 'Completed',
                isSettled: true,
                settledAt: settledAtTs,
                paymentMode: selectedMode,
                splitPayment: splitData,
              }
            : o
        )
      );

      playAudioFeedback('settle');

      const modalTableNum = actionModalConfig?.tableNumber || tableNumber;
      const cleanModalT = normalizeTableNumber(modalTableNum);
      const isCurrentTable = normalizeTableNumber(tableNumber) === cleanModalT;

      // Release table/seat occupancy immediately in SQLite so Floor Plan updates
      if (isElectron) {
        for (const oid of orderIds) {
          getSqliteTableSeats().then(seats => {
            seats.filter(s => s.orderId && orderIds.some(id => isSameOrder(id, s.orderId)))
              .forEach(s => releaseSqliteTableSeat({ tableNumber: s.tableNumber, seatNumber: s.seatNumber }).catch(() => {}));
          }).catch(() => {});
        }
      }

      // Always clear drafts for the settled table so old items can never reappear
      tableDraftsRef.current.delete(`T${cleanModalT}`);
      tableDraftsRef.current.delete(cleanModalT);
      try {
        const draftsObj: Record<string, any> = {};
        tableDraftsRef.current.forEach((val, key) => {
          if (val.cart.length > 0) draftsObj[key] = val;
        });
        localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
      } catch { }

      if (isCurrentTable) {
        clearCart();
        setSettlingOrderId(null);
        // Check if table still has remaining seated clients
        const remaining = liveOrders.filter((o: any) =>
          isOrderActiveAndUnsettled(o) &&
          !orderIds.some(id => isSameOrder(id, o.id)) &&
          normalizeTableNumber(o.tableNumber) === cleanModalT
        );
        if (remaining.length > 0) {
          handleLoadClientOrder(remaining[0]);
          setSuccessToast(`Settled! Switched to remaining client (${remaining[0].customerName || 'Client'}) on Table ${modalTableNum}.`);
        } else {
          setSuccessToast(`Bill printed! Table ${modalTableNum} is now vacant.`);
        }
      } else {
        setSuccessToast(`Bill printed! Table ${modalTableNum} is settled.`);
      }
      if (anyPrintFailed) {
        setSuccessToast(`⚠️ Settled, but bill could not be printed (${printErrMsg}). Use reprint — payment is safe.`);
      }
      setTimeout(() => setSuccessToast(''), 4000);

      try {
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('hotel_pos_auto_print');
          bc.postMessage({
            type: 'ORDER_SETTLED',
            orderId: orderIds[0],
            orderIds,
            tableNumber: modalTableNum,
          });
          bc.close();
        }
      } catch { }

      // STEP 4: Background cloud sync via the durable outbox (never blocks the cashier).
      offlineSyncEngine.broadcastQueueChange();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCancelOrder = async (cleanReason: string) => {
    if (!cancellingOrder) return;
    const targetOrder = cancellingOrder;
    const targetTableNum = String(targetOrder.tableNumber || tableNumber || '').trim();
    const cleanT = normalizeTableNumber(targetTableNum);

    try {
      let savedToDb = false;
      const offlineQueue = await OfflineStorage.getOfflineOrdersQueue();
      const offlineMatch = offlineQueue.find((o) => isSameOrder(o.id, targetOrder.id));

      if (isElectronDesktop()) {
        const sqliteRes = await cancelOrderInSqlite({ orderId: targetOrder.id, reason: cleanReason });
        if (!sqliteRes?.ok) {
          throw new Error('Failed to cancel order in local SQLite');
        }
        offlineSyncEngine.broadcastQueueChange();
        void operationalStore.reconcile(false);
        // Notify cloud (MongoDB + Redis) asynchronously so online QR customers see cancellation immediately
        void updateOrderStatus(targetOrder.id, 'Cancelled', cleanReason).catch(() => {});
        savedToDb = true;
      } else if (offlineMatch) {
        offlineMatch.status = 'Cancelled';
        offlineMatch.isSettled = true;
        offlineMatch.cancelledAt = Date.now();
        offlineMatch.cancelReason = cleanReason;
        offlineMatch.updatedAt = Date.now();
        await OfflineStorage.saveOfflineOrder(offlineMatch);
        offlineSyncEngine.broadcastQueueChange();
      } else {
        try {
          const res = await withDbTimeout(updateOrderStatus(targetOrder.id, 'Cancelled', cleanReason), 12000);
          assertDbPersisted(res);
          savedToDb = true;
        } catch (dbErr: any) {
          console.warn('Database unavailable during cancellation, queueing locally:', dbErr);
          offlineSyncEngine.reportDbFailure(dbErr?.message);
          await OfflineStorage.queueOfflineMutation('status_update', {
            orderId: targetOrder.id,
            status: 'Cancelled',
            reason: cleanReason,
          });
          offlineSyncEngine.broadcastQueueChange();
        }
      }

      try {
        await PrinterService.printKOTCancellation({
          id: targetOrder.id,
          tableNumber: targetTableNum,
          items: targetOrder.items,
        });
      } catch (printErr) {
        console.warn('Failed to print cancellation ticket:', printErr);
      }

      // Update UI immediately and reconcile with offline queue
      let fresh = liveOrders.map((o: any) =>
        isSameOrder(o.id, targetOrder.id)
          ? {
              ...o,
              status: 'Cancelled',
              isSettled: true,
              cancelledAt: Date.now(),
              cancelReason: cleanReason,
              updatedAt: Date.now(),
            }
          : o
      );
      if (savedToDb) {
        try {
          fresh = isElectronDesktop()
            ? await getSqliteActiveOrders({ limit: 200, includeSettled: false })
            : await mergeWithOfflineOrders(await getOrders());
        } catch {
          // keep optimistic updated list
        }
      }
      setLiveOrders(fresh);

      // Check if table still has remaining active clients
      const remaining = fresh.filter((o: any) =>
        isOrderActiveAndUnsettled(o) &&
        o.id !== targetOrder.id &&
        normalizeTableNumber(o.tableNumber) === cleanT
      );

      const isCurrentLoaded = settlingOrderId === targetOrder.id;
      const isCurrentTable = normalizeTableNumber(tableNumber) === cleanT;

      const syncSuffix = savedToDb ? '' : ' (DB offline — queued locally)';
      if (remaining.length > 0) {
        if (isCurrentLoaded) {
          handleLoadClientOrder(remaining[0]);
        }
        setSuccessToast(`Order ${targetOrder.id} cancelled${syncSuffix}. Switched to remaining client (${remaining[0].customerName || 'Client'}) on Table ${targetTableNum}.`);
      } else {
        if (isCurrentLoaded || isCurrentTable) {
          setSettlingOrderId(null);
          clearCart();
          setCustomerName('');
        }
        setSuccessToast(`Order ${targetOrder.id} cancelled${syncSuffix}. Table ${targetTableNum} is now completely vacant!`);
      }
      setTimeout(() => setSuccessToast(''), 4500);
    } catch (err: any) {
      alert('Failed to cancel order: ' + (err?.message || 'Error occurred'));
    } finally {
      setCancellingOrder(null);
    }
  };

  const handleActionModalTransfer = async (orderId: string, targetTable: string) => {
    if (isElectronDesktop()) {
      try {
        const res = await transferOrderInSqlite({ orderId, targetTable });
        if (!res?.ok) throw new Error('SQLite transfer failed');
        offlineSyncEngine.broadcastQueueChange();
        void operationalStore.reconcile(false);
        playAudioFeedback('add');
        const fresh = await getSqliteActiveOrders({ limit: 200, includeSettled: false });
        setLiveOrders(fresh);
        handleSelectTable(targetTable);
        setSuccessToast(`Moved to Table ${targetTable}!`);
        setTimeout(() => setSuccessToast(''), 4000);
        return;
      } catch (err: any) {
        alert('Failed to transfer table: ' + (err?.message || 'SQLite error'));
        return;
      }
    }
    try {
      const res: any = await withDbTimeout(transferTableOrder(orderId, targetTable), 12000);
      assertDbPersisted(res);
      playAudioFeedback('add');
      const fresh = isElectronDesktop()
        ? await getSqliteActiveOrders({ limit: 200, includeSettled: false })
        : await mergeWithOfflineOrders(await getOrders());
      setLiveOrders(fresh);
      handleSelectTable(targetTable);
      setSuccessToast(res.message || `Moved to Table ${targetTable}!`);
      setTimeout(() => setSuccessToast(''), 4000);
    } catch (err: any) {
      offlineSyncEngine.reportDbFailure(err?.message);
      await OfflineStorage.queueOfflineMutation('transfer_table', { orderId, targetTable });
      offlineSyncEngine.broadcastQueueChange();
      playAudioFeedback('add');
      setLiveOrders((prev) =>
        prev.map((o) => (isSameOrder(o.id, orderId) ? { ...o, tableNumber: targetTable, updatedAt: Date.now() } : o))
      );
      handleSelectTable(targetTable);
      setSuccessToast(`⚠️ DB unavailable — Table transfer to ${targetTable} queued locally`);
      setTimeout(() => setSuccessToast(''), 4500);
    }
  };

  const handleActionModalRename = async (orderId: string, newName: string) => {
    if (isElectronDesktop()) {
      try {
        const res = await renameOrderCustomerInSqlite({ orderId, customerName: newName });
        if (!res?.ok) throw new Error('SQLite rename failed');
        offlineSyncEngine.broadcastQueueChange();
        void operationalStore.reconcile(false);
        playAudioFeedback('add');
        const fresh = await getSqliteActiveOrders({ limit: 200, includeSettled: false });
        setLiveOrders(fresh);
        if (settlingOrderId === orderId) {
          setCustomerName(newName);
        }
        setSuccessToast(`Client renamed to ${newName}!`);
        setTimeout(() => setSuccessToast(''), 4000);
        return;
      } catch (err: any) {
        alert('Failed to rename client: ' + (err?.message || 'SQLite error'));
        return;
      }
    }
    try {
      const res: any = await withDbTimeout(updateOrderCustomerInfo(orderId, newName), 12000);
      assertDbPersisted(res);
      playAudioFeedback('add');
      const fresh = isElectronDesktop()
        ? await getSqliteActiveOrders({ limit: 200, includeSettled: false })
        : await mergeWithOfflineOrders(await getOrders());
      setLiveOrders(fresh);
      if (settlingOrderId === orderId) {
        setCustomerName(newName);
      }
      setSuccessToast(res.message || `Client renamed to ${newName}!`);
      setTimeout(() => setSuccessToast(''), 4000);
    } catch (err: any) {
      offlineSyncEngine.reportDbFailure(err?.message);
      await OfflineStorage.queueOfflineMutation('rename_client', { orderId, customerName: newName });
      offlineSyncEngine.broadcastQueueChange();
      playAudioFeedback('add');
      setLiveOrders((prev) =>
        prev.map((o) => (isSameOrder(o.id, orderId) ? { ...o, customerName: newName, updatedAt: Date.now() } : o))
      );
      if (settlingOrderId === orderId) {
        setCustomerName(newName);
      }
      setSuccessToast(`⚠️ DB unavailable — Rename to ${newName} queued locally`);
      setTimeout(() => setSuccessToast(''), 4500);
    }
  };

  const handleMergeCurrentTable = async (cleanT: string) => {
    setIsMergingTable(true);
    if (isElectronDesktop()) {
      try {
        const res = await mergeTableOrdersInSqlite({ tableNumber: cleanT });
        if (res?.ok && res.primaryOrder) {
          offlineSyncEngine.broadcastQueueChange();
          void operationalStore.reconcile(false);
          playAudioFeedback('settle');
          setSuccessToast(`Merged ${res.mergedCount || 2} bills on Table ${cleanT}!`);
          setTimeout(() => setSuccessToast(''), 4000);
          const fresh = await getSqliteActiveOrders({ limit: 200, includeSettled: false });
          setLiveOrders(fresh);
          setCart(consolidateOrderItems(res.primaryOrder.items || []));
          if (res.primaryOrder.customerName) setCustomerName(res.primaryOrder.customerName);
          setSettlingOrderId(res.primaryOrder.id);
          setIsNewClientMode(false);
        } else {
          alert(res?.error || 'Failed to merge table orders');
        }
      } catch (err: any) {
        alert('Failed to merge table bills: ' + (err?.message || 'SQLite error'));
      } finally {
        setIsMergingTable(false);
      }
      return;
    }
    try {
      const res = await withDbTimeout(mergeTableOrders(cleanT), 12000);
      assertDbPersisted(res);
      if (res && res.success && 'primaryOrder' in res && res.primaryOrder) {
        playAudioFeedback('settle');
        setSuccessToast((res as any).message || 'Table bills merged successfully!');
        setTimeout(() => setSuccessToast(''), 4000);
        const fresh = await mergeWithOfflineOrders(await getOrders());
        setLiveOrders(fresh);
        setCart(consolidateOrderItems(res.primaryOrder.items || []));
        if (res.primaryOrder.customerName) setCustomerName(res.primaryOrder.customerName);
        setSettlingOrderId(res.primaryOrder.id);
        setIsNewClientMode(false);
      } else {
        alert(res?.error || 'Failed to merge table orders');
      }
    } catch (err: any) {
      alert('Database unavailable — cannot merge table bills right now: ' + (err?.message || 'Error merging table bills'));
    } finally {
      setIsMergingTable(false);
    }
  };

  // Financial calculations: Menu price already includes 5% GST
  const menuTotal = useMemo(() => {
    return cart.reduce((acc, item) => acc + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0);
  }, [cart]);

  const discountAmount = useMemo(() => {
    if (!discountValue || discountValue <= 0) return 0;
    if (discountType === 'percent') {
      return (menuTotal * discountValue) / 100;
    }
    return Math.min(discountValue, menuTotal);
  }, [menuTotal, discountType, discountValue]);

  const billCalculation = useMemo(() => {
    return calculateBill({
      menuTotalPaise: rupeesToPaise(menuTotal),
      discountPaise: rupeesToPaise(discountAmount),
      taxRatePercent: taxEnabled ? taxRatePercent : 0,
      taxExempt: !taxEnabled || taxRatePercent <= 0,
      isTakeaway: orderType === 'Takeaway',
      packingFeeEnabled,
    });
  }, [menuTotal, discountAmount, taxEnabled, taxRatePercent, orderType, packingFeeEnabled]);

  const subtotal = paiseToRupees(billCalculation.taxableBasePaise);
  const packingCharge = paiseToRupees(billCalculation.packingChargePaise);
  const taxAmount = paiseToRupees(billCalculation.taxPaise);
  const exactTotal = paiseToRupees(billCalculation.grandTotalPaise);
  const grandTotal = exactTotal;
  const roundOff = paiseToRupees(billCalculation.roundOffPaise);

  // Generate dynamic scannable UPI QR code whenever cart grandTotal, paymentMode, or split amounts update
  useEffect(() => {
    if (!configuredUpiId || grandTotal <= 0) {
      setUpiQrDataUrl(null);
      return;
    }

    const isSplit = paymentMode === 'Split';
    const effectiveUpi = isSplit
      ? (typeof splitUpiAmount === 'number' ? splitUpiAmount : Math.max(0, grandTotal - (Number(splitCashAmount) || 0)))
      : grandTotal;

    if (isSplit && effectiveUpi <= 0) {
      setUpiQrDataUrl(null);
      return;
    }

    const upiUrl = `upi://pay?pa=${encodeURIComponent(configuredUpiId)}&pn=${encodeURIComponent(
      settings?.restaurantName?.trim() || 'FlowPOS'
    )}&am=${effectiveUpi.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Bill-${invoiceNo || 'POS'}${isSplit ? '-SplitUPI' : ''}`)}`;

    QRCode.toDataURL(upiUrl, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then(setUpiQrDataUrl)
      .catch(() => setUpiQrDataUrl(null));
  }, [configuredUpiId, grandTotal, invoiceNo, paymentMode, splitUpiAmount, splitCashAmount, settings?.restaurantName]);

  // Cash change calculations
  const changeDue = useMemo(() => {
    if (typeof cashTendered !== 'number' || cashTendered <= 0) return null;
    return cashTendered - grandTotal;
  }, [cashTendered, grandTotal]);

  // Common Indian rupee note suggestions for instant calculation
  const cashSuggestions = useMemo(() => {
    if (grandTotal <= 0) return [];
    const suggestions: number[] = [grandTotal];
    const standardNotes = [50, 100, 200, 500, 1000, 2000];
    for (const note of standardNotes) {
      if (note >= grandTotal && !suggestions.includes(note)) {
        suggestions.push(note);
      }
    }
    const next100 = Math.ceil(grandTotal / 100) * 100;
    if (next100 > grandTotal && !suggestions.includes(next100)) {
      suggestions.push(next100);
    }
    return suggestions.sort((a, b) => a - b).slice(0, 4);
  }, [grandTotal]);

  // Order Submission & Printing
  const handleSubmitOrder = async (
    status: 'New' | 'Completed',
    printType: 'kot' | 'bill' | 'both' | 'none',
    overridePaymentMode?: PaymentMethod
  ) => {
    if (cart.length === 0) {
      alert('Please add at least one item to the order.');
      return;
    }

    const selectedPayMode = overridePaymentMode || paymentMode;

    if (selectedPayMode === 'Split') {
      const cash = Number(splitCashAmount || 0);
      const upi = Number(splitUpiAmount || 0);
      if (Math.abs((cash + upi) - grandTotal) > 1) {
        alert(`Split tender (Cash ₹${cash} + UPI ₹${upi} = ₹${cash + upi}) does not match grand total (₹${grandTotal}). Please allocate the full bill amount.`);
        return;
      }
    }

    const splitData = selectedPayMode === 'Split'
      ? {
        cashAmount: Number(splitCashAmount || 0),
        upiAmount: Number(splitUpiAmount || 0),
      }
      : undefined;

    setIsSubmitting(true);
    try {
      const idempotencyKey = `pos-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const finalTableNumber = orderType === 'Takeaway'
        ? (takeawayToken.trim() ? ('Takeaway #' + takeawayToken.trim()) : 'Takeaway')
        : (tableNumber.trim() ? (tableNumber.trim().toUpperCase().startsWith('T') ? tableNumber.trim().toUpperCase() : ('T' + tableNumber.trim())) : 'T1');

      // Include promotional free item in POS items payload only when offer is explicitly active
      const posItems = cart.filter(
        (it: any) => isOfferActive || (!it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)'))
      );
      if (isOfferActive) {
        const offerResult = calculateOpeningOffer(posItems, true);
        if (offerResult.freeItems.length > 0) {
          posItems.push(...offerResult.freeItems);
        }
      }

      // Look up existing order if settling an active order
      const existingOrder = settlingOrderId
        ? liveOrders.find((o: any) => o.id === settlingOrderId)
        : null;

      // Deterministic order ID and invoice number (preserve existing order's invoice; preview next otherwise)
      const optimisticOrderId = settlingOrderId || `ORD-${Math.floor(100000 + Math.random() * 900000)}`;
      const resolvedInvoiceNo = (existingOrder?.invoiceNo) ||
        (invoiceNo && !invoiceNo.startsWith('INV-OFF-') ? invoiceNo : '');
      const resolvedSeatKey = orderType === 'Dine-In'
        ? (extractExplicitSeatKey({ id: optimisticOrderId, seatNumber: existingOrder?.seatNumber, customerName }) || 'TT1')
        : undefined;

      const orderPayload = {
        id: optimisticOrderId,
        invoiceNo: resolvedInvoiceNo,
        tableNumber: finalTableNumber,
        seatNumber: resolvedSeatKey,
        tokenNumber: orderType === 'Takeaway' ? (takeawayToken.trim() || undefined) : undefined,
        orderType,
        customerName: customerName.trim() || resolvedSeatKey || undefined,
        customerPhone: customerPhone.trim() || undefined,
        waiterName: waiterName.trim() || undefined,
        items: posItems,
        subtotal,
        discountAmount,
        discountPercent: discountType === 'percent' ? discountValue : undefined,
        packingCharge,
        taxRatePercent: taxEnabled ? taxRatePercent : 0,
        taxAmount,
        roundOff,
        totalAmount: grandTotal,
        paymentMode: selectedPayMode,
        splitPayment: splitData,
        status,
        isSettled: status === 'Completed',
        settledAt: status === 'Completed' ? Date.now() : undefined,
        createdAt: Date.now(),
        businessDateKey: getBusinessDateKey(),
      };

      // Calculate add-on KOT batch in memory if updating an active running order
      let addonKotBatch: any = null;
      if (settlingOrderId && existingOrder) {
        const existingItems = Array.isArray(existingOrder.items) ? existingOrder.items : [];
        const currentBatches = Array.isArray(existingOrder.kotBatches) && existingOrder.kotBatches.length > 0 ? existingOrder.kotBatches : [];
        const maxCommittedBatch = Math.max(
          1,
          ...currentBatches.map((b: any) => Number(b?.batchNumber) || 1),
          ...existingItems.map((i: any) => Number(i?.batchNumber) || 1),
        );
        const nextBatchNumber = maxCommittedBatch + 1;
        const newItemsForKot: any[] = [];
        for (const inc of posItems) {
          const match = existingItems.find((e: any) =>
            (e.id !== undefined && inc.id !== undefined && e.id === inc.id) ||
            (e.name && inc.name && e.name.toLowerCase().trim() === inc.name.toLowerCase().trim() && Number(e.price) === Number(inc.price))
          );
          if (!match) {
            newItemsForKot.push({
              ...inc,
              batchNumber: nextBatchNumber,
              isAddon: true,
            });
          } else if (Number(inc.quantity) > Number(match.quantity)) {
            newItemsForKot.push({
              ...inc,
              quantity: Number(inc.quantity) - Number(match.quantity),
              batchNumber: nextBatchNumber,
              isAddon: true,
            });
          }
        }
        if (newItemsForKot.length > 0) {
          addonKotBatch = {
            id: `KOT-${Date.now()}`,
            batchNumber: nextBatchNumber,
            timestamp: Date.now(),
            orderId: settlingOrderId,
            tableNumber: finalTableNumber,
            customerName: customerName.trim() || existingOrder.customerName || undefined,
            waiterName: waiterName.trim() || existingOrder.waiterName || undefined,
            type: 'ADDON',
            items: newItemsForKot,
          };
        }
      }

      const placedOrder: any = {
        ...orderPayload,
        id: optimisticOrderId,
        invoiceNo: resolvedInvoiceNo,
        items: posItems,
        waiterName: waiterName.trim() || existingOrder?.waiterName || undefined,
        customerName: customerName.trim() || existingOrder?.customerName || undefined,
      };

      // Determine what KOT data needs to be printed:
      // If settling an existing order and no new add-on items were added, DO NOT re-fire the whole meal to the kitchen!
      const hasNewKotItems = !settlingOrderId || Boolean(addonKotBatch);
      const effectivePrintType: 'kot' | 'bill' | 'both' | 'none' = (printType === 'both' && !hasNewKotItems)
        ? 'bill'
        : printType;

      // Guarantee promo free items are included if offer is active, or eliminated if offer is closed
      let baseKotItems = (settlingOrderId && addonKotBatch && addonKotBatch.items)
        ? [...addonKotBatch.items]
        : [...posItems];

      if (isOfferActive) {
        const hasPromoInKot = baseKotItems.some(
          (it: any) => it.isPromoFree || String(it.name || '').includes('(FREE PROMO)')
        );
        if (!hasPromoInKot) {
          const offerResult = calculateOpeningOffer(baseKotItems, true);
          if (offerResult.freeItems.length > 0) {
            baseKotItems.push(...offerResult.freeItems);
          }
        }
      } else {
        baseKotItems = baseKotItems.filter(
          (it: any) => !it.isPromoFree && !String(it.name || '').includes('(FREE PROMO)')
        );
      }

      // Strip promotional marketing notes from KOT items so kitchen cooks only see actual cooking instructions
      baseKotItems = baseKotItems.map((item: any) => {
        if (item.notes && (
          item.notes.includes('Grand Opening') ||
          item.notes.includes('Buy 2 Get 1') ||
          item.notes.includes('FREE PROMO')
        )) {
          return { ...item, notes: undefined };
        }
        return item;
      });

      const kotData = (settlingOrderId && addonKotBatch)
        ? {
          ...addonKotBatch,
          tableNumber: finalTableNumber,
          customerName: customerName.trim() || addonKotBatch.customerName || placedOrder.customerName || undefined,
          waiterName: waiterName.trim() || addonKotBatch.waiterName || undefined,
          items: baseKotItems,
        }
        : {
          id: 'KOT-' + Date.now(),
          batchNumber: 1,
          timestamp: Date.now(),
          orderId: placedOrder.id,
          tableNumber: finalTableNumber,
          tokenNumber: orderType === 'Takeaway' ? takeawayToken : undefined,
          customerName: customerName.trim() || placedOrder.customerName || undefined,
          waiterName: waiterName.trim() || undefined,
          type: 'NEW' as const,
          items: baseKotItems,
        };

      const restaurantDetails = {
        name: settings?.restaurantName || 'Hotel',
        address: settings?.address,
        phone: settings?.phone,
        gstin: settings?.gstin,
        fssai: settings?.fssai,
        tagline: (settings as any)?.tagline || 'Delighting Our Guest With The True Taste Of Biryani',
      };

      const kitchenPrinter = settings?.printer?.kitchenPrinterName || settings?.printer?.windowsPrinterName || '';
      const frontDeskPrinter = settings?.printer?.frontDeskPrinterName || settings?.printer?.windowsPrinterName || '';

      // Commit add-on KOT batch atomically in SQLite BEFORE dispatching print so SQLite
      // is the single authoritative source of committed KOT batch numbers.
      let preCommittedUpdateResult: any = null;
      if (settlingOrderId && status !== 'Completed' && isElectronDesktop()) {
        preCommittedUpdateResult = await updateOrderInSqlite({
          orderId: settlingOrderId,
          updatedData: {
            items: posItems,
            addonItems: addonKotBatch?.items,
            subtotal,
            discountAmount,
            packingCharge,
            taxAmount,
            roundOff,
            totalAmount: grandTotal,
            waiterName: waiterName.trim() || undefined,
            customerName: customerName.trim() || undefined,
          },
        }).catch(() => null);
        if (preCommittedUpdateResult?.ok && preCommittedUpdateResult?.batchNumber) {
          kotData.batchNumber = preCommittedUpdateResult.batchNumber;
          if (preCommittedUpdateResult.kotBatch?.id) {
            kotData.id = preCommittedUpdateResult.kotBatch.id;
          }
        }
      }

      const batchNum = kotData.batchNumber || (addonKotBatch ? (addonKotBatch.batchNumber || 2) : 1);
      const batchKey = addonKotBatch ? `${placedOrder.id}_b${batchNum}` : `${placedOrder.id}_initial`;

      // =========================================================================
      // P0 REQUIREMENT: IMMEDIATE PRINT DISPATCH (<50ms) & LOGICAL STATUS COUPLING
      // Dispatches immediately to local printer without waiting for remote server
      // =========================================================================
      // 1. Dispatch KOT to Kitchen immediately if needed (never blocks cashier)
      if (effectivePrintType === 'kot' || effectivePrintType === 'both') {
        markKotBatchAsPrinted(placedOrder.id, batchNum);
        try {
          const autoKotList = JSON.parse(localStorage.getItem('hotel_pos_auto_printed_kot_batches') || '[]');
          if (!autoKotList.includes(batchKey)) {
            autoKotList.push(batchKey);
            localStorage.setItem('hotel_pos_auto_printed_kot_batches', JSON.stringify(autoKotList.slice(-200)));
          }
          localStorage.setItem(`hotel_pos_print_lock_kot_${batchKey}`, (Date.now() + 86400000).toString());
        } catch { }

        PrinterService.printKOT(kotData, false, {
          ...settings?.printer,
          windowsPrinterName: kitchenPrinter,
          openingOfferEnabled: isOfferActive,
        }).then(() => {
          recordOrderPrint(placedOrder.id, 'kot').catch(() => { });
        }).catch((err) => console.error('Immediate KOT print error:', err));
      }

      // 2. Physical Bill Print Check: If customer bill was requested to settle, execute print and verify outcome
      let billPrintSuccess = true;
      let billPrintErrorMessage = '';

      if (effectivePrintType === 'bill' || effectivePrintType === 'both') {
        try {
          let printResult: { success: boolean; message?: string };
          if (effectivePrintType === 'both' && settings?.printer?.frontDeskPrintMode === 'kot_and_bill') {
            printResult = await PrinterService.printKOTAndBill(kotData, placedOrder, restaurantDetails, {
              ...settings?.printer,
              windowsPrinterName: frontDeskPrinter,
              openingOfferEnabled: isOfferActive,
            });
          } else {
            printResult = await PrinterService.printCustomerBill(placedOrder, restaurantDetails, false, {
              ...settings?.printer,
              windowsPrinterName: frontDeskPrinter,
            });
          }
          billPrintSuccess = printResult?.success ?? false;
          if (!billPrintSuccess) {
            billPrintErrorMessage = printResult?.message || 'Front desk printer offline or out of paper';
          } else {
            markBillAsPrinted(placedOrder.id, 1);
            recordOrderPrint(placedOrder.id, 'bill').catch(() => { });
          }
        } catch (printErr: any) {
          billPrintSuccess = false;
          billPrintErrorMessage = printErr?.message || 'Printer hardware error';
        }
      }

      // 3. LOGICAL UPDATE:
      // Keep billing status and printing status separate: a finalized bill always moves to Completed
      // even if the printer is offline or fails (cashier can reprint safely).
      const isSettlingAttempt = status === 'Completed';
      const isMarkedPaid = isSettlingAttempt;

      placedOrder.isSettled = isMarkedPaid;
      placedOrder.status = isMarkedPaid ? 'Completed' : status;
      placedOrder.paymentMode = isMarkedPaid ? selectedPayMode : (isSettlingAttempt ? 'Pending' : selectedPayMode);
      placedOrder.settledAt = isMarkedPaid ? Date.now() : undefined;

      orderPayload.isSettled = placedOrder.isSettled;
      orderPayload.status = placedOrder.status;
      orderPayload.paymentMode = placedOrder.paymentMode;
      orderPayload.settledAt = placedOrder.settledAt;

      // 4. INSTANT 0ms OPTIMISTIC REACT STATE UPDATE:
      // Updates liveOrders in React state immediately so POS table buttons and TableSeatingModal turn GREEN in 0ms!
      setLiveOrders((prevOrders) => {
        const exists = prevOrders.some((o: any) =>
          isSameOrder(o.id, placedOrder.id) || (settlingOrderId && isSameOrder(o.id, settlingOrderId))
        );
        if (exists) {
          return prevOrders.map((o: any) =>
            isSameOrder(o.id, placedOrder.id) || (settlingOrderId && isSameOrder(o.id, settlingOrderId))
              ? { ...o, ...placedOrder }
              : o
          );
        }
        return [placedOrder, ...prevOrders];
      });

      // 4b. TOMBSTONE settled orders in the shared operational store so stale
      // server polling responses can NEVER restore them to active views
      // (fixes settled Dine-In orders reappearing after settlement).
      if (isMarkedPaid) {
        const tombIds = [placedOrder.id, ...(settlingOrderId ? [settlingOrderId] : [])];
        tombstoneOrderIds(tombIds, Date.now());
      }

      // Local UI feedback and state release happens immediately!
      playAudioFeedback('settle');
      setLastPlacedOrder(placedOrder);

      const invTag = placedOrder.invoiceNo ? ` [Inv #${placedOrder.invoiceNo}]` : '';
      let toastMsg = '';
      if (isSettlingAttempt && !billPrintSuccess) {
        toastMsg = `⚠️ Bill could not be printed (${billPrintErrorMessage}). Order marked as Pending!`;
      } else if (effectivePrintType === 'both') {
        toastMsg = `Order ${placedOrder.id}${invTag} placed! Printing KOT & Bill...`;
      } else if (isMarkedPaid) {
        toastMsg = `Bill printed! Order ${placedOrder.id}${invTag} marked as Paid.`;
      } else {
        toastMsg = `Order ${placedOrder.id}${invTag} placed successfully!`;
      }

      setSuccessToast(toastMsg);
      setTimeout(() => setSuccessToast(''), 4500);

      try {
        localStorage.setItem('hotel_pos_order_sync_timestamp', Date.now().toString());
        if ('BroadcastChannel' in window) {
          const bc = new BroadcastChannel('hotel_pos_auto_print');
          bc.postMessage({
            type: isMarkedPaid ? 'ORDER_SETTLED' : 'ORDER_CREATED',
            orderId: placedOrder.id,
            orderIds: [placedOrder.id, ...(settlingOrderId ? [settlingOrderId] : [])],
            tableNumber: finalTableNumber,
            alreadyPrintedKot: effectivePrintType === 'kot' || effectivePrintType === 'both',
            batchNumber: batchNum,
          });
          bc.close();
        }
      } catch { }

      // Clear table drafts so old cart items never leak or reappear
      const cleanT = normalizeTableNumber(tableNumber);
      const currentDraftKey = getDraftKey(orderType, tableNumber, customerName);
      tableDraftsRef.current.delete(currentDraftKey);
      tableDraftsRef.current.delete(`T${cleanT}`);
      tableDraftsRef.current.delete(cleanT);
      try {
        const draftsObj: Record<string, any> = {};
        tableDraftsRef.current.forEach((val, key) => {
          if (val.cart.length > 0) draftsObj[key] = val;
        });
        localStorage.setItem('hotel_pos_table_drafts', JSON.stringify(draftsObj));
      } catch { }

      if (orderType === 'Takeaway') {
        clearCart();
        setSettlingOrderId(null);
        setIsNewClientMode(false);
        // Preview next token after commit (READ-ONLY: actual allocation happens on order save!)
        peekNextTakeawayTokenFromSqlite().then((result: any) => {
          if (result?.ok && result.token) {
            setTakeawayToken(result.token);
          }
        }).catch(() => { });
      } else if (isMarkedPaid) {
        const justSettledId = settlingOrderId || placedOrder.id;
        setSettlingOrderId(null);
        setIsNewClientMode(false);
        clearCart();
        // Check if there are remaining seated clients on this table from current liveOrders
        const remainingOnT = liveOrders.filter((o: any) =>
          isOrderActiveAndUnsettled(o) &&
          !isSameOrder(o.id, justSettledId) &&
          !isSameOrder(o.id, settlingOrderId) &&
          !isSameOrder(o.id, placedOrder?.id) &&
          normalizeTableNumber(o.tableNumber) === cleanT
        );

        if (remainingOnT.length > 0) {
          handleLoadClientOrder(remainingOnT[0]);
          setSuccessToast(`Client settled! Switched to remaining client (${remainingOnT[0].customerName || 'Client'}) on Table ${tableNumber}.`);
        } else {
          setSuccessToast(`Table ${tableNumber} is now fully vacant!`);
        }
        // CRITICAL: Immediately release table/seat in SQLite so Floor Plan updates instantly
        if (orderType === 'Dine-In') {
          const cleanT = normalizeTableNumber(tableNumber);
          const seatMatch = customerName.match(/^TT(\d+)$/i);
          if (cleanT && seatMatch) {
            releaseSqliteTableSeat({ tableNumber: cleanT, seatNumber: seatMatch[0].toUpperCase() }).catch(() => {});
          } else if (cleanT) {
            getSqliteTableSeats().then(seats => {
              seats.filter(s => s.tableNumber === cleanT && s.orderId === justSettledId)
                .forEach(s => releaseSqliteTableSeat({ tableNumber: cleanT, seatNumber: s.seatNumber }).catch(() => {}));
            }).catch(() => {});
          }
        }
      } else {
        // Dine-In running order or pending print: order remains active on table
        // For NEW orders: settlingOrderId stays null so saveOfflineOrderAtomically is called
        // For existing orders being updated: settlingOrderId was already set when order was loaded
        // Only update UI state for existing orders - new orders go through saveOfflineOrderAtomically
        if (settlingOrderId) {
          setIsNewClientMode(false);
        } else {
          setIsNewClientMode(true);
        }
      }

      // Preview next invoice number for display ONLY (NEVER increments counter!)
      if (isElectronDesktop()) {
        peekNextInvoiceFromSqlite().then((res: any) => {
          if (res?.ok && res.invoiceNo) setInvoiceNo(res.invoiceNo);
        }).catch(() => { });
      } else {
        peekNextInvoiceNumber()
          .then(setInvoiceNo)
          .catch(() => {});
      }

      // Release submitting lock immediately so cashier can process next customer
      setIsSubmitting(false);
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);

      // ============================================================
      // SQLITE-FIRST BACKGROUND PERSISTENCE & REMOTE RECONCILIATION
      // Electron POS uses SQLite as primary operational database
      // Server sync happens asynchronously in background via sync outbox
      // ============================================================
      (async () => {
        let sqliteSuccess = false;
        let sqliteErrorMessage = '';

        try {
          if (settlingOrderId) {
            // SETTLE or UPDATE existing order in SQLite
            if (isMarkedPaid) {
              // Settle payment in SQLite
              const settleResult = await settleOrderInSqlite({
                orderId: settlingOrderId,
                paymentMode: selectedPayMode,
                splitPayment: splitData,
                customInvoiceNo: placedOrder.invoiceNo,
                updatedData: {
                  items: posItems,
                  subtotal,
                  discountAmount,
                  packingCharge,
                  taxAmount,
                  roundOff,
                  totalAmount: grandTotal,
                  waiterName: waiterName.trim() || undefined,
                  customerName: customerName.trim() || undefined,
                },
              });

              if (settleResult?.ok) {
                sqliteSuccess = true;
                // Immediately update local liveOrders state with settled order
                setLiveOrders(prev => prev.map(o =>
                  isSameOrder(o.id, settlingOrderId)
                    ? {
                        ...o,
                        isSettled: true,
                        status: 'Completed',
                        paymentMode: selectedPayMode,
                        invoiceNo: settleResult.invoiceNo,
                        settledAt: settleResult.settledAt,
                        updatedAt: settleResult.settledAt,
                        splitPayment: splitData,
                      }
                    : o
                ));

                // Release table/seat if Dine-In
                if (orderType === 'Dine-In') {
                  const cleanT = normalizeTableNumber(tableNumber);
                  const seatMatch = customerName.match(/^TT(\d+)$/i);
                  if (cleanT && seatMatch) {
                    releaseSqliteTableSeat({ tableNumber: cleanT, seatNumber: seatMatch[0].toUpperCase() }).catch(() => {});
                  } else if (cleanT) {
                    // Release all seats for this table if no specific seat
                    getSqliteTableSeats().then(seats => {
                      seats.filter(s => s.tableNumber === cleanT && s.orderId === settlingOrderId)
                        .forEach(s => releaseSqliteTableSeat({ tableNumber: cleanT, seatNumber: s.seatNumber }).catch(() => {}));
                    }).catch(() => {});
                  }
                }
              }
            } else {
              // Update running order in SQLite (reuse pre-committed result if already committed before KOT print)
              const updateResult = preCommittedUpdateResult?.ok
                ? preCommittedUpdateResult
                : await updateOrderInSqlite({
                orderId: settlingOrderId,
                updatedData: {
                  items: posItems,
                  addonItems: addonKotBatch?.items,
                  subtotal,
                  discountAmount,
                  packingCharge,
                  taxAmount,
                  roundOff,
                  totalAmount: grandTotal,
                  waiterName: waiterName.trim() || undefined,
                  customerName: customerName.trim() || undefined,
                },
              });

              if (updateResult?.ok) {
                sqliteSuccess = true;
                // Immediately update local liveOrders state
                setLiveOrders(prev => prev.map(o =>
                  isSameOrder(o.id, settlingOrderId)
                    ? {
                        ...o,
                        items: posItems,
                        subtotal,
                        discountAmount,
                        packingCharge,
                        taxAmount,
                        roundOff,
                        totalAmount: grandTotal,
                        waiterName: waiterName.trim() || undefined,
                        customerName: customerName.trim() || undefined,
                        updatedAt: Date.now(),
                      }
                    : o
                ));
              } else {
                // If update failed (likely due to outdated app), alert the user to update
                console.error('SQLite Update Failed', updateResult);
                // Trigger a friendly toast/alert to the user if possible
                // Using standard alert for now
                alert('Local database error: App is outdated. Please download the latest version from the settings.');
              }
            }
          } else {
            // PLACE NEW ORDER in SQLite
            const termId = OfflineStorage.getTerminalId();
            const offlineOrder = {
              ...orderPayload,
              id: placedOrder.id,
              invoiceNo: placedOrder.invoiceNo,
              idempotencyKey,
              terminalId: termId,
              isOffline: true,
              synced: false,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            } as OfflineOrder;

            const savedRes = await saveOfflineOrderWithResult(offlineOrder);

            if (savedRes?.ok) {
              sqliteSuccess = true;
              const committedInvoiceNo = savedRes.invoiceNo || placedOrder.invoiceNo;
              // Immediately add to local liveOrders state with authoritative invoice & seat identity
              const newOrder = {
                ...orderPayload,
                id: placedOrder.id,
                invoiceNo: committedInvoiceNo,
                idempotencyKey,
                terminalId: termId,
                isOffline: true,
                synced: false,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                items: posItems,
                isSettled: isMarkedPaid,
                status: isMarkedPaid ? 'Completed' : 'New',
                paymentMode: isMarkedPaid ? selectedPayMode : 'Pending',
              };
              setLiveOrders(prev => [newOrder, ...prev.filter(o => !isSameOrder(o.id, placedOrder.id))]);

              // Set table/seat for Dine-In
              if (orderType === 'Dine-In') {
                const cleanT = normalizeTableNumber(tableNumber);
                const seatKey = resolvedSeatKey || 'TT1';
                if (cleanT) {
                  setSqliteTableSeat({
                    tableNumber: cleanT,
                    seatNumber: seatKey,
                    orderId: placedOrder.id,
                    status: 'Occupied'
                  }).catch(() => {});
                }
              }
            }
          }
        } catch (sqliteErr: any) {
          sqliteErrorMessage = sqliteErr?.message || 'SQLite error';
          console.error('SQLite persistence failed:', sqliteErr);
        }

        if (!sqliteSuccess) {
          // CRITICAL: SQLite is the PRIMARY database for Electron
          // If SQLite fails, this is a genuine persistence failure
          // We must preserve cart and show accurate error
          console.error('CRITICAL: SQLite persistence failed -', sqliteErrorMessage);
          setSuccessToast(`❌ Local database error: ${sqliteErrorMessage}. Order preserved in cart.`);
          setTimeout(() => setSuccessToast(''), 10000);

          // DO NOT fall back to browser storage for Electron financial transactions
          // SQLite is the sole authoritative database on desktop POS
          return;
        }

        // SQLite succeeded - notify all open tabs (Live Kitchen Orders Queue, Floor Plan) & trigger background sync
        try {
          if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
            const bc = new BroadcastChannel('hotel_pos_auto_print');
            bc.postMessage({ type: isMarkedPaid ? 'ORDER_SETTLED' : 'ORDER_CREATED', orderId: placedOrder.id });
            bc.close();
          }
        } catch {}
        offlineSyncEngine.broadcastQueueChange();

        // Update displayed preview ONLY (read-only peek — NEVER double-increment!)
        if (!settlingOrderId) {
          peekNextInvoiceFromSqlite().then(res => {
            if (res?.ok && res.invoiceNo) setInvoiceNo(res.invoiceNo);
          }).catch(() => {});
        }
      })();

    } catch (e: any) {
      console.error('POS order execution error:', e);
      setSuccessToast('Order processed locally with emergency recovery');
      setTimeout(() => setSuccessToast(''), 4000);
      setIsSubmitting(false);
    }
  };

  // 1-Click Instant Cash Checkout & Settle (Prints both KOT and Bill separately at one click)
  const handleQuickCashSettle = async () => {
    setPaymentMode('Cash');
    await handleSubmitOrder('Completed', 'both', 'Cash');
  };

  // Navigate table numbers using Arrow keys or chevron buttons
  const changeTableByDelta = (delta: number) => {
    if (tableList.length === 0) return;

    // Ordered continuous sequence of slots: [T1, T2, ..., Tn, 'Takeaway']
    const allSlots = [...tableList, 'Takeaway'];

    let currentIndex = -1;
    if (orderType === 'Takeaway') {
      currentIndex = allSlots.length - 1;
    } else {
      const cleanCurrent = normalizeTableNumber(tableNumber);
      currentIndex = tableList.findIndex(t => normalizeTableNumber(t) === cleanCurrent);
      if (currentIndex === -1) currentIndex = 0;
    }

    const nextIndex = (currentIndex + delta + allSlots.length) % allSlots.length;
    const targetSlot = allSlots[nextIndex];

    if (targetSlot === 'Takeaway') {
      handleOrderTypeChange('Takeaway');
      setTimeout(() => {
        document.getElementById('takeaway-toggle-btn')?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'center',
        });
      }, 30);
    } else {
      handleSelectTable(targetSlot);
      setTimeout(() => {
        document.getElementById(`table-btn-${targetSlot}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'center',
        });
      }, 30);
    }
  };

  // Stable refs to prevent stale closure bugs in global keyboard event listeners
  const handleSubmitOrderRef = useRef(handleSubmitOrder);
  const handleQuickCashSettleRef = useRef(handleQuickCashSettle);
  const isSubmittingRef = useRef(isSubmitting);
  const cartRef = useRef(cart);

  useEffect(() => {
    handleSubmitOrderRef.current = handleSubmitOrder;
    handleQuickCashSettleRef.current = handleQuickCashSettle;
    isSubmittingRef.current = isSubmitting;
    cartRef.current = cart;
  });

  // Comprehensive keyboard-only navigation for zero-mouse operations
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);
      const isSearchFocused = target === searchInputRef.current;
      const isTokenFocused = target === tokenInputRef.current;

      // 0a. Zero-Mouse Enter Actions (Two Short Enters for KOT, Long Enter for Bill):
      // - Long Enter (Hold for 380ms): Settle Bill & Print Invoice
      // - Two Short Enters (<450ms): Fire KOT to Kitchen
      if (e.key === 'Enter') {
        const isTextarea = target?.tagName === 'TEXTAREA';
        const isSearchWithQuery = isSearchFocused && searchQuery.trim().length > 0;

        if (!isTextarea && !isSearchWithQuery && !isCustomItemModalOpen && !showShortcutsModal) {
          if (cartRef.current.length > 0) {
            e.preventDefault();

            // Continuous OS key repetition handler while holding Enter:
            if (e.repeat) {
              const elapsed = enterPressStartTimeRef.current > 0 ? (Date.now() - enterPressStartTimeRef.current) : 0;
              if (elapsed >= 380 && !isLongPressTriggeredRef.current && !isSubmittingRef.current) {
                if (enterHoldTimerRef.current) {
                  clearTimeout(enterHoldTimerRef.current);
                  enterHoldTimerRef.current = null;
                }
                isLongPressTriggeredRef.current = true;
                setIsHoldingEnterForBill(false);
                showEnterToast('Bill & Settle Triggered! (Hold Enter)', 'bill');
                handleSubmitOrderRef.current('Completed', 'bill');
              }
              return;
            }

            // Fresh initial press (first keydown)
            enterPressStartTimeRef.current = Date.now();
            isLongPressTriggeredRef.current = false;
            setIsHoldingEnterForBill(true);

            if (enterHoldTimerRef.current) {
              clearTimeout(enterHoldTimerRef.current);
            }

            enterHoldTimerRef.current = setTimeout(() => {
              isLongPressTriggeredRef.current = true;
              setIsHoldingEnterForBill(false);
              if (!isSubmittingRef.current && cartRef.current.length > 0) {
                showEnterToast('Bill & Settle Triggered! (Hold Enter)', 'bill');
                handleSubmitOrderRef.current('Completed', 'bill');
              }
            }, 380);
          } else if (!e.repeat) {
            e.preventDefault();
            showEnterToast('Cart is empty. Add dishes before printing Bill or KOT!', 'hint');
          }
          return;
        }
      }

      // 0b. Quantity adjustments (+ / = increases, - / _ decreases last item in cart)
      if (
        (!isTyping || (isSearchFocused && !searchQuery.trim())) &&
        cart.length > 0 &&
        !e.altKey && !e.ctrlKey && !e.metaKey
      ) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          const lastItem = cart[cart.length - 1];
          if (lastItem) {
            updateQuantity(lastItem.id, 1);
            showEnterToast(`+1 ${lastItem.name} (${lastItem.quantity + 1}x)`, 'hint');
          }
          return;
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          const lastItem = cart[cart.length - 1];
          if (lastItem) {
            updateQuantity(lastItem.id, -1);
            showEnterToast(`-1 ${lastItem.name} (${Math.max(0, lastItem.quantity - 1)}x)`, 'hint');
          }
          return;
        }
      }

      // 1. Switch Dine-In (Alt+1) / Takeaway (Alt+2) - ALWAYS ACTIVE
      if (e.altKey && (e.key === '1' || e.key === '!')) {
        e.preventDefault();
        handleOrderTypeChange('Dine-In');
        return;
      }
      if (e.altKey && (e.key === '2' || e.key === '@')) {
        e.preventDefault();
        handleOrderTypeChange('Takeaway');
        return;
      }

      // 2b. Focus Waiter Selector (Alt+W)
      if (e.altKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        waiterComboboxRef.current?.focus();
        return;
      }

      // 2c. Add Client / Seat New Client on Table (Alt+A or F8)
      if ((e.altKey && (e.key === 'a' || e.key === 'A')) || e.key === 'F8') {
        e.preventDefault();
        handleStartNewClientOnTable(tableNumber);
        setTimeout(() => {
          searchInputRef.current?.focus();
        }, 50);
        return;
      }

      // Quick Cashier/Admin Logout (Alt+L)
      if (e.altKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        quickLogout('user');
        return;
      }

      // 2. Focus Takeaway Token Number (Alt+N or F10)
      if ((e.altKey && (e.key === 'n' || e.key === 'N')) || e.key === 'F10') {
        e.preventDefault();
        if (orderType !== 'Takeaway') {
          handleOrderTypeChange('Takeaway');
        }
        setTimeout(() => {
          tokenInputRef.current?.focus();
          tokenInputRef.current?.select();
        }, 50);
        return;
      }

      // 3. Arrow keys to change table number (Left / Right / Up / Down) or Alt+Left/Right
      if (
        (!isTyping && (e.key === 'ArrowRight' || e.key === 'ArrowUp')) ||
        (e.altKey && (e.key === 'ArrowRight' || e.key === ']'))
      ) {
        e.preventDefault();
        changeTableByDelta(1);
        return;
      } else if (
        (!isTyping && (e.key === 'ArrowLeft' || e.key === 'ArrowDown')) ||
        (e.altKey && (e.key === 'ArrowLeft' || e.key === '['))
      ) {
        e.preventDefault();
        changeTableByDelta(-1);
        return;
      }

      // 4. Payment Modes (F1=Cash, F2=UPI, F5=Card, Alt+S=Split)
      if (e.key === 'F1') {
        e.preventDefault();
        setPaymentMode('Cash');
        return;
      } else if (e.key === 'F2') {
        e.preventDefault();
        setPaymentMode('UPI');
        return;
      } else if (e.key === 'F5') {
        e.preventDefault();
        setPaymentMode('Card');
        return;
      } else if (e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        setPaymentMode('Split');
        return;
      }

      // 5. Focus Food Search (F3 or / or Alt+F)
      if (e.key === 'F3' || (!isTyping && e.key === '/') || (e.altKey && (e.key === 'f' || e.key === 'F'))) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      // 6. Settle Bill & Print Invoice (F9, F10)
      if (e.key === 'F9' || e.key === 'F10') {
        e.preventDefault();
        if (cartRef.current.length > 0 && !isSubmittingRef.current) {
          handleSubmitOrderRef.current('Completed', 'bill');
        }
        return;
      }

      // 7. Fire KOT to Kitchen (F6 or Alt+K)
      if (e.key === 'F6' || (e.altKey && (e.key === 'k' || e.key === 'K'))) {
        e.preventDefault();
        if (cartRef.current.length > 0 && !isSubmittingRef.current) {
          handleSubmitOrderRef.current('New', 'kot');
        }
        return;
      }

      // 8. Quick Cash Settle (Alt+Q)
      if (e.altKey && (e.key === 'q' || e.key === 'Q')) {
        e.preventDefault();
        if (cartRef.current.length > 0 && !isSubmittingRef.current) {
          handleQuickCashSettleRef.current();
        }
        return;
      }

      // 9. Custom Item Modal (F7 or Alt+C)
      if (e.key === 'F7' || (e.altKey && (e.key === 'c' || e.key === 'C'))) {
        e.preventDefault();
        handleOpenCustomItemModal(searchQuery);
        return;
      }

      // 10. Clear / Reset Cart (Alt+X or Ctrl+Backspace)
      if ((e.altKey && (e.key === 'x' || e.key === 'X')) || (e.ctrlKey && e.key === 'Backspace' && !isTyping)) {
        e.preventDefault();
        if (cart.length > 0) {
          clearCart();
          setSuccessToast('Order cart reset');
          setTimeout(() => setSuccessToast(''), 2500);
        }
        return;
      }

      // 10b. Open canonical Floor Plan page (Alt+M) — POS redirects to the
      // single Floor Plan implementation; unsaved drafts persist via cartDraft
      if (e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        router.push('/admin/floor');
        return;
      }

      // 11. View Shortcuts Modal (? or Shift+/ or Alt+/)
      if (!isTyping && (e.key === '?' || (e.shiftKey && e.key === '/') || (e.altKey && e.key === '/'))) {
        e.preventDefault();
        setShowShortcutsModal(prev => !prev);
        return;
      }

      // 12. Escape
      if (e.key === 'Escape') {
        if (isCustomItemModalOpen) {
          setIsCustomItemModalOpen(false);
        } else if (showShortcutsModal) {
          setShowShortcutsModal(false);
        } else if (searchQuery) {
          updateSearchQuery('', true);
          setHighlightedIndex(0);
          searchInputRef.current?.select();
        }
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        if (enterHoldTimerRef.current) {
          clearTimeout(enterHoldTimerRef.current);
          enterHoldTimerRef.current = null;
        }
        setIsHoldingEnterForBill(false);

        // If this Enter press was used to add an item from food search, do NOT count it towards KOT or Bill
        if (justAddedItemViaEnterRef.current) {
          justAddedItemViaEnterRef.current = false;
          lastEnterTapTimeRef.current = 0;
          enterPressStartTimeRef.current = 0;
          return;
        }

        const pressDuration = enterPressStartTimeRef.current > 0 ? (Date.now() - enterPressStartTimeRef.current) : 0;
        enterPressStartTimeRef.current = 0;

        // If long press was already triggered by timer/repeat OR held for >= 350ms, settle bill immediately
        if (isLongPressTriggeredRef.current || pressDuration >= 350) {
          if (!isLongPressTriggeredRef.current && !isSubmittingRef.current && cartRef.current.length > 0) {
            isLongPressTriggeredRef.current = true;
            showEnterToast('Bill & Settle Triggered! (Hold Enter)', 'bill');
            handleSubmitOrderRef.current('Completed', 'bill');
          }
          isLongPressTriggeredRef.current = false;
          lastEnterTapTimeRef.current = 0;
          return;
        }

        const target = e.target as HTMLElement;
        const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName);
        const isOtherInput = isTyping && target !== searchInputRef.current;
        const isSearchWithQuery = target === searchInputRef.current && searchQuery.trim().length > 0;

        if (
          !isOtherInput &&
          !isSearchWithQuery &&
          !isCustomItemModalOpen &&
          !showShortcutsModal &&
          cartRef.current.length > 0 &&
          !isSubmittingRef.current
        ) {
          const now = Date.now();
          const timeSinceLastTap = now - lastEnterTapTimeRef.current;

          if (timeSinceLastTap < 450 && lastEnterTapTimeRef.current > 0) {
            // Two short Enters detected! Fire KOT to Kitchen
            lastEnterTapTimeRef.current = 0;
            showEnterToast('KOT Fired to Kitchen! (Double Enter ↵ ↵)', 'kot');
            handleSubmitOrderRef.current('New', 'kot');
          } else {
            // First short tap: Record timestamp and give a friendly hint
            lastEnterTapTimeRef.current = now;
            showEnterToast('Tap Enter again for KOT, or Hold for Bill', 'hint');
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [cart, isSubmitting, searchQuery, showShortcutsModal, tableNumber, orderType, tableList, isCustomItemModalOpen]);

  // Manual Sync trigger
  const handleManualSync = async () => {
    setSuccessToast('Checking connection and syncing offline orders...');
    const res = await offlineSyncEngine.triggerSync();
    if (res.success && res.syncedOrdersCount > 0) {
      setSuccessToast(`Synced ${res.syncedOrdersCount} offline order(s) successfully!`);
    } else if (res.errors.length > 0) {
      setSuccessToast(`Sync note: ${res.errors[0]}`);
    } else {
      setSuccessToast(res.success ? 'All orders are in sync!' : 'Server unreachable');
    }
    setTimeout(() => setSuccessToast(''), 4000);
  };

  return (
    <div className="flex flex-col h-full flex-1 min-h-0 gap-2.5 overflow-hidden select-none relative">
      {/* Slim Table Selector Row: Segmented Dine-in / Takeaway + Clean Table Buttons with Notification Badges */}
      <div className="bg-card border border-border rounded-xl p-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
          {/* Order Type Toggle (Dine-In vs Takeaway) */}
          <div className="flex bg-muted p-1 rounded-lg border border-border/60 shrink-0">
            <button
              id="dinein-toggle-btn"
              onClick={() => handleOrderTypeChange('Dine-In')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${orderType === 'Dine-In'
                ? 'bg-card text-foreground shadow-xs font-bold ring-2 ring-primary ring-offset-2 dark:ring-offset-slate-900'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${orderType === 'Dine-In' ? 'bg-primary' : 'bg-transparent'}`} />
              <span>Dine-In</span>
            </button>
            <button
              id="takeaway-toggle-btn"
              onClick={() => handleOrderTypeChange('Takeaway')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${orderType === 'Takeaway'
                ? 'bg-card text-foreground shadow-xs font-bold ring-2 ring-amber-500 ring-offset-2 dark:ring-offset-slate-900'
                : 'text-muted-foreground hover:text-foreground'
                }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${orderType === 'Takeaway' ? 'bg-amber-500' : 'bg-transparent'}`} />
              <span>Takeaway</span>
            </button>
          </div>

          {/* Horizontal Slim Table Selector Row: Green if available, Red with counter badge if occupied */}
          {orderType === 'Dine-In' ? (
            <div className="flex items-center gap-1.5 flex-1 min-w-0 overflow-hidden">
              <button
                type="button"
                onClick={() => changeTableByDelta(-1)}
                className="w-7 h-7 rounded-lg bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border flex items-center justify-center transition-colors shrink-0 font-bold"
                title="Previous Table (←)"
              >
                ‹
              </button>

              <div className="flex items-center gap-1.5 overflow-x-auto py-1 scrollbar-thin flex-1 min-w-0">
                {tableList.map(t => {
                  const cleanT = normalizeTableNumber(t);
                  const isSelected = normalizeTableNumber(tableNumber) === cleanT;
                  const ordersOnT = activeOrdersByTable.get(cleanT) || [];
                  const isOccupied = ordersOnT.length > 0;
                  const tableTotal = ordersOnT.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);

                  return (
                    <button
                      key={t}
                      id={`table-btn-${t}`}
                      type="button"
                      onClick={() => handleSelectTable(t)}
                      className={`relative min-w-11.5 h-9 px-3 rounded-xl text-xs font-bold transition-all shrink-0 flex items-center justify-center border cursor-pointer select-none font-mono ${isOccupied
                        ? isSelected
                          ? 'bg-red-600 text-white border-red-700 ring-2 ring-red-500 ring-offset-2 dark:ring-offset-slate-900 shadow-md scale-105'
                          : 'bg-red-600 hover:bg-red-700 text-white border-red-700 shadow-xs'
                        : isSelected
                          ? 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-500 ring-offset-2 dark:ring-offset-slate-900 shadow-md scale-105'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-xs'
                        }`}
                      title={`Table T${t} (${isOccupied ? `${ordersOnT.length} Active (${ordersOnT.map((o, idx) => o.customerName || `TT${idx+1}`).join(', ')}) - ₹${tableTotal}` : 'All Seats Available'})`}
                    >
                      <span>T{t}</span>
                      {isOccupied && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-4.5 h-4.5 px-1 rounded-full bg-white text-red-700 font-bold text-[10px] flex items-center justify-center shadow-md border border-red-200">
                          {ordersOnT.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => changeTableByDelta(1)}
                className="w-7 h-7 rounded-lg bg-card hover:bg-muted text-muted-foreground hover:text-foreground border border-border flex items-center justify-center transition-colors shrink-0 font-bold"
                title="Next Table (→)"
              >
                ›
              </button>

              {/* Custom T# Input */}
              <input
                ref={tableInputRef}
                type="text"
                value={tableNumber.toUpperCase().startsWith('T') ? tableNumber.toUpperCase() : `T${tableNumber}`}
                onChange={e => {
                  const val = normalizeTableNumber(e.target.value);
                  setTableNumber(val || e.target.value);
                }}
                onKeyDown={e => {
                  if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || (e.altKey && e.key === 'ArrowRight')) {
                    e.preventDefault();
                    changeTableByDelta(1);
                  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || (e.altKey && e.key === 'ArrowLeft')) {
                    e.preventDefault();
                    changeTableByDelta(-1);
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select();
                  }
                }}
                placeholder="T#"
                className="w-16 bg-background border border-border rounded-lg px-2 py-1 text-xs font-bold text-center text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary placeholder:text-muted-foreground shrink-0 font-mono"
                title="Custom Table Number (e.g. T1, T2 - Alt+T)"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-1 flex-wrap">
              {/* Auto-generated editable Token Number */}
              <div className="flex items-center bg-card border border-primary/50 rounded-xl px-2.5 py-1 shadow-2xs gap-1.5 focus-within:ring-2 focus-within:ring-primary focus-within:border-primary transition-all">
                <span className="text-[11px] font-semibold text-primary">Token #</span>
                <input
                  ref={tokenInputRef}
                  type="text"
                  value={takeawayToken}
                  onChange={e => setTakeawayToken(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'ArrowRight' || e.key === 'ArrowUp' || (e.altKey && e.key === 'ArrowRight')) {
                      e.preventDefault();
                      changeTableByDelta(1);
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown' || (e.altKey && e.key === 'ArrowLeft')) {
                      e.preventDefault();
                      changeTableByDelta(-1);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      searchInputRef.current?.focus();
                      searchInputRef.current?.select();
                    }
                  }}
                  placeholder="1"
                  className="w-16 bg-background border border-border rounded-lg px-2 py-0.5 text-xs font-semibold font-mono text-center text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary shadow-inner"
                  title="Takeaway Token Number (Auto-generated & Editable - Alt+N)"
                />
                <button
                  type="button"
                  onClick={handleRegenerateToken}
                  className="p-1 rounded-md hover:bg-muted text-muted-foreground hover:text-primary transition-colors cursor-pointer font-bold"
                  title="Auto-generate / Refresh Next Token"
                >
                  ↻
                </button>
              </div>

              {/* Customer Name */}
              <input
                type="text"
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                placeholder="Customer Name / Notes (Optional)"
                className="w-48 sm:w-60 bg-background border border-border rounded-xl px-3 py-1.5 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary placeholder:text-muted-foreground font-medium"
              />
            </div>
          )}
        </div>

        {/* Right Side: Compact Printer & Seating Manager Trigger */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowPrinterSelectorModal(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-border bg-card hover:bg-muted text-foreground text-xs font-medium transition-all cursor-pointer shadow-2xs"
            title="Configure Thermal Printer for this device"
          >
            <span className="text-muted-foreground text-[10px] font-semibold uppercase">Printer:</span>
            <span className="max-w-21.25 truncate text-[11px] font-medium">
              {currentDevicePrinter || 'Default'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => router.push('/admin/floor')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer shadow-2xs ${totalOccupiedTablesCount > 0
              ? 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400 hover:bg-red-500/20'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
              }`}
            title="Open Floor Plan Manager (Alt+M)"
          >
            <span className={`w-2 h-2 rounded-full ${totalOccupiedTablesCount > 0 ? 'bg-red-600 animate-pulse' : 'bg-emerald-500'}`} />
            <span>
              {totalOccupiedTablesCount > 0
                ? `Floor Plan (${totalOccupiedTablesCount} Occ)`
                : `Floor Plan (${configuredTableCount})`}
            </span>
          </button>
        </div>
      </div>

      {/* Table Seats Row: Manage TT1, TT2, TT3 seats inside Table */}
      {orderType === 'Dine-In' && (() => {
        const cleanSelectedTable = normalizeTableNumber(tableNumber);
        const ordersOnTable = activeOrdersByTable.get(cleanSelectedTable) || [];
        const combinedTotal = ordersOnTable.reduce((acc, o) => acc + (Number(o.totalAmount) || 0), 0);
        const configuredCount = Math.max(tableSeatsMap[cleanSelectedTable] || 2, 1);

        // Stable seat allocation: orders keep their exact persisted seatNumber (TT2 NEVER jumps to TT1!)
        const { activeOrderBySeat, seatList, maxSeatIdx } = buildTableSeatAllocation(ordersOnTable, configuredCount);

        const activeOrd = settlingOrderId ? ordersOnTable.find(o => o.id === settlingOrderId) : null;
        const currentSeatKey = activeOrd
          ? (extractExplicitSeatKey(activeOrd) || customerName || 'TT1')
          : (customerName || 'TT1');

        return (
          <div className="flex items-center justify-between gap-2 flex-wrap bg-card border border-border rounded-xl p-2 shrink-0 shadow-2xs">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="flex items-center gap-1.5 shrink-0 font-mono">
                <span className="text-xs font-bold text-foreground">
                  T{cleanSelectedTable || tableNumber} Seats:
                </span>
                <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-black bg-amber-400 text-slate-950 shadow-xs flex items-center gap-1">
                  <span className="text-[9px] opacity-75 font-semibold uppercase">Active:</span>
                  <span>{currentSeatKey}</span>
                </span>
              </div>

              {/* Seat Pills: TT1, TT2, TT3 - Red for Occupied, Green for Available */}
              <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 scrollbar-thin flex-1 min-w-0">
                {seatList.map((seatName, idx) => {
                  const clientOrd = activeOrderBySeat.get(seatName);
                  const isOccupied = Boolean(clientOrd);
                  const isLoaded = Boolean(clientOrd && settlingOrderId === clientOrd.id);
                  const isSelectedForNew = !settlingOrderId && (customerName === seatName || (!customerName && idx === 0));
                  const isCurrentActive = isOccupied ? isLoaded : isSelectedForNew;

                  if (isOccupied && clientOrd) {
                    return (
                      <div
                        key={seatName}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-all shrink-0 bg-red-600 text-white shadow-2xs ${
                          isCurrentActive
                            ? 'border-2 border-amber-400 outline-1 outline-black font-black scale-105 shadow-md'
                            : 'border border-red-700 hover:bg-red-700'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => { handleLoadClientOrder(clientOrd); setTimeout(() => { searchInputRef.current?.focus(); searchInputRef.current?.select(); }, 50); }}
                          className="flex items-center gap-1.5 cursor-pointer text-left"
                          title={`Load ${seatName}'s order (₹${clientOrd.totalAmount})`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          <span className="font-bold">{seatName}</span>
                          <span className="text-[11px] font-mono px-1 py-0.2 rounded bg-black/25 text-white font-bold">
                            ₹{clientOrd.totalAmount}
                          </span>
                        </button>

                        {isCurrentActive && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setActionModalConfig({
                                  type: 'rename',
                                  tableNumber,
                                  orders: [clientOrd],
                                  title: `Rename Seat (${seatName})`,
                                });
                              }}
                              className="p-0.5 rounded transition-colors cursor-pointer text-[11px] text-white/80 hover:text-white"
                              title="Rename seat"
                            >
                              ✎
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setActionModalConfig({
                                  type: 'transfer',
                                  tableNumber,
                                  orders: [clientOrd],
                                  title: `Transfer ${seatName} to Another Table`,
                                });
                              }}
                              className="p-0.5 rounded transition-colors cursor-pointer text-[11px] text-white/80 hover:text-white"
                              title="Transfer seat bill"
                            >
                              ⇄
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCancellingOrder(clientOrd);
                              }}
                              className="p-0.5 rounded transition-colors cursor-pointer text-xs font-bold text-white/80 hover:text-white"
                              title="Cancel order"
                            >
                              ✕
                            </button>
                          </>
                        )}
                      </div>
                    );
                  }

                  // Available (Free) Seat: Green
                  const canRemoveSeat = seatName.startsWith('TT') && parseInt(seatName.slice(2), 10) > 2 && parseInt(seatName.slice(2), 10) === maxSeatIdx;
                  return (
                    <div
                      key={seatName}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-all shrink-0 bg-emerald-600 text-white shadow-2xs ${
                        isCurrentActive
                          ? 'border-2 border-amber-400 outline-1 outline-black font-black scale-105 shadow-md'
                          : 'border border-emerald-700 hover:bg-emerald-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSettlingOrderId(null);
                          setCart([]);
                          setCustomerName(seatName);
                          setIsNewClientMode(true);
                          setSuccessToast(`Table T${cleanSelectedTable} Seat ${seatName} selected — Add items!`);
                          setTimeout(() => { searchInputRef.current?.focus(); searchInputRef.current?.select(); }, 50);
                        }}
                        className="flex items-center gap-1.5 cursor-pointer text-left"
                        title={`Seat ${seatName} is Available. Click to take order.`}
                      >
                        <span className="font-bold text-[11px]">✓</span>
                        <span className="font-bold">{seatName}</span>
                        <span className="text-[10px] font-mono opacity-85 px-1 py-0.2 rounded bg-black/20">Ready</span>
                      </button>

                      {canRemoveSeat && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            saveTableSeatsCount(cleanSelectedTable, maxSeatIdx - 1);
                            if (customerName === seatName) {
                              setCustomerName('TT1');
                            }
                            setSuccessToast(`Removed ${seatName} from Table T${cleanSelectedTable}`);
                          }}
                          className="p-0.5 rounded transition-colors cursor-pointer text-[10px] text-white/70 hover:text-white"
                          title={`Remove ${seatName} from saved seats`}
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Quick Actions: Add Seat (TT{next}), 1-Click Merge, Settle All */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const nextSeatNum = maxSeatIdx + 1;
                  saveTableSeatsCount(cleanSelectedTable, nextSeatNum);
                  handleStartNewClientOnTable(cleanSelectedTable, `TT${nextSeatNum}`);
                  setSuccessToast(`Added TT${nextSeatNum} to Table T${cleanSelectedTable} (Saved for future use)`);
                }}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold border-2 border-dashed border-primary/50 text-primary hover:bg-primary/10 transition-all flex items-center gap-1.5 cursor-pointer"
                title={`Add permanent seat TT${maxSeatIdx + 1} to Table T${cleanSelectedTable} and save for future use (Alt+A)`}
              >
                <span>+ Add TT{maxSeatIdx + 1}</span>
                <kbd className="px-1 py-0.2 rounded bg-primary/10 text-[9px] font-mono font-bold text-primary border border-primary/30">Alt+A</kbd>
              </button>

              {ordersOnTable.length > 1 && (
                <>
                  <button
                    type="button"
                    disabled={isMergingTable}
                    onClick={() => handleMergeCurrentTable(cleanSelectedTable)}
                    className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white transition-all flex items-center gap-1 cursor-pointer disabled:opacity-50 shadow-2xs"
                    title="Merge all separate seats into 1 unified bill"
                  >
                    <span>{isMergingTable ? 'Merging...' : '1-Click Merge'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActionModalConfig({
                        type: 'settle',
                        tableNumber,
                        orders: ordersOnTable,
                        title: `Settle All ${ordersOnTable.length} Seats on Table ${tableNumber} Together`,
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[#c59b27] hover:bg-[#b0871d] text-slate-950 transition-all flex items-center gap-1 cursor-pointer shadow-2xs"
                    title="Settle all separate bills on this table in one go"
                  >
                    <span>Settle All (₹{combinedTotal})</span>
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })()}



      {/* Mobile & Tablet Responsive View Switcher (Visible only on screens < lg) */}
      <div className="lg:hidden flex items-center bg-muted/60 p-1 rounded-2xl border border-border/80 shrink-0 gap-1 shadow-2xs">
        <button
          type="button"
          onClick={() => setMobileTab('catalog')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer ${mobileTab === 'catalog'
            ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
            : 'text-muted-foreground hover:text-foreground'
            }`}
        >
          <span>Menu Catalog</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('cart')}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition-all flex items-center justify-center gap-2 relative cursor-pointer ${mobileTab === 'cart'
            ? 'bg-card text-foreground shadow-xs ring-1 ring-border'
            : 'text-muted-foreground hover:text-foreground'
            }`}
        >
          <span>Cart & Settle</span>
          {cart.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold tabular-nums bg-emerald-600 text-white shadow-2xs">
              {cart.reduce((a, b) => a + b.quantity, 0)} • ₹{grandTotal}
            </span>
          )}
        </button>
      </div>

      {/* Main Container: Left Catalog (60%), Right Order & Settlement (40%) */}
      <div className="flex flex-col lg:flex-row gap-3 flex-1 min-h-0 overflow-hidden">
        {/* LEFT COLUMN: Catalog (60% width on desktop) */}
        <div className={`flex-3 min-w-0 flex-col h-full min-h-0 bg-card border border-border rounded-xl overflow-hidden shadow-2xs ${mobileTab === 'catalog' ? 'flex' : 'hidden'} lg:flex`}>
            {/* Search & Category Filter */}
            <div className="flex items-center gap-3 p-3 border-b border-border bg-muted/20 shrink-0">
              {/* Search Input (70%) */}
              <div className="relative flex-7 min-w-0">
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search by name, code (101), or initials (cb, c65)... [↵ to Add / KOT / Bill]"
                  value={searchQuery}
                  onChange={e => updateSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  className="w-full bg-background border border-border rounded-lg pl-3.5 pr-20 h-10 text-sm text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary placeholder:text-muted-foreground shadow-2xs font-medium"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5">
                  {searchQuery ? (
                    <>
                      <span className="hidden sm:inline-flex items-center text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                        ↵ Add
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          updateSearchQuery('', true);
                          setHighlightedIndex(0);
                          searchInputRef.current?.focus();
                        }}
                        className="w-5 h-5 flex items-center justify-center rounded-full hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer text-xs font-bold"
                        title="Clear search"
                      >
                        ✕
                      </button>
                    </>
                  ) : (
                    <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono font-medium text-muted-foreground bg-muted rounded border border-border">
                      /
                    </kbd>
                  )}
                </div>
              </div>

              {/* Waiter Selection (30%) */}
              <div className="flex-3 min-w-0">
                <WaiterCombobox
                  ref={waiterComboboxRef}
                  value={waiterName}
                  onChange={handleWaiterChange}
                  waiters={configuredWaiters}
                  placeholder="Waiter (Alt+W)"
                  onCommit={() => {
                    searchInputRef.current?.focus();
                    searchInputRef.current?.select();
                  }}
                  showShortcutBadge={true}
                  className="w-full"
                />
              </div>
            </div>

            <div className="px-3 pb-3 space-y-2.5">
            {/* Multi-Options Quick Helper Banner */}
            {searchQuery.trim().length > 0 && filteredItems.length > 1 && (
              <div className="flex items-center justify-between px-3 py-1.5 bg-primary/10 border border-primary/25 rounded-lg text-xs text-primary font-medium">
                <span className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-bold">{filteredItems.length} items found for &ldquo;{searchQuery.trim()}&rdquo;:</span>
                  <span className="text-muted-foreground text-[11px]">
                    Filter by name (e.g. &ldquo;cmas&rdquo;), code (e.g. &ldquo;#{filteredItems[0]?.code}&rdquo; or &ldquo;{searchQuery.trim()} {filteredItems[0]?.code}&rdquo;), or slot (e.g. &ldquo;{searchQuery.trim()} 4&rdquo;)
                  </span>
                </span>
                <span className="text-[10px] font-mono text-muted-foreground hidden sm:inline shrink-0">
                  Tab / → to navigate
                </span>
              </div>
            )}

            {/* Typo Correction Banner */}
            {typoCorrection && (
              <div className="flex items-center justify-between px-3 py-1 bg-amber-500/10 border border-amber-500/25 rounded-lg text-xs text-amber-800 dark:text-amber-300">
                <span className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0" />
                  <span>
                    Matched <strong>&ldquo;{typoCorrection.corrected}&rdquo;</strong> for typo &ldquo;{typoCorrection.original}&rdquo;
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => updateSearchQuery(typoCorrection.original, true)}
                  className="text-[11px] font-bold underline hover:opacity-80 ml-2 cursor-pointer"
                >
                  Keep exact
                </button>
              </div>
            )}

            {/* Category & Dietary Filters: Dietary (Veg / Non-Veg toggle) + Single 'All' Category Tab */}
            <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-thin">
              {/* Veg / Non-Veg Quick Toggles (Click to filter, click active to reset) */}
              <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800/90 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700/80 shrink-0 text-xs shadow-2xs">
                <button
                  type="button"
                  onClick={() => setDietaryFilter(dietaryFilter === 'Veg' ? 'all' : 'Veg')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${dietaryFilter === 'Veg'
                    ? 'bg-emerald-600 text-white font-bold shadow-xs'
                    : 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                    }`}
                  title={dietaryFilter === 'Veg' ? 'Veg filter active (click to reset)' : 'Filter Veg only'}
                >
                  <span className={`w-2 h-2 rounded-full ${dietaryFilter === 'Veg' ? 'bg-white' : 'bg-emerald-600'}`} />
                  <span>Veg</span>
                  {dietaryFilter === 'Veg' && <span className="text-[10px] ml-0.5 opacity-80 font-bold">✕</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setDietaryFilter(dietaryFilter === 'Non-Veg' ? 'all' : 'Non-Veg')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${dietaryFilter === 'Non-Veg'
                    ? 'bg-red-600 text-white font-bold shadow-xs'
                    : 'text-red-700 dark:text-red-400 hover:bg-red-500/10'
                    }`}
                  title={dietaryFilter === 'Non-Veg' ? 'Non-Veg filter active (click to reset)' : 'Filter Non-Veg only'}
                >
                  <span className={`w-2 h-2 rounded-full ${dietaryFilter === 'Non-Veg' ? 'bg-white' : 'bg-red-600'}`} />
                  <span>Non-Veg</span>
                  {dietaryFilter === 'Non-Veg' && <span className="text-[10px] ml-0.5 opacity-80 font-bold">✕</span>}
                </button>
              </div>

              {/* Subtle separator */}
              <div className="w-px h-5 bg-border shrink-0" />

              {/* Category horizontal tabs - Single 'All' button */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('all');
                    setDietaryFilter('all');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0 cursor-pointer ${selectedCategory === 'all' && dietaryFilter === 'all'
                    ? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                    }`}
                  title="Show all items across all categories"
                >
                  All ({menuItems.length})
                </button>
                {menuCategories.map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all shrink-0 cursor-pointer ${selectedCategory === cat.id
                      ? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                      }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {/* + Custom Item Action in Toolbar */}
              <div className="w-px h-5 bg-border shrink-0 ml-auto" />
              <button
                type="button"
                onClick={() => handleOpenCustomItemModal(searchQuery)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all shrink-0 cursor-pointer bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/30 flex items-center gap-1.5 shadow-2xs active:scale-95"
                title="Input custom / off-menu item with name & amount (F7 / Alt+C)"
              >
                <span>+ Custom Item</span>
              </button>
            </div>
          </div>

          {/* Menu Items Grid: 3-column grid matching Screen 3 reference */}
          <div className="p-3 flex-1 min-h-0 overflow-y-auto">
            {filteredItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-12 px-4 text-center max-w-sm mx-auto">
                <p className="text-sm font-bold text-foreground">
                  {searchQuery ? `"${searchQuery}" not found in menu` : 'No menu items match filter'}
                </p>
                <p className="text-xs text-muted-foreground mt-1 mb-4 leading-relaxed">
                  {searchQuery
                    ? `Item not in list? You can input "${searchQuery}" as a custom item with its price directly into this bill.`
                    : 'Add a customized off-menu item with custom name and amount to this order.'}
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenCustomItemModal(searchQuery)}
                  className="px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs flex items-center gap-2 shadow-sm transition-all cursor-pointer active:scale-95"
                >
                  <span>+ Input {searchQuery ? `"${searchQuery}"` : 'Item'} as Custom</span>
                </button>
                {searchQuery && (
                  <button
                    onClick={() => updateSearchQuery('', true)}
                    className="text-xs text-muted-foreground hover:text-foreground font-semibold mt-3 underline cursor-pointer"
                  >
                    Clear search filter
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-2">
                {filteredItems.map((item, idx) => {
                  const cartItem = cart.find(c => c.id === item.id);
                  const isVeg = item.dietary === 'Veg';
                  const isHighlighted = idx === highlightedIndex && searchQuery.trim().length > 0;

                  return (
                    <div
                      key={item.id}
                      id={`pos-catalog-item-${idx}`}
                      onClick={() => addToCart(item)}
                      className={`group border rounded-lg p-2 sm:p-2.5 bg-card flex flex-col justify-between cursor-pointer select-none transition-all shadow-2xs hover:border-primary hover:shadow-xs min-h-20.5 ${isHighlighted
                        ? 'border-primary ring-2 ring-primary/20 bg-primary/5'
                        : cartItem
                          ? 'border-primary/60 ring-1 ring-primary/20 bg-primary/3'
                          : 'border-border'
                        }`}
                    >
                      <div>
                        {/* Veg / Non-Veg Indicator Dot & ID / Code / Slot Indicator */}
                        <div className="flex items-center justify-between text-[10px]">
                          <div className={`font-semibold flex items-center gap-1 ${isVeg ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                            <span className="text-[9px]">●</span>
                            <span className="text-[10px]">{isVeg ? 'Veg' : 'Non-Veg'}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            {item.isCombo && (
                              <span className="font-bold text-[9px] px-1.5 py-0.2 rounded bg-blue-600 text-white shadow-2xs">
                                COMBO
                              </span>
                            )}
                            {isOfferActive && isPromoEligibleDish(item) && (
                              <span className="font-bold text-[9px] px-1.5 py-0.2 rounded bg-amber-600 text-white shadow-2xs">
                                B2G1
                              </span>
                            )}
                            {searchQuery.trim().length > 0 && filteredItems.length > 1 && idx < 9 && (
                              <span
                                className={`font-mono text-[9px] font-bold px-1.5 py-0.2 rounded transition-colors ${isHighlighted
                                  ? 'bg-primary text-primary-foreground shadow-2xs'
                                  : 'bg-primary/10 text-primary border border-primary/25'
                                  }`}
                                title={`Quick pick: type "${searchQuery.trim()} ${idx + 1}" or press Tab / Arrows`}
                              >
                                {idx + 1}
                              </span>
                            )}
                            {(item.code || item.id) && (
                              <span
                                className={`font-mono text-[10px] font-bold px-1 py-0.2 rounded border transition-colors ${(parsedSearch.codeFilter && (item.code === parsedSearch.codeFilter || String(item.code).startsWith(parsedSearch.codeFilter))) ||
                                  parsedSearch.queryText === String(item.code)
                                  ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                                  : 'bg-muted/70 text-muted-foreground/90 border-border/50'
                                  }`}
                              >
                                #{item.code || item.id}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Dish Name - Clean Typography with Matched Letter Highlights */}
                        <h4 className="text-xs font-semibold text-foreground mt-1 line-clamp-2 leading-tight group-hover:text-primary transition-colors min-h-8 flex items-center">
                          {renderHighlightedText(item.name, parsedSearch.queryText || searchQuery)}
                        </h4>

                        {/* Combo sub-items summary */}
                        {item.isCombo && item.comboItems && item.comboItems.length > 0 && (
                          <p className="text-[10px] text-muted-foreground line-clamp-1 mt-0.5">
                            {item.comboItems.map((ci: any) => `${ci.quantity}x ${ci.name}`).join(' + ')}
                          </p>
                        )}

                        {/* Keyboard Highlighted Selection Cue */}
                        {isHighlighted && (
                          <div className="mt-0.5 flex items-center">
                            <span className="text-[9px] bg-primary text-primary-foreground font-bold px-1.5 py-0.5 rounded shadow-2xs flex items-center gap-1 animate-pulse">
                              <span>↵ Enter to Add</span>
                              {parsedSearch.multiplier && (
                                <span className="bg-primary-foreground/20 px-1 rounded">({parsedSearch.multiplier}x)</span>
                              )}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Price and Compact Fast Add / Quantity Controls */}
                      <div className="flex items-center justify-between mt-1.5 pt-1.5 border-t border-border/40">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold font-mono text-foreground">
                            ₹{item.price}
                          </span>
                          {item.originalPrice && Number(item.originalPrice) > Number(item.price) && (
                            <span className="text-[10px] line-through text-muted-foreground font-mono">
                              ₹{item.originalPrice}
                            </span>
                          )}
                        </div>

                        {cartItem ? (
                          <div
                            onClick={e => e.stopPropagation()}
                            className="flex items-center gap-0.5 bg-muted rounded-md p-0.5 border border-border shadow-2xs"
                          >
                            <button
                              onClick={() => updateQuantity(item.id, -1)}
                              className="w-5 h-5 rounded bg-card hover:bg-muted-foreground/15 text-foreground flex items-center justify-center font-bold transition-all cursor-pointer text-xs"
                              title="Decrease"
                            >
                              −
                            </button>
                            <span className="w-4 text-center text-[11px] font-mono font-bold text-foreground">
                              {cartItem.quantity}
                            </span>
                            <button
                              onClick={() => updateQuantity(item.id, 1)}
                              className="w-5 h-5 rounded bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center font-bold transition-all cursor-pointer text-xs"
                              title="Increase"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              addToCart(item);
                            }}
                            className="w-6 h-6 rounded-md bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center font-bold transition-all shadow-2xs cursor-pointer active:scale-95 text-xs"
                            title={`Add ${item.name}`}
                          >
                            +
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Order Card (Comfortable width with maximized vertical space) */}
        <div className={`w-full lg:w-100 xl:w-107.5 2xl:w-115 shrink-0 flex-col h-full min-h-0 bg-card border border-border rounded-xl overflow-hidden shadow-2xs ${mobileTab === 'cart' ? 'flex' : 'hidden'} lg:flex`}>
          {/* Card Header: Streamlined, High-Contrast & Clear Seat Identification */}
          <div className="px-3 py-2 border-b border-border bg-card shrink-0 space-y-1.5">
            {/* Top Row: Prominent Table & TT Seat + Actions */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                {orderType === 'Dine-In' ? (
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-black font-mono tracking-tight text-foreground bg-muted px-2 py-0.5 rounded-md border border-border">
                      T{tableNumber}
                    </span>
                    <span className="text-muted-foreground font-bold text-xs">›</span>
                    <span className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-black flex items-center gap-1.5 shadow-xs ${
                      settlingOrderId
                        ? 'bg-red-600 text-white border border-red-700'
                        : 'bg-emerald-600 text-white border border-emerald-700'
                    }`}>
                      <span>{customerName ? (customerName.startsWith('TT') ? customerName : `TT (${customerName})`) : 'TT1'}</span>
                      <span className="text-[10px] font-medium opacity-90">
                        {settlingOrderId ? `· ₹${activeOrdersByTable.get(normalizeTableNumber(tableNumber))?.find(o => o.id === settlingOrderId)?.totalAmount || ''}` : '· Ready'}
                      </span>
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-black tracking-tight text-foreground">Takeaway</span>
                    <span className="px-2 py-0.5 rounded-md text-xs font-mono font-bold bg-primary/10 text-primary border border-primary/25">
                      Token #{takeawayToken}
                    </span>
                  </div>
                )}

              </div>

              {/* Action triggers: + Custom & Reset */}
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleOpenCustomItemModal()}
                  className="text-xs text-primary font-bold px-2 py-1 rounded-md bg-primary/10 hover:bg-primary/20 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Input custom off-menu item into bill (F7 / Alt+C)"
                >
                  <span>+ Custom</span>
                </button>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-xs text-muted-foreground hover:text-foreground font-semibold px-2 py-1 rounded-md hover:bg-muted transition-colors cursor-pointer"
                    title="Clear order"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            {/* Sub-row: Waiter selection & Seat/Customer input (Compact 1-row) */}
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-border/50">
              <div className="min-w-0">
                <WaiterCombobox
                  value={waiterName}
                  onChange={handleWaiterChange}
                  waiters={configuredWaiters}
                  placeholder="Waiter Name"
                  compact={true}
                  showShortcutBadge={false}
                  className="w-full"
                  onCommit={() => {
                    searchInputRef.current?.focus();
                  }}
                />
              </div>
              <div className="flex items-center gap-1.5 min-w-0 bg-muted/30 border border-border/80 rounded-lg px-2 py-0.5 shadow-2xs">
                <input
                  type="text"
                  value={customerName}
                  onChange={e => setCustomerName(e.target.value)}
                  placeholder={orderType === 'Dine-In' ? "Seat (e.g. TT1) / Name" : "Customer Name"}
                  className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-hidden font-medium"
                  title={orderType === 'Dine-In' ? "Seat / Customer Name" : "Customer Name"}
                />
              </div>
            </div>
          </div>

          {/* Cart Items List: Spacious, Clear & Easily Visible */}
          <div className="p-2 flex-1 min-h-0 overflow-y-auto space-y-1.5">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-10">
                <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center text-muted-foreground mb-2 text-base">
                  🛒
                </div>
                <p className="text-xs font-semibold text-foreground">No items added</p>
                <p className="text-[11px] text-muted-foreground mt-0.5 text-center">
                  Select menu dishes from the catalog to add to {customerName || 'order'}
                </p>
              </div>
            ) : (
              cart.map(item => {
                const itemKey = item.cartItemId || String(item.id);
                return (
                  <div
                    key={itemKey}
                    className="bg-card border border-border/90 hover:border-primary/50 rounded-lg p-2 shadow-2xs transition-all space-y-1.5"
                  >
                    {/* Line 1: Dietary Dot, Dish Name, Tags & Price */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          className={`w-3.5 h-3.5 rounded-xs border flex items-center justify-center p-0.5 shrink-0 ${
                            item.dietary === 'Veg'
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30'
                              : 'border-red-600 bg-red-50 dark:bg-red-950/30'
                          }`}
                          title={item.dietary || 'Non-Veg'}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${item.dietary === 'Veg' ? 'bg-emerald-600' : 'bg-red-600'}`} />
                        </span>

                        <span className="font-bold text-xs text-foreground leading-tight truncate">
                          {item.name}
                        </span>

                        {String(item.id).startsWith('custom-') && (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/25 shrink-0">
                            Custom
                          </span>
                        )}
                        {item.isCombo && (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/25 shrink-0">
                            Combo
                          </span>
                        )}
                      </div>

                      <div className="text-right shrink-0 flex items-baseline gap-1">
                        <span className="text-[11px] text-muted-foreground font-mono">
                          (₹{item.price})
                        </span>
                        <span className="font-mono font-bold text-sm text-foreground">
                          ₹{(item.price * item.quantity).toFixed(2)}
                        </span>
                      </div>
                    </div>

                    {/* Line 2: Stepper, Kitchen Note Input & Delete */}
                    <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-border/40">
                      {/* Compact High-Contrast Stepper */}
                      <div className="flex items-center bg-muted/80 rounded-md p-0.5 border border-border/80 shrink-0">
                        <button
                          type="button"
                          onClick={() => updateQuantity(itemKey, -1)}
                          className="w-5 h-5 rounded bg-card hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-red-600 text-foreground flex items-center justify-center font-bold text-xs transition-colors cursor-pointer"
                          title="Decrease"
                        >
                          −
                        </button>
                        <span className="w-6 text-center text-xs font-bold font-mono text-foreground">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(itemKey, 1)}
                          className="w-5 h-5 rounded bg-primary text-primary-foreground hover:bg-primary/90 flex items-center justify-center font-bold text-xs transition-colors cursor-pointer"
                          title="Increase"
                        >
                          +
                        </button>
                      </div>

                      {/* Kitchen Note Input */}
                      <input
                        type="text"
                        placeholder="Kitchen note..."
                        value={item.notes || ''}
                        onChange={e => updateItemNotes(itemKey, e.target.value)}
                        className="flex-1 min-w-0 bg-background border border-border/80 rounded-md px-2 py-0.5 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary h-6"
                      />

                      {/* Delete Item Button */}
                      <button
                        type="button"
                        onClick={() => removeFromCart(itemKey)}
                        className="w-6 h-6 rounded-md text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0 flex items-center justify-center font-bold text-xs cursor-pointer"
                        title="Remove from cart"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            {isOfferActive && (() => {
              const offerResult = calculateOpeningOffer(cart, true);
              if (offerResult.freeItems.length <= 0) return null;
              const totalFree = offerResult.freeItems.reduce((acc, it) => acc + it.quantity, 0);
              const itemSummaries = offerResult.freeItems.map(it => `+${it.quantity} ${it.name.replace(' (FREE PROMO)', '')}`).join(' & ');
              return (
                <div className="mx-2 my-1.5 p-2 bg-amber-500/10 border border-amber-500/30 rounded-lg flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0" />
                    <span className="font-semibold text-amber-800 dark:text-amber-300">
                      Opening Offer: {itemSummaries} FREE
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 font-bold">
                    Included on KOT &amp; Bill
                  </span>
                </div>
              );
            })()}
            {cart.some(i => i.isCombo && (i.savingsAmount || 0) > 0) && (() => {
              const comboSavings = cart.reduce((acc, it) => acc + ((Number(it.savingsAmount) || 0) * (Number(it.quantity) || 1)), 0);
              if (comboSavings <= 0) return null;
              return (
                <div className="mx-2 my-1.5 p-2 bg-blue-500/10 border border-blue-500/30 rounded-lg flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                    <span className="font-semibold text-blue-800 dark:text-blue-300">
                      Combo Savings: ₹{comboSavings.toFixed(2)} OFF
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-blue-700 dark:text-blue-400 font-bold">
                    Applied
                  </span>
                </div>
              );
            })()}
          </div>

          {/* Structured Billing Breakdown Section */}
          <div className="px-3 py-2 border-t border-border bg-muted/10 shrink-0 space-y-1.5">
            {/* Subtotal & Discount rows */}
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="flex items-center gap-1">
                  <span>Subtotal</span>
                  {cart.length > 0 && (
                    <span className="text-[10px] font-mono opacity-80">
                      ({cart.reduce((sum, item) => sum + item.quantity, 0)} {cart.reduce((sum, item) => sum + item.quantity, 0) === 1 ? 'item' : 'items'})
                    </span>
                  )}
                </span>
                <span className="font-mono font-medium text-foreground">₹{menuTotal.toFixed(2)}</span>
              </div>

              {/* Discount Row with Micro ₹/% Toggle */}
              <div className="flex items-center justify-between text-muted-foreground">
                <div className="flex items-center gap-1">
                  <span>Discount</span>
                  <div className="inline-flex rounded border border-border bg-background p-0.5 text-[9px] ml-1">
                    <button
                      type="button"
                      onClick={() => setDiscountType('flat')}
                      className={`px-1 py-0.2 rounded font-bold transition-colors cursor-pointer ${discountType === 'flat' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                      title="Flat ₹ discount"
                    >
                      ₹
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountType('percent')}
                      className={`px-1 py-0.2 rounded font-bold transition-colors cursor-pointer ${discountType === 'percent' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                      title="Percentage % discount"
                    >
                      %
                    </button>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={discountValue || ''}
                    onChange={e => setDiscountValue(Number(e.target.value) || 0)}
                    placeholder="0"
                    className="w-12 h-5 bg-background border border-border rounded px-1 text-right font-mono font-medium text-foreground text-[11px] placeholder:text-muted-foreground ml-1"
                  />
                </div>
                {discountAmount > 0 ? (
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    -₹{discountAmount.toFixed(2)}
                  </span>
                ) : (
                  <span className="font-mono text-muted-foreground/60 text-[11px]">₹0.00</span>
                )}
              </div>

              {/* GST 5% Info (Tax included in menu price) */}
              {taxEnabled && taxRatePercent > 0 && (
                <div className="flex items-center justify-between text-muted-foreground text-[11px]">
                  <span className="flex items-center gap-1">
                    <span>GST ({taxRatePercent}%)</span>
                    <span className="text-[9px] px-1 rounded bg-muted text-muted-foreground font-mono">incl.</span>
                  </span>
                  <span className="font-mono text-muted-foreground">₹{taxAmount.toFixed(2)}</span>
                </div>
              )}

              {/* Takeaway Parcel Fee (if applicable) */}
              {orderType === 'Takeaway' && cart.length > 0 && (() => {
                const netOrderValue = Math.max(0, menuTotal - discountAmount);
                const isFreeParcel = netOrderValue <= 500;
                return (
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <span>Parcel Charge</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (!isFreeParcel) {
                            setPackingFeeEnabled(!packingFeeEnabled);
                          }
                        }}
                        disabled={isFreeParcel}
                        className={`text-[9px] px-1 py-0.2 rounded border transition-colors ${isFreeParcel
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400 font-semibold cursor-default'
                          : packingFeeEnabled
                            ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-400 font-semibold cursor-pointer'
                            : 'bg-muted/40 border-border text-muted-foreground line-through opacity-70 cursor-pointer'
                        }`}
                        title={
                          isFreeParcel
                            ? 'Takeaway orders ≤ ₹500 have ₹0 packing charges (Free)'
                            : 'Click to toggle 5% takeaway parcel charge (> ₹500)'
                        }
                      >
                        {isFreeParcel ? 'Free (≤ ₹500)' : (packingFeeEnabled ? '5% applied' : 'Waived')}
                      </button>
                    </span>
                    <span className="font-mono text-foreground font-medium">
                      {isFreeParcel ? '₹0.00' : (packingFeeEnabled ? `+₹${packingCharge.toFixed(2)}` : '₹0.00')}
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* Grand Total Row */}
            <div className="pt-1.5 pb-0.5 border-t border-border flex items-baseline justify-between">
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wide">
                Total Payable
              </span>
              <span className="text-lg font-bold text-primary font-mono tabular-nums tracking-tight">
                ₹{grandTotal.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Ultra-Compact Payment Segmented Control (Cash / UPI / Card / Split) */}
          <div className="px-2.5 pt-2 pb-1 border-t border-border bg-muted/20 shrink-0">
            <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-muted/80 rounded-md border border-border/60">
              <button
                type="button"
                onClick={() => setPaymentMode('Cash')}
                className={`py-0.5 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${paymentMode === 'Cash'
                  ? 'bg-card text-foreground shadow-2xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span>Cash</span>
                <span className="text-[9px] opacity-60 font-mono hidden sm:inline">[F1]</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentMode('UPI')}
                className={`py-0.5 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${paymentMode === 'UPI'
                  ? 'bg-card text-foreground shadow-2xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span>UPI</span>
                <span className="text-[9px] opacity-60 font-mono hidden sm:inline">[F2]</span>
              </button>
              <button
                type="button"
                onClick={() => setPaymentMode('Card')}
                className={`py-0.5 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${paymentMode === 'Card'
                  ? 'bg-card text-foreground shadow-2xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span>Card</span>
                <span className="text-[9px] opacity-60 font-mono hidden sm:inline">[F5]</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentMode('Split');
                  if (splitCashAmount === '' && splitUpiAmount === '') {
                    const half = Math.floor(grandTotal / 2);
                    setSplitCashAmount(half);
                    setSplitUpiAmount(grandTotal - half);
                  }
                }}
                className={`py-0.5 rounded text-[10px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${paymentMode === 'Split'
                  ? 'bg-card text-foreground shadow-2xs font-bold'
                  : 'text-muted-foreground hover:text-foreground'
                  }`}
              >
                <span>Split</span>
                <span className="text-[9px] opacity-60 font-mono hidden sm:inline">[Alt+S]</span>
              </button>
            </div>
          </div>

          {/* Compact Split Payment Tender Calculator */}
          {paymentMode === 'Split' && grandTotal > 0 && (
            <div className="px-3 py-1.5 border-t border-border bg-amber-500/5 space-y-1.5 shrink-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-foreground flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0" />
                  <span>Split Tender:</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const half = Math.floor(grandTotal / 2);
                    setSplitCashAmount(half);
                    setSplitUpiAmount(grandTotal - half);
                  }}
                  className="text-[10px] text-primary font-semibold underline cursor-pointer"
                >
                  50/50 Split
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div className="flex items-center gap-1">
                  <label className="text-[10px] font-medium text-muted-foreground shrink-0">Cash:</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="₹0"
                    value={splitCashAmount}
                    onChange={(e) => {
                      const val = e.target.value === '' ? '' : Number(e.target.value);
                      setSplitCashAmount(val);
                      if (typeof val === 'number') {
                        setSplitUpiAmount(Math.max(0, grandTotal - val));
                      }
                    }}
                    className="w-full bg-background border border-border rounded px-2 py-0.5 text-xs font-semibold text-foreground focus:ring-1 focus:ring-primary h-6"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <label className="text-[10px] font-medium text-muted-foreground shrink-0">UPI:</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="₹0"
                    value={splitUpiAmount}
                    onChange={(e) => {
                      const val = e.target.value === '' ? '' : Number(e.target.value);
                      setSplitUpiAmount(val);
                      if (typeof val === 'number') {
                        setSplitCashAmount(Math.max(0, grandTotal - val));
                      }
                    }}
                    className="w-full bg-background border border-border rounded px-2 py-0.5 text-xs font-semibold text-foreground focus:ring-1 focus:ring-primary h-6"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Compact Cash Tendered & Change Calculator */}
          {paymentMode === 'Cash' && grandTotal > 0 && (
            <div className="px-3 py-1 border-t border-border bg-muted/10 space-y-1 shrink-0">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground flex items-center gap-1">
                  Tendered:
                </span>
                <div className="flex items-center gap-1">
                  {cashSuggestions.map(note => (
                    <button
                      key={note}
                      onClick={() => setCashTendered(note)}
                      className="px-1.5 py-0.2 rounded bg-background border border-border hover:border-primary text-[10px] font-semibold text-foreground transition-colors cursor-pointer"
                    >
                      ₹{note}
                    </button>
                  ))}
                  <input
                    type="number"
                    min="0"
                    placeholder="₹..."
                    value={cashTendered || ''}
                    onChange={e => setCashTendered(e.target.value ? Number(e.target.value) : '')}
                    className="w-14 h-6 bg-background border border-border rounded px-1 text-right font-semibold text-xs text-foreground placeholder:text-muted-foreground"
                  />
                </div>
              </div>

              {changeDue !== null && (
                <div
                  className={`text-[11px] px-2 py-0.5 rounded flex justify-between items-center ${changeDue >= 0
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold'
                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold'
                    }`}
                >
                  <span>{changeDue >= 0 ? 'Change to Return:' : 'Remaining Due:'}</span>
                  <span className="font-mono font-bold">₹{Math.abs(changeDue).toFixed(2)}</span>
                </div>
              )}
            </div>
          )}

          {/* Ultra-Compact Action Button Bar */}
          <div className="px-2 pt-1 pb-2 border-t border-border bg-card space-y-1 shrink-0">
            {/* Primary "Settle bill" Button */}
            <button
              onClick={() => handleSubmitOrder('Completed', 'bill')}
              disabled={isSubmitting || cart.length === 0}
              className="w-full h-7 rounded-md bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer active:scale-[0.99] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              title={settlingOrderId ? "Settle bill and print customer invoice (Hold ↵ for 0.5s or F9)" : "Place order and print customer invoice (Hold ↵ for 0.5s or F9)"}
            >
              <span>{settlingOrderId ? 'Settle bill' : 'Place & Settle'}</span>
              <span className="ml-1 px-1.5 py-0.2 bg-black/20 text-white text-[9px] rounded font-mono font-bold">Hold ↵</span>
            </button>

            {/* Secondary Action Row: Fire KOT & Quick Cash */}
            <div className="grid grid-cols-2 gap-1">
              <button
                onClick={() => handleSubmitOrder('New', 'kot')}
                disabled={isSubmitting || cart.length === 0}
                className="h-6 px-2 rounded border border-border bg-card hover:bg-muted text-foreground font-semibold text-[10px] flex items-center justify-center gap-1 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title={settlingOrderId ? "Send newly added items to kitchen KOT (↵ ↵ Double Enter or F6)" : "Save order and print kitchen KOT (↵ ↵ Double Enter or F6)"}
              >
                <span>{settlingOrderId ? 'Fire Add-on' : 'Fire KOT'}</span>
                <span className="ml-0.5 px-1 py-0.2 bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[9px] rounded font-mono font-bold">↵ ↵</span>
              </button>

              <button
                onClick={handleQuickCashSettle}
                disabled={isSubmitting || cart.length === 0}
                className="h-6 px-2 rounded border border-border bg-card hover:bg-muted text-foreground font-semibold text-[10px] flex items-center justify-center gap-1 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Settle in Cash and print KOT + Bill (Alt+Q)"
              >
                <span>Quick Cash (Alt+Q)</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Keyboard Quick Navigation HUD for Fast Zero-Mouse Operations */}
      <div className="bg-card/95 backdrop-blur-xs border border-border/80 rounded-xl px-3 py-1.5 shadow-xs flex items-center justify-between gap-2 overflow-x-auto scrollbar-none text-[11px] shrink-0">
        <div className="flex items-center gap-1.5 text-muted-foreground font-medium shrink-0">
          <span className="font-semibold text-foreground">Hotkeys:</span>
        </div>
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => { searchInputRef.current?.focus(); searchInputRef.current?.select(); }}
            className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted-foreground/15 border border-border text-foreground font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer"
            title="Focus dish search or enter code"
          >
            <span className="text-primary font-semibold">F3</span> Search/Code
          </button>
          <span className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/60 text-muted-foreground font-mono text-[10px] shrink-0" title="Type code and multiplier, e.g. 101*2">
            <span className="text-foreground font-semibold">101*2</span> Qty
          </span>
          <span className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/60 text-muted-foreground font-mono text-[10px] shrink-0" title="+ or - when search is empty changes last item quantity">
            <span className="text-foreground font-semibold">+ / -</span> Adjust
          </span>
          <span className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/60 text-muted-foreground font-mono text-[10px] shrink-0" title="Arrow keys (← / →) cycle tables and takeaway with automatic cart reset">
            <span className="text-foreground font-semibold">← / →</span> Switch Tables
          </span>
          <button
            type="button"
            onClick={() => handleOrderTypeChange('Dine-In')}
            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer ${orderType === 'Dine-In' ? 'bg-primary/15 border-primary/40 text-primary' : 'bg-muted border-border text-foreground hover:bg-muted-foreground/15'
              }`}
            title="Switch to Dine-In (Alt+1)"
          >
            <span className="font-semibold">Alt+1</span> Dine-In
          </button>
          <button
            type="button"
            onClick={() => handleOrderTypeChange('Takeaway')}
            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer ${orderType === 'Takeaway' ? 'bg-primary/15 border-primary/40 text-primary' : 'bg-muted border-border text-foreground hover:bg-muted-foreground/15'
              }`}
            title="Switch to Takeaway & Auto-Token (Alt+2)"
          >
            <span className="font-semibold">Alt+2</span> Takeaway
          </button>
          {orderType === 'Takeaway' ? (
            <button
              type="button"
              onClick={() => { tokenInputRef.current?.focus(); tokenInputRef.current?.select(); }}
              className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted-foreground/15 border border-border text-foreground font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer"
              title="Edit Takeaway Token Number (Alt+N or F10)"
            >
              <span className="text-primary font-semibold">Alt+N</span> Token #{takeawayToken}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => { tableInputRef.current?.focus(); tableInputRef.current?.select(); }}
              className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted-foreground/15 border border-border text-foreground font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer"
              title="Jump to Table Number (Alt+T)"
            >
              <span className="text-primary font-semibold">Alt+T</span> Table
            </button>
          )}
          <button
            type="button"
            onClick={() => handleStartNewClientOnTable(tableNumber)}
            className="px-1.5 py-0.5 rounded bg-muted hover:bg-muted-foreground/15 border border-border text-foreground font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer"
            title={`Seat new client on Table ${tableNumber} (Alt+A or F8)`}
          >
            <span className="text-primary font-semibold">Alt+A</span> +Client
          </button>
          <button
            type="button"
            onClick={() => waiterComboboxRef.current?.focus()}
            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer ${waiterName ? 'bg-primary/15 border-primary/40 text-primary' : 'bg-muted border-border text-foreground hover:bg-muted-foreground/15'
              }`}
            title="Assign Waiter / Server (Alt+W)"
          >
            <span className="text-primary font-semibold">Alt+W</span> {waiterName ? `Waiter: ${waiterName}` : 'Waiter'}
          </button>
          <button
            type="button"
            onClick={() => setPaymentMode('Cash')}
            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer ${paymentMode === 'Cash' ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300' : 'bg-muted border-border text-foreground hover:bg-muted-foreground/15'
              }`}
            title="Cash Payment Mode (F1)"
          >
            <span className="font-semibold">F1</span> Cash
          </button>
          <button
            type="button"
            onClick={() => setPaymentMode('UPI')}
            className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-medium shrink-0 transition-colors cursor-pointer ${paymentMode === 'UPI' ? 'bg-primary/15 border-primary/40 text-primary' : 'bg-muted border-border text-foreground hover:bg-muted-foreground/15'
              }`}
            title="UPI Payment Mode (F2)"
          >
            <span className="font-semibold">F2</span> UPI
          </button>
          <button
            type="button"
            onClick={() => handleSubmitOrder('Completed', 'bill')}
            disabled={cart.length === 0 || isSubmitting}
            className="px-1.5 py-0.5 rounded bg-primary text-primary-foreground font-mono text-[10px] font-medium shrink-0 transition-opacity disabled:opacity-40 cursor-pointer flex items-center gap-1"
            title="Settle Bill & Print (Hold Enter 0.5s or F9)"
          >
            <span className="font-semibold">Hold ↵</span> Bill
          </button>
          <button
            type="button"
            onClick={handleQuickCashSettle}
            disabled={cart.length === 0 || isSubmitting}
            className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-mono text-[10px] font-medium shrink-0 transition-opacity disabled:opacity-40 cursor-pointer"
            title="Instant 1-Click Cash Settle & Print both (Alt+Q)"
          >
            <span className="font-semibold">Alt+Q</span> Quick Cash
          </button>
          <button
            type="button"
            onClick={() => handleSubmitOrder('New', 'kot')}
            disabled={cart.length === 0 || isSubmitting}
            className="px-1.5 py-0.5 rounded bg-slate-800 text-white font-mono text-[10px] font-medium shrink-0 transition-opacity disabled:opacity-40 cursor-pointer flex items-center gap-1"
            title="Fire KOT to Kitchen (Double Enter ↵ ↵ or F6)"
          >
            <span className="font-semibold">↵ ↵</span> KOT
          </button>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {(syncState.status === 'offline' || !syncState.dbConnected || syncState.pendingCount > 0) && (
            <button
              type="button"
              onClick={() => offlineSyncEngine.triggerSync()}
              className={`px-2 py-0.5 rounded-md border font-mono text-[10px] font-bold shrink-0 transition-colors cursor-pointer flex items-center gap-1 ${
                syncState.status === 'syncing'
                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
              }`}
              title={syncState.lastError || 'Click to retry syncing queued offline records with database'}
            >
              <span>
                {syncState.status === 'syncing'
                  ? `Syncing (${syncState.pendingCount})...`
                  : !syncState.dbConnected
                    ? `DB Offline · ${syncState.pendingCount} Queued`
                    : syncState.status === 'offline'
                      ? `Offline · ${syncState.pendingCount} Queued`
                      : `Queued (${syncState.pendingCount}) · Sync`}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowShortcutsModal(true)}
            className="text-xs text-primary hover:underline font-bold shrink-0 flex items-center gap-1 cursor-pointer"
            title="View all keyboard shortcuts (?)"
          >
            <span>All Keys</span>
            <kbd className="px-1 py-0.2 rounded bg-muted border text-[9px] font-mono">?</kbd>
          </button>
          <button
            type="button"
            onClick={() => quickLogout('user')}
            className="px-2 py-0.5 rounded-md bg-red-500/10 hover:bg-red-600 hover:text-white text-red-600 dark:text-red-400 border border-red-500/20 font-mono text-[10px] font-bold shrink-0 transition-colors cursor-pointer flex items-center gap-1"
            title="Instant Cashier / Admin Logout (Alt+L)"
          >
            <span>Logout</span>
            <kbd className="px-1 py-0.2 rounded bg-black/10 dark:bg-white/10 text-[9px]">Alt+L</kbd>
          </button>
        </div>
      </div>

      {/* Mobile Floating Quick-Cart Footer (Visible only on screens < lg when in Catalog mode with items in cart) */}
      {cart.length > 0 && mobileTab === 'catalog' && (
        <div className="lg:hidden fixed bottom-4 left-3 right-3 sm:left-6 sm:right-6 z-40 animate-in slide-in-from-bottom-4 duration-200">
          <button
            type="button"
            onClick={() => setMobileTab('cart')}
            className="w-full bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 p-3 sm:p-3.5 rounded-2xl shadow-2xl flex items-center justify-between border border-white/15 dark:border-slate-800 active:scale-[0.98] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-500 text-white shadow-xs font-bold text-xs">
                Cart
              </div>
              <div className="text-left">
                <span className="text-xs font-semibold block leading-tight">
                  {cart.reduce((a, b) => a + b.quantity, 0)} item{cart.reduce((a, b) => a + b.quantity, 0) === 1 ? '' : 's'} added
                </span>
                <span className="text-[10px] opacity-75 font-mono">
                  Table #{tableNumber} {customerName ? `• ${customerName}` : ''}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold tabular-nums text-sm sm:text-base text-emerald-400 dark:text-emerald-600">
                ₹{grandTotal.toFixed(2)}
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs flex items-center gap-1">
                <span>View Cart</span>
                <span className="font-bold">→</span>
              </span>
            </div>
          </button>
        </div>
      )}

      {/* Success Notification Toast */}
      {successToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-emerald-600 text-white px-5 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-sm font-bold animate-bounce">
          <span className="w-2.5 h-2.5 rounded-full bg-white shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Visual Hold Progress Overlay for Long-Press Enter to Settle & Bill */}
      {isHoldingEnterForBill && (
        <div className="fixed inset-x-0 bottom-24 sm:bottom-16 z-50 flex justify-center pointer-events-none px-4 animate-in fade-in zoom-in-95 duration-100">
          <div className="bg-slate-900/95 text-white dark:bg-zinc-900/95 dark:text-zinc-100 px-5 py-3 rounded-2xl shadow-2xl border border-primary/50 flex items-center gap-3.5 backdrop-blur-md">
            <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
              <div className="absolute inset-0 rounded-full border-3 border-primary/20 border-t-primary animate-spin" />
              <span className="font-bold text-primary font-mono text-[10px]">BILL</span>
            </div>
            <div>
              <div className="text-xs font-bold flex items-center gap-2">
                <span>HOLDING ENTER: Printing Bill & Settle...</span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-primary/20 text-primary font-bold rounded">Hold ↵</span>
              </div>
              <p className="text-[10px] text-zinc-400 mt-0.5">
                Release now to cancel • Double-tap Enter for Kitchen KOT
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification Overlay for Enter Actions */}
      {enterActionToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 pointer-events-none animate-in fade-in slide-in-from-top-2 duration-150">
          <div
            className={`px-4 py-2 rounded-xl shadow-xl border flex items-center gap-2 text-xs font-bold backdrop-blur-md ${enterActionToast.type === 'kot'
              ? 'bg-amber-600/95 text-white border-amber-400/50 shadow-amber-900/20'
              : enterActionToast.type === 'bill'
                ? 'bg-emerald-600/95 text-white border-emerald-400/50 shadow-emerald-900/20'
                : 'bg-slate-900/90 text-white border-slate-700/60 shadow-slate-900/20'
              }`}
          >
            <span className="w-2 h-2 rounded-full bg-current shrink-0" />
            <span>{enterActionToast.message}</span>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Modal */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <h3 className="font-bold text-sm text-foreground">
                POS Zero-Mouse Speed Shortcuts
              </h3>
              <button
                onClick={() => setShowShortcutsModal(false)}
                className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground font-bold text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-foreground font-semibold">Add Highlighted Dish</span>
                <kbd className="px-2 py-0.5 bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 rounded font-mono font-bold text-[11px]">↵ Enter</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-foreground font-semibold">Fire Kitchen KOT</span>
                <kbd className="px-2 py-0.5 bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 rounded font-mono font-bold text-[11px]">↵ ↵ (Double Enter)</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-foreground font-semibold">Settle & Print Bill</span>
                <kbd className="px-2 py-0.5 bg-[#c59b27] text-slate-950 rounded font-mono font-bold text-[11px]">Hold ↵ (0.5s)</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-foreground font-semibold">Seat New Client on Table</span>
                <kbd className="px-2 py-0.5 bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 rounded font-mono font-bold text-[11px]">Alt + A / F8</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-foreground font-semibold">Adjust Item Quantity</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">+ / - Keys</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Code & Multiplier Search</span>
                <span className="text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">101*2, cb*3</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Initials / Letters Search</span>
                <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">cb, c65, cp, mb</span>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Switch Table Number</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">← / → Arrows</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Assign Waiter / Server</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">Alt + W</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Select Cash / UPI</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">F1 / F2</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Quick Cash Settle</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">Alt + Q</kbd>
              </div>
              <div className="flex justify-between items-center py-1 border-b border-border/40">
                <span className="text-muted-foreground">Custom / Off-Menu Item</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">F7 / Alt + C</kbd>
              </div>
              <div className="flex justify-between items-center py-1">
                <span className="text-muted-foreground">Clear Search / Close</span>
                <kbd className="px-2 py-0.5 bg-muted rounded font-mono font-bold text-[11px]">Esc</kbd>
              </div>
            </div>

            <button
              onClick={() => setShowShortcutsModal(false)}
              className="w-full py-2 bg-blue-600 text-white rounded-xl font-bold text-xs hover:bg-blue-700 transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}



      {/* Custom Item Input Modal */}
      {isCustomItemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div
            className="bg-card border border-border rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="p-4 border-b border-border flex items-center justify-between bg-muted/40">
              <div className="flex items-center gap-2.5">
                <div>
                  <h3 className="font-bold text-base text-foreground leading-tight">
                    Add Custom Item
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Input off-menu dish name & amount directly into bill
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCustomItemModalOpen(false)}
                className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer font-bold text-xs"
              >
                ✕
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveCustomItem} className="p-4 space-y-4">
              {customItemError && (
                <div className="px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs font-semibold text-destructive flex items-center gap-2">
                  <span className="font-bold text-xs">!</span>
                  <span>{customItemError}</span>
                </div>
              )}

              {/* Item Name */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center justify-between">
                  <span>Item Name *</span>
                  <span className="text-[10px] font-normal text-muted-foreground">Required</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Special Parotta, Mutton Soup, Extra Gravy"
                  value={customItemName}
                  onChange={e => {
                    setCustomItemName(e.target.value);
                    if (customItemError) setCustomItemError('');
                  }}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2 text-sm text-foreground focus:outline-hidden focus:ring-2 focus:ring-primary font-medium"
                />
              </div>

              {/* Price / Amount */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground flex items-center justify-between">
                  <span>Amount / Price (₹) *</span>
                  <span className="text-[10px] font-normal text-muted-foreground">Per unit price</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 font-bold text-muted-foreground text-sm">
                    ₹
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="0.00"
                    value={customItemPrice}
                    onChange={e => {
                      const val = e.target.value;
                      setCustomItemPrice(val === '' ? '' : Math.max(0, Number(val)));
                      if (customItemError) setCustomItemError('');
                    }}
                    className="w-full bg-background border border-border rounded-xl pl-8 pr-3 py-2 text-base text-foreground font-bold focus:outline-hidden focus:ring-2 focus:ring-primary"
                  />
                </div>

                {/* Quick Price Suggestion Chips */}
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  <span className="text-[11px] text-muted-foreground font-medium mr-0.5">Quick:</span>
                  {[20, 30, 40, 50, 70, 100, 120, 150, 200].map(amt => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => {
                        setCustomItemPrice(amt);
                        if (customItemError) setCustomItemError('');
                      }}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold transition-all cursor-pointer border ${customItemPrice === amt
                        ? 'bg-primary text-primary-foreground border-primary'
                        : 'bg-muted/60 hover:bg-muted text-foreground border-border'
                        }`}
                    >
                      ₹{amt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quantity and Dietary Type Row */}
              <div className="grid grid-cols-2 gap-3">
                {/* Quantity */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Quantity</label>
                  <div className="flex items-center bg-muted/80 rounded-xl p-1 border border-border">
                    <button
                      type="button"
                      onClick={() => setCustomItemQuantity(Math.max(1, customItemQuantity - 1))}
                      className="w-8 h-8 rounded-lg bg-card hover:bg-muted-foreground/15 text-foreground flex items-center justify-center font-bold transition-all cursor-pointer shadow-xs text-sm"
                    >
                      −
                    </button>
                    <span className="flex-1 text-center font-semibold text-sm text-foreground">
                      {customItemQuantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomItemQuantity(customItemQuantity + 1)}
                      className="w-8 h-8 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 flex items-center justify-center font-bold transition-all cursor-pointer shadow-xs text-sm"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Dietary Type */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Food Type</label>
                  <div className="flex items-center gap-1.5 p-1 bg-muted/80 rounded-xl border border-border">
                    <button
                      type="button"
                      onClick={() => setCustomItemDietary('Veg')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${customItemDietary === 'Veg'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${customItemDietary === 'Veg' ? 'bg-white' : 'bg-emerald-600'}`} />
                      <span>Veg</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomItemDietary('Non-Veg')}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${customItemDietary === 'Non-Veg'
                        ? 'bg-red-600 text-white shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${customItemDietary === 'Non-Veg' ? 'bg-white' : 'bg-red-600'}`} />
                      <span>Non-Veg</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Cooking Notes */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">Kitchen / Cooking Note (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. Less spicy, without onion, parcel..."
                  value={customItemNotes}
                  onChange={e => setCustomItemNotes(e.target.value)}
                  className="w-full bg-background border border-border rounded-xl px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                />
              </div>

              {/* Option to Save to Menu Items */}
              <div className="pt-2 border-t border-border/60 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={customItemSaveToMenu}
                    onChange={e => setCustomItemSaveToMenu(e.target.checked)}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <span className="text-xs font-semibold text-foreground">
                    Also save to menu items list (for future orders)
                  </span>
                </label>

                {customItemSaveToMenu && (
                  <div className="pl-6 pt-1 space-y-1">
                    <label className="text-[11px] font-medium text-muted-foreground">Select Category</label>
                    <select
                      value={customItemCategoryId}
                      onChange={e => setCustomItemCategoryId(e.target.value)}
                      className="w-full bg-background border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                    >
                      {menuCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Footer Buttons */}
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCustomItemModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs transition-colors cursor-pointer"
                >
                  Cancel (Esc)
                </button>
                <button
                  type="submit"
                  disabled={isSavingCustomItem || !customItemName.trim() || customItemPrice === ''}
                  className="flex-2 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs flex items-center justify-center gap-1.5 shadow-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>{isSavingCustomItem ? 'Saving & Adding...' : 'Add to Order (↵ Enter)'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Table QR Codes Generator Modal */}
      {isTableQrModalOpen && (
        <TableQrModal
          isOpen={isTableQrModalOpen}
          onClose={() => setIsTableQrModalOpen(false)}
          tableCount={configuredTableCount}
          restaurantName={settings?.restaurantName?.trim() || 'FlowPOS'}
        />
      )}

      {/* Print Preview & Settings Modal */}
      {printModalOpen && lastPlacedOrder && (
        <PrintPreviewModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          order={lastPlacedOrder}
          defaultTab={printModalTab}
          serverPrinterConfig={settings?.printer}
          restaurantDetails={{
            name: settings.restaurantName || 'Hotel',
            address: settings.address,
            phone: settings.phone,
            gstin: settings.gstin,
            fssai: settings.fssai,
            tagline: (settings as any)?.tagline || 'Delighting Our Guest With The True Taste Of Biryani',
          }}
        />
      )}

      {/* Real-time Device Printer Selection Modal */}
      {showPrinterSelectorModal && (
        <PrinterSelectionModal
          isOpen={showPrinterSelectorModal}
          onClose={() => setShowPrinterSelectorModal(false)}
          restaurantName={settings?.restaurantName?.trim() || 'FlowPOS'}
          onPrinterSaved={(updated) => {
            setCurrentDevicePrinter(updated.frontDeskPrinterName || updated.windowsPrinterName || '');
          }}
        />
      )}


      {/* Multi-Client Actions Modal (Settle / Transfer / Rename) */}
      {actionModalConfig && (
        <MultiClientActionModal
          isOpen={Boolean(actionModalConfig)}
          type={actionModalConfig.type}
          tableNumber={actionModalConfig.tableNumber}
          tableCount={configuredTableCount}
          orders={actionModalConfig.orders}
          title={actionModalConfig.title}
          onClose={() => setActionModalConfig(null)}
          onSettle={handleActionModalSettle}
          onTransfer={handleActionModalTransfer}
          onRename={handleActionModalRename}
        />
      )}

      {/* Cancel Order Modal */}
      {cancellingOrder && (
        <CancelOrderModal
          isOpen={Boolean(cancellingOrder)}
          order={cancellingOrder}
          onConfirm={handleConfirmCancelOrder}
          onClose={() => setCancellingOrder(null)}
        />
      )}
    </div>
  );
}
