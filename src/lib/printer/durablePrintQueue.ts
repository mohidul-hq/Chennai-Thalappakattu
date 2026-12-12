type ElectronPrintApi = {
  sqliteEnqueuePrint: (job: Record<string, unknown>) => Promise<{ ok: boolean }>;
  sqliteMarkPrint: (jobId: string, state: DurablePrintState, error?: string) => Promise<{ ok: boolean }>;
  printTcpRaw?: (host: string, port: number, dataBase64: string) => Promise<{ success: boolean; message?: string }>;
};

export type DurablePrintState =
  | 'Queued'
  | 'Dispatched'
  | 'DispatchedUncertain'
  | 'Confirmed'
  | 'Failed';

function getApi(): ElectronPrintApi | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { electronAPI?: ElectronPrintApi }).electronAPI || null;
}

function createIdempotencyKey(station: string, payload: string): string {
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `print:${station}:${(hash >>> 0).toString(16)}:${payload.length}`;
}

export async function enqueueAndDispatchPrint(
  station: string,
  payload: string,
  dispatch: () => Promise<{ success: boolean; message?: string }>,
): Promise<{ success: boolean; message?: string; queueState: DurablePrintState }> {
  const api = getApi();
  const idempotencyKey = createIdempotencyKey(station, payload);

  if (!api) {
    const result = await dispatch();
    return {
      ...result,
      queueState: result.success ? 'Confirmed' : 'Failed',
    };
  }

  const now = Date.now();
  await api.sqliteEnqueuePrint({
    jobId: `PRINT-${now}-${idempotencyKey.slice(-8)}`,
    station,
    idempotencyKey,
    payloadJson: payload,
  });
  await api.sqliteMarkPrint(idempotencyKey, 'Dispatched');

  try {
    const result = await dispatch();
    const finalState: DurablePrintState = result.success ? 'Confirmed' : 'Failed';
    await api.sqliteMarkPrint(
      idempotencyKey,
      finalState,
      result.success ? undefined : (result.message || 'Print dispatch failed'),
    );
    return { ...result, queueState: finalState };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Print dispatch exception';
    await api.sqliteMarkPrint(idempotencyKey, 'DispatchedUncertain', message);
    return { success: false, message, queueState: 'DispatchedUncertain' };
  }
}

export function createDurablePrintIdempotencyKey(station: string, payload: string): string {
  return createIdempotencyKey(station, payload);
}

export async function dispatchTcpRaw(
  station: string,
  host: string,
  port: number,
  bytes: Uint8Array,
): Promise<{ success: boolean; message?: string; queueState: DurablePrintState }> {
  const api = getApi();
  if (!api?.printTcpRaw) {
    return { success: false, message: 'LAN RAW printing is unavailable outside Electron', queueState: 'Failed' };
  }
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const dataBase64 = btoa(binary);
  return enqueueAndDispatchPrint(
    station,
    dataBase64,
    () => api.printTcpRaw!(host, port, dataBase64),
  );
}
