import { afterEach, describe, expect, it } from 'vitest';
import { isStrictCoach } from '../index.js';
import { isCoach as personaIdsIsCoach } from '../persona-ids.js';
import { configureEnforcement, validateToolCall } from '../../tools/runtime-enforcement.js';
import { isHandoffTargetOpen } from '../../tools/handoff/handoff-availability.js';

describe('strict coach predicate via personas barrel', () => {
  afterEach(() => {
    configureEnforcement({ blockViolations: false, enforceForPersonas: [] });
  });

  it('matches persona-ids isCoach exactly, returning false for unknown IDs', () => {
    const cases = ['unknown-id-xyz', 'marketplace-advisor', 'ferni', 'fern', 'coach', 'peter-john'];
    for (const id of cases) {
      expect(isStrictCoach(id)).toBe(personaIdsIsCoach(id));
    }
    expect(isStrictCoach('unknown-id-xyz')).toBe(false);
    expect(isStrictCoach('ferni')).toBe(true);
    expect(isStrictCoach('peter-john')).toBe(false);
  });

  it('does not treat unknown persona IDs as coach in runtime-enforcement', () => {
    configureEnforcement({ blockViolations: true });
    expect(validateToolCall('ferni', 'analyzeStock').allowed).toBe(true);
    const unknown = validateToolCall('unknown-id-xyz', 'analyzeStock');
    expect(unknown.allowed).toBe(false);
    expect(unknown.suggestedOwner).toBe('peter-john');
  });

  it('does not treat unknown/marketplace persona IDs as coach in handoff-availability', () => {
    expect(isHandoffTargetOpen('ferni', null, 'free')).toBe(true);
    expect(isHandoffTargetOpen('unknown-id-xyz', null, 'free')).toBe(false);
  });
});
