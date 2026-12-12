import type { OfflineOrder } from './offline/types';

type SqliteApi = {
  sqliteTransaction: (operations: Array<{
    kind: 'run' | 'get' | 'query';
    sql: string;
    params?: Record<string, unknown>;
  }>) => Promise<unknown>;
  sqliteHealth: () => Promise<unknown>;
};

declare global {
  interface Window {
    electronAPI?: SqliteApi;
  }
}

function getSqliteApi(): SqliteApi | null {
  if (typeof window === 'undefined') return null;
  return window.electronAPI || null;
}

export async function saveOfflineOrderAtomically(order: OfflineOrder): Promise<boolean> {
  const sqlite = getSqliteApi();
  if (!sqlite) return false;

  const now = Date.now();
  const outletId = 'desktop-pos';
  const orderId = String(order.id);
  const invoiceId = `INV-${order.invoiceNo}`;
  const businessDate = typeof order.createdAt === 'number'
    ? new Date(order.createdAt).toISOString().slice(0, 10)
    : new Date(now).toISOString().slice(0, 10);
  const rupeesToPaise = (value: number | undefined) =>
    Math.round((Number.isFinite(Number(value)) ? Number(value) : 0) * 100);

  const operations: Array<{
    kind: 'run';
    sql: string;
    params: Record<string, unknown>;
  }> = [
    {
      kind: 'run',
      sql: `INSERT OR IGNORE INTO outlets(outlet_id,name,created_at,updated_at)
            VALUES($outletId,'Desktop POS',$now,$now)`,
      params: { outletId, now },
    },
    {
      kind: 'run',
      sql: `INSERT INTO orders(
              outlet_id,order_id,idempotency_key,table_number,seat_number,order_type,status,
              source,business_date,subtotal_paise,discount_paise,tax_paise,packing_paise,
              round_off_paise,total_paise,payment_mode,is_settled,created_at,updated_at,
              settled_at,cancelled_at,invoice_id
            ) VALUES(
              $outletId,$orderId,$idempotencyKey,$tableNumber,$seatNumber,$orderType,$status,
              'pos',$businessDate,$subtotalPaise,$discountPaise,$taxPaise,$packingPaise,
              $roundOffPaise,$totalPaise,$paymentMode,$isSettled,$createdAt,$updatedAt,
              $settledAt,$cancelledAt,$invoiceId
            )
            ON CONFLICT(outlet_id,order_id) DO UPDATE SET
              status=excluded.status,
              subtotal_paise=excluded.subtotal_paise,
              discount_paise=excluded.discount_paise,
              tax_paise=excluded.tax_paise,
              packing_paise=excluded.packing_paise,
              round_off_paise=excluded.round_off_paise,
              total_paise=excluded.total_paise,
              payment_mode=excluded.payment_mode,
              is_settled=excluded.is_settled,
              updated_at=excluded.updated_at,
              settled_at=excluded.settled_at,
              cancelled_at=excluded.cancelled_at,
              invoice_id=excluded.invoice_id,
              version=orders.version+1`,
      params: {
        outletId,
        orderId,
        idempotencyKey: order.idempotencyKey,
        tableNumber: order.tableNumber,
        seatNumber: order.customerName?.match(/^TT\d+$/i)?.[0] || null,
        orderType: order.orderType,
        status: order.status,
        businessDate,
        subtotalPaise: rupeesToPaise(order.subtotal),
        discountPaise: rupeesToPaise(order.discountAmount),
        taxPaise: rupeesToPaise(order.taxAmount),
        packingPaise: rupeesToPaise(order.packingCharge),
        roundOffPaise: rupeesToPaise(order.roundOff),
        totalPaise: rupeesToPaise(order.totalAmount),
        paymentMode: order.paymentMode,
        isSettled: order.isSettled ? 1 : 0,
        createdAt: order.createdAt,
        updatedAt: order.updatedAt || order.createdAt,
        settledAt: order.settledAt || null,
        cancelledAt: order.cancelledAt || null,
        invoiceId,
      },
    },
    {
      kind: 'run',
      sql: `INSERT INTO invoices(
              outlet_id,invoice_id,invoice_no,order_id,business_date,subtotal_paise,
              discount_paise,tax_paise,packing_paise,round_off_paise,total_paise,
              snapshot_json,issued_at
            ) VALUES(
              $outletId,$invoiceId,$invoiceNo,$orderId,$businessDate,$subtotalPaise,
              $discountPaise,$taxPaise,$packingPaise,$roundOffPaise,$totalPaise,
              $snapshotJson,$issuedAt
            ) ON CONFLICT(outlet_id,invoice_id) DO NOTHING`,
      params: {
        outletId,
        invoiceId,
        invoiceNo: order.invoiceNo,
        orderId,
        businessDate,
        subtotalPaise: rupeesToPaise(order.subtotal),
        discountPaise: rupeesToPaise(order.discountAmount),
        taxPaise: rupeesToPaise(order.taxAmount),
        packingPaise: rupeesToPaise(order.packingCharge),
        roundOffPaise: rupeesToPaise(order.roundOff),
        totalPaise: rupeesToPaise(order.totalAmount),
        snapshotJson: JSON.stringify(order),
        issuedAt: order.createdAt,
      },
    },
  ];

  for (const item of order.items) {
    const lineId = `${orderId}:${operations.length}`;
    operations.push({
      kind: 'run',
      sql: `INSERT INTO order_items(
              outlet_id,order_id,line_id,item_id,name,unit_price_paise,quantity,kitchen,
              is_voided,is_promo_free,metadata_json
            ) VALUES(
              $outletId,$orderId,$lineId,$itemId,$name,$unitPricePaise,$quantity,$kitchen,
              0,0,$metadataJson
            ) ON CONFLICT(outlet_id,order_id,line_id) DO UPDATE SET
              quantity=excluded.quantity,
              unit_price_paise=excluded.unit_price_paise,
              metadata_json=excluded.metadata_json`,
      params: {
        outletId,
        orderId,
        lineId,
        itemId: typeof item.id === 'number' ? item.id : null,
        name: item.name,
        unitPricePaise: rupeesToPaise(item.price),
        quantity: item.quantity,
        kitchen: null,
        metadataJson: JSON.stringify(item),
      },
    });
  }

  await sqlite.sqliteTransaction(operations);
  return true;
}

export async function getElectronSqliteHealth(): Promise<unknown | null> {
  const sqlite = getSqliteApi();
  if (!sqlite) return null;
  return sqlite.sqliteHealth();
}
