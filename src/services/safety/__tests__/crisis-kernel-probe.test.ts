import { afterEach, describe, expect, it, vi } from 'vitest';
import * as crisisGuard from '../crisis-guard.js';
import { probeCrisisKernelHealth } from '../crisis-kernel-probe.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('probeCrisisKernelHealth', () => {
  it('returns true when the safety kernel flags the probe at block severity with 988', () => {
    expect(probeCrisisKernelHealth({})).toBe(true);
  });

  it('fails closed when the kernel misses the crisis or omits 988', () => {
    vi.spyOn(crisisGuard, 'detectCrisis').mockReturnValueOnce({
      isCrisis: false,
      severity: 0,
      indicators: [],
    });
    expect(probeCrisisKernelHealth({})).toBe(false);

    vi.spyOn(crisisGuard, 'detectCrisis').mockReturnValueOnce({
      isCrisis: true,
      severity: crisisGuard.CRISIS_SEVERITY.block,
      indicators: ['explicit'],
      suggestedResponse: 'Please talk to someone you trust.',
    });
    expect(probeCrisisKernelHealth({})).toBe(false);
  });
});
