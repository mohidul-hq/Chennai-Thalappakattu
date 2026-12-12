export type UpdatePhase =
  | 'Idle'
  | 'Checking'
  | 'Downloaded'
  | 'Installing'
  | 'Failed';

export function canBeginUpdate(
  activePrintJobs: number,
  isBillingActive: boolean,
  backupSucceeded: boolean,
): boolean {
  return activePrintJobs === 0 && !isBillingActive && backupSucceeded;
}
