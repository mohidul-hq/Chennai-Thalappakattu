export const ROLLOUT_PROHIBITIONS = [
  'Do not execute production migrations',
  'Do not modify production databases',
  'Do not publish desktop updates',
  'Do not switch production branches',
  'Do not run cloud retention cleanup',
] as const;

export function rollbackChecklist(): string[] {
  return [
    'Restore verified pre-update application package',
    'Restore SQLite backup taken before migration',
    'Preserve pending synchronization outbox',
    'Stop cloud cleanup jobs',
    'Re-run staging smoke tests',
  ];
}
