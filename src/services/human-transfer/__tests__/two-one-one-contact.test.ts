/**
 * 211 is offered by calling 211. Its text short code is state-specific, so the transfer table
 * must not carry one for a national referral (#4911).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/safe-logger.js', () => {
  const log = (): Record<string, unknown> => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => log()),
  });
  return { createLogger: log, getLogger: log, safeLog: log };
});

import { getAvailableServices } from '../transfer-flow.js';
import type { EscalationType } from '../types.js';

const TYPES: EscalationType[] = [
  'crisis_immediate',
  'crisis_support',
  'therapy',
  'psychiatry',
  'coaching',
  'legal',
  'medical',
  'financial',
  'none',
];

describe('211 in the transfer table (#4911)', () => {
  it('a financial escalation is offered 211 by phone, with no text route', () => {
    const [service] = getAvailableServices('financial');
    expect(service?.name).toBe('211');
    expect(service?.phone).toBe('211');
    expect(service?.sms).toBeUndefined();
  });

  it.each(TYPES)('no %s service offers a 211 text short code', (type) => {
    for (const s of getAvailableServices(type)) {
      expect(`${s.sms ?? ''} ${s.phone ?? ''}`).not.toMatch(/898211/);
    }
  });
});
