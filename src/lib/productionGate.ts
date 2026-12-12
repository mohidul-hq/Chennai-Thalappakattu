export type ProductionEvidence = {
  hardwareValidated: boolean;
  printerHardwareValidated: boolean;
  gstCaApproved: boolean;
  vercelTierVerified: boolean;
  stagingTestingPassed: boolean;
  rollbackDrillPassed: boolean;
  ownerProductionApproval: boolean;
};

export function evaluateProductionGate(
  evidence: ProductionEvidence,
): { ready: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (!evidence.hardwareValidated) blockers.push('Hardware and 4GB soak validation');
  if (!evidence.printerHardwareValidated) blockers.push('Physical printer compatibility');
  if (!evidence.gstCaApproved) blockers.push('GST/CA invoice sign-off');
  if (!evidence.vercelTierVerified) blockers.push('Commercial Vercel hosting verification');
  if (!evidence.stagingTestingPassed) blockers.push('Staging integration testing');
  if (!evidence.rollbackDrillPassed) blockers.push('Rollback and recovery drill');
  if (!evidence.ownerProductionApproval) blockers.push('Separate owner production deployment approval');
  return { ready: blockers.length === 0, blockers };
}
