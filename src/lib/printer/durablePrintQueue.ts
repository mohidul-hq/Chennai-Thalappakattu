type SqliteOperation = {
  kind: 'run' | 'get' | 'query';
  sql: string;
  params?: Record<string, unknown>;
};

type ElectronPrintApi = {
  sqliteTransaction: (operations: SqliteOperation[]) => Promise<unknown>;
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
  await api.sqliteTransaction([
    {
      kind: 'run',
      sql: `INSERT INTO print_jobs(
              outlet_id,job_id,station,idempotency_key,payload_json,state,sequence_no,
              dispatch_after,attempts,created_at
            )
            VALUES(
              'desktop-pos',$jobId,$station,$idempotencyKey,$payloadJson,'Queued',
              COALESCE((
                SELECT MAX(sequence_no)+1
                FROM print_jobs
                WHERE outlet_id='desktop-pos' AND station=$station
              ),1),
              0,0,$now
            )
            ON CONFLICT(outlet_id,idempotency_key) DO NOTHING`,
      params: {
        jobId: `PRINT-${now}-${idempotencyKey.slice(-8)}`,
        station,
        idempotencyKey,
        payloadJson: payload,
        now,
      },
    },
  ]);

  await api.sqliteTransaction([
    {
      kind: 'run',
      sql: `UPDATE print_jobs
            SET state='Dispatched', attempts=attempts+1, dispatched_at=$now
            WHERE outlet_id='desktop-pos' AND idempotency_key=$idempotencyKey
              AND state IN ('Queued','Failed')`,
      params: { idempotencyKey, now },
    },
  ]);

  try {
    const result = await dispatch();
    const finalState: DurablePrintState = result.success ? 'Confirmed' : 'Failed';
    await api.sqliteTransaction([
      {
        kind: 'run',
        sql: `UPDATE print_jobs
              SET state=$state,
                  confirmed_at=CASE WHEN $state='Confirmed' THEN $now ELSE confirmed_at END,
                  last_error=$lastError
              WHERE outlet_id='desktop-pos' AND idempotency_key=$idempotencyKey`,
        params: {
          state: finalState,
          now,
          lastError: result.success ? null : (result.message || 'Print dispatch failed'),
          idempotencyKey,
        },
      },
    ]);
    return { ...result, queueState: finalState };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Print dispatch exception';
    await api.sqliteTransaction([
      {
        kind: 'run',
        sql: `UPDATE print_jobs
              SET state='DispatchedUncertain', last_error=$lastError
              WHERE outlet_id='desktop-pos' AND idempotency_key=$idempotencyKey`,
        params: { idempotencyKey, lastError: message },
      },
    ]);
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
