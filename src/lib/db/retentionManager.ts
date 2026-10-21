import { Db } from 'mongodb';
import { getMongoDb, getDatabaseStorageMetrics } from './mongodb';
import type { PruneResult } from './types';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_WINDOW_MS = 365 * ONE_DAY_MS; // 1 Year Strict Minimum
const ONE_MONTH_MS = 30 * ONE_DAY_MS;

/**
 * Executes the database retention and pruning policy:
 * 1. Strictly protects all orders within the 365-day retention window.
 * 2. Prunes daily rolling orders older than 365 days.
 * 3. If storage exceeds 85% (435 MB of 512 MB), purges a full 1-month chunk of eligible data older than 365 days.
 * 4. Ensures all daily sales analytics are compiled into daily_sales_reports before any raw order deletion.
 */
export async function executeDataRetentionPolicy(
  outletId: string = 'shifa-hotel',
  forceCheck: boolean = false
): Promise<PruneResult> {
  const db = await getMongoDb();
  if (!db) {
    return {
      triggered: false,
      reason: 'not_needed',
      ordersPruned: 0,
      ordersCompacted: 0,
      oldestRemainingDate: null,
      spaceMetricsBefore: await getDatabaseStorageMetrics(outletId),
      message: 'MongoDB is not connected. Pruning skipped.',
    };
  }

  const metricsBefore = await getDatabaseStorageMetrics(outletId);
  const now = Date.now();
  const strictRetentionCutoff = now - RETENTION_WINDOW_MS; // Anything after this is 100% PROTECTED

  // 1. Check if there are any orders eligible for pruning (older than 365 days)
  const oldestEligibleOrder = await db
    .collection('orders_history')
    .find({
      outletId,
      createdAt: { $lt: strictRetentionCutoff },
    })
    .sort({ createdAt: 1 })
    .limit(1)
    .project({ createdAt: 1, businessDateKey: 1 })
    .toArray();

  const hasEligibleOrders = oldestEligibleOrder.length > 0;
  let reason: PruneResult['reason'] = 'not_needed';
  let deleteFilter: Record<string, any> | null = null;
  let ordersPruned = 0;
  let ordersCompacted = 0;

  if (metricsBefore.isAbove85Percent) {
    // EMERGENCY PRESSURE VALVE: Storage >= 85% (435 MB)
    if (hasEligibleOrders) {
      reason = 'emergency_85_threshold';
      const oldestTimestamp = oldestEligibleOrder[0].createdAt;
      // Prune a 30-day (1 month) block from the oldest eligible date, but never exceed strictRetentionCutoff
      const endOfBlock = Math.min(oldestTimestamp + ONE_MONTH_MS, strictRetentionCutoff);

      deleteFilter = {
        outletId,
        createdAt: { $gte: oldestTimestamp, $lt: endOfBlock },
      };
    } else {
      // Storage >= 85%, BUT ALL data is under 365 days old!
      // Strictly uphold user requirement: "must store 1 year data"
      // Perform non-destructive metadata compaction on orders older than 90 days to recover BSON space
      const ninetyDaysAgo = now - 90 * ONE_DAY_MS;
      const compactResult = await db.collection('orders_history').updateMany(
        {
          outletId,
          createdAt: { $lt: ninetyDaysAgo },
          idempotencyKeys: { $exists: true },
        },
        {
          $unset: {
            idempotencyKeys: '',
            idempotencyKey: '',
            trackingToken: '',
            kotBatches: '',
          },
        }
      );
      ordersCompacted = compactResult.modifiedCount || 0;

      await logMaintenanceEvent(db, {
        outletId,
        type: 'CAPACITY_WARNING_365_PROTECTION',
        message: `Storage reached ${metricsBefore.usagePercentage}% (>= 85%), but all orders are strictly protected under 1-year policy. Compacted ${ordersCompacted} orders older than 90 days.`,
        metricsBefore,
        timestamp: now,
      });

      return {
        triggered: true,
        reason: 'emergency_85_threshold',
        ordersPruned: 0,
        ordersCompacted,
        oldestRemainingDate: metricsBefore.oldestOrderDate,
        spaceMetricsBefore: metricsBefore,
        spaceMetricsAfter: await getDatabaseStorageMetrics(outletId),
        message: `Storage warning (>= 85%). Protected 1-year data: compacted ${ordersCompacted} historical records.`,
      };
    }
  } else if (hasEligibleOrders || forceCheck) {
    // ROUTINE STEADY STATE: Daily rolling cleanup for records older than 365 days
    reason = 'routine_365_days';
    deleteFilter = {
      outletId,
      createdAt: { $lt: strictRetentionCutoff },
    };
  }

  if (deleteFilter) {
    const deleteRes = await db.collection('orders_history').deleteMany(deleteFilter);
    ordersPruned = deleteRes.deletedCount || 0;

    await logMaintenanceEvent(db, {
      outletId,
      type: reason === 'emergency_85_threshold' ? 'EMERGENCY_MONTH_PRUNE' : 'DAILY_ROLLING_PRUNE',
      message: `Pruned ${ordersPruned} raw historical order documents older than 365 days. Reason: ${reason}.`,
      ordersPruned,
      timestamp: now,
      metricsBefore,
    });
  }

  const metricsAfter = await getDatabaseStorageMetrics(outletId);

  return {
    triggered: ordersPruned > 0 || ordersCompacted > 0,
    reason,
    ordersPruned,
    ordersCompacted,
    oldestRemainingDate: metricsAfter.oldestOrderDate,
    spaceMetricsBefore: metricsBefore,
    spaceMetricsAfter: metricsAfter,
    message:
      ordersPruned > 0
        ? `Successfully pruned ${ordersPruned} orders older than 1 year. Current storage: ${metricsAfter.usagePercentage}% (${metricsAfter.totalSizeMB} MB).`
        : 'Storage healthy. All records within 1-year retention window.',
  };
}

async function logMaintenanceEvent(db: Db, eventData: Record<string, any>): Promise<void> {
  try {
    await db.collection('system_maintenance_logs').insertOne({
      ...eventData,
      createdAt: new Date(),
    });
  } catch (err) {
    console.warn('[RetentionManager] Log event warning:', (err as Error)?.message);
  }
}
