export type OperationalOrder = {
  id: string;
  updatedAt?: number;
  createdAt?: number;
  settledAt?: number;
  cancelledAt?: number;
  isSettled?: boolean;
  status?: string;
  paymentMode?: string;
  paymentStatus?: string;
  tableNumber?: string;
  tokenNumber?: string;
  [key: string]: unknown;
};

export function orderKey(id: unknown): string {
  return String(id || '').trim().toUpperCase();
}

export function orderUpdatedAt(order: OperationalOrder | null | undefined): number {
  if (!order) return 0;
  return Number(order.updatedAt || order.settledAt || order.createdAt || 0) || 0;
}

export function isActiveOperationalOrder(order: OperationalOrder | null | undefined): boolean {
  if (!order) return false;
  const status = String(order.status || '').toLowerCase().trim();
  if (order.isSettled === true) return false;
  if (order.cancelledAt) return false;
  if (status === 'cancelled' || status === 'canceled' || status === 'void') return false;
  if (status === 'completed' && (!order.paymentMode || String(order.paymentMode).toLowerCase() !== 'pending')) {
    return false;
  }
  if (status === 'paid') return false;
  if (String(order.paymentStatus || '').toLowerCase() === 'paid') return false;
  return true;
}

export function mergeOperationalOrders(args: {
  local: OperationalOrder[];
  remote: OperationalOrder[];
  tombstones?: Map<string, number>;
}): { orders: OperationalOrder[]; tombstones: Map<string, number> } {
  const tombstones = new Map(args.tombstones || []);
  const byId = new Map<string, OperationalOrder>();

  const consider = (incoming: OperationalOrder) => {
    if (!incoming?.id) return;
    const key = orderKey(incoming.id);
    const incomingAt = orderUpdatedAt(incoming);
    const incomingActive = isActiveOperationalOrder(incoming);

    if (!incomingActive) {
      const previousTomb = tombstones.get(key) || 0;
      if (incomingAt >= previousTomb) {
        tombstones.set(key, incomingAt);
      }
    }

    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, { ...incoming });
      return;
    }

    const existingAt = orderUpdatedAt(existing);
    const existingActive = isActiveOperationalOrder(existing);

    if (incomingAt < existingAt) return;
    if (!existingActive && incomingActive && incomingAt <= existingAt) return;
    if (!existingActive && incomingActive && tombstones.has(key) && incomingAt <= (tombstones.get(key) || 0)) {
      return;
    }

    byId.set(key, {
      ...existing,
      ...incoming,
      updatedAt: Math.max(existingAt, incomingAt),
      isSettled: existing.isSettled === true || incoming.isSettled === true ? true : incoming.isSettled,
    });
  };

  for (const order of args.local || []) consider(order);
  for (const order of args.remote || []) consider(order);

  const orders = [...byId.values()].filter((order) => {
    const key = orderKey(order.id);
    const tomb = tombstones.get(key);
    if (tomb && isActiveOperationalOrder(order) && orderUpdatedAt(order) <= tomb) {
      return false;
    }
    return isActiveOperationalOrder(order);
  });

  return { orders, tombstones };
}
