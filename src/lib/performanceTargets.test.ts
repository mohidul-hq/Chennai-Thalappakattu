import { describe, expect, it } from 'vitest';
import { meetsTarget, percentile, PERFORMANCE_TARGETS_MS } from './performanceTargets';

describe('performance target measurement scaffolding', () => {
  it('calculates P95 from sorted latency observations', () => {
    expect(percentile([40, 50, 60, 70, 80, 90, 100], 95)).toBe(100);
  });

  it('evaluates approved latency targets', () => {
    expect(meetsTarget(45, PERFORMANCE_TARGETS_MS.printDispatch)).toBe(true);
    expect(meetsTarget(120, PERFORMANCE_TARGETS_MS.printDispatch)).toBe(false);
  });
});
