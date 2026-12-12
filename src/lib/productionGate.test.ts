import { describe, expect, it } from 'vitest';
import { evaluateProductionGate } from './productionGate';

describe('production readiness gate', () => {
  it('blocks production until every external approval is verified', () => {
    const result = evaluateProductionGate({
      hardwareValidated: false,
      printerHardwareValidated: false,
      gstCaApproved: false,
      vercelTierVerified: false,
      stagingTestingPassed: false,
      rollbackDrillPassed: false,
      ownerProductionApproval: false,
    });
    expect(result.ready).toBe(false);
    expect(result.blockers).toHaveLength(7);
  });

  it('allows rollout only with complete evidence', () => {
    const result = evaluateProductionGate({
      hardwareValidated: true,
      printerHardwareValidated: true,
      gstCaApproved: true,
      vercelTierVerified: true,
      stagingTestingPassed: true,
      rollbackDrillPassed: true,
      ownerProductionApproval: true,
    });
    expect(result.ready).toBe(true);
  });
});
