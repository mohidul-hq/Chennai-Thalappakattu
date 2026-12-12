export type IntegrationScenario = {
  id: string;
  name: string;
  acceptance: string;
};

export const INTEGRATION_SCENARIOS: IntegrationScenario[] = [
  { id: 'PWR-01', name: 'Sudden power failure', acceptance: 'Atomic local commit either persists completely or rolls back.' },
  { id: 'CRH-01', name: 'Crash before SQLite commit', acceptance: 'Cart remains recoverable and no invoice is issued.' },
  { id: 'CRH-02', name: 'Crash after SQLite commit', acceptance: 'Order remains durable and print/sync are recoverable.' },
  { id: 'PRT-01', name: 'Printer paper-out', acceptance: 'Billing succeeds; printer failure is visible; payment is preserved.' },
  { id: 'PRT-02', name: 'Printer disconnect', acceptance: 'Independent station queue recovers without blocking other stations.' },
  { id: 'DB-01', name: 'MongoDB outage', acceptance: 'Desktop billing continues; QR submissions are blocked.' },
  { id: 'DB-02', name: 'Redis outage', acceptance: 'Authentication and local billing use Redis fallback behavior.' },
  { id: 'NET-01', name: 'Long-duration internet outage', acceptance: 'Unsynchronized financial records remain durable.' },
  { id: 'ACK-01', name: 'Lost sync acknowledgment', acceptance: 'Idempotency prevents duplicate server application.' },
  { id: 'QR-01', name: '10 simultaneous QR orders', acceptance: 'Every accepted order retains sequence and is acknowledged once.' },
  { id: 'QR-02', name: '50 simultaneous QR orders', acceptance: 'Controlled batching prevents Mongo/Vercel overload.' },
  { id: 'QR-03', name: '100 simultaneous QR orders', acceptance: 'Backpressure activates before safe capacity is exceeded.' },
  { id: 'TIME-01', name: 'Incorrect system clock', acceptance: 'Billing follows the clock guard and preserves historical timestamps.' },
  { id: 'TIME-02', name: '2 AM rollover', acceptance: 'Concurrent billing and closing reconcile to the same business date.' },
  { id: 'UPD-01', name: 'Failed application update', acceptance: 'Existing install, SQLite database, and pending jobs remain recoverable.' },
  { id: 'MIG-01', name: 'Failed legacy migration', acceptance: 'Source data remains untouched until reconciliation completes.' },
  { id: 'SEC-01', name: 'Repeated keyboard submission', acceptance: 'Only one idempotent order or settlement is created.' },
  { id: 'CART-01', name: 'Table and seat switching under load', acceptance: 'Draft carts remain isolated and stale carts do not leak.' },
];

export function getUnverifiedIntegrationScenarios(
  verifiedIds: Iterable<string>,
): IntegrationScenario[] {
  const verified = new Set(verifiedIds);
  return INTEGRATION_SCENARIOS.filter((scenario) => !verified.has(scenario.id));
}
