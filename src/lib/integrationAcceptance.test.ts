import { describe, expect, it } from 'vitest';
import { getUnverifiedIntegrationScenarios, INTEGRATION_SCENARIOS } from './integrationAcceptance';

describe('integration acceptance matrix', () => {
  it('contains the critical integration scenarios', () => {
    expect(INTEGRATION_SCENARIOS.length).toBeGreaterThanOrEqual(18);
  });

  it('reports only scenarios not yet verified', () => {
    const remaining = getUnverifiedIntegrationScenarios(['PWR-01', 'DB-01']);
    expect(remaining.some((scenario) => scenario.id === 'PWR-01')).toBe(false);
    expect(remaining.some((scenario) => scenario.id === 'QR-03')).toBe(true);
  });
});
