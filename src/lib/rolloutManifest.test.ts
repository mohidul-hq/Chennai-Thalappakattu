import { describe, expect, it } from 'vitest';
import { ROLLOUT_PROHIBITIONS, rollbackChecklist } from './rolloutManifest';

describe('production rollout manifest', () => {
  it('documents prohibited production actions', () => {
    expect(ROLLOUT_PROHIBITIONS).toContain('Do not modify production databases');
  });

  it('provides rollback steps', () => {
    expect(rollbackChecklist()).toContain('Preserve pending synchronization outbox');
  });
});
