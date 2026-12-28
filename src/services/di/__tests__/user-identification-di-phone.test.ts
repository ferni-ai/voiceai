/**
 * The DI service has no phone normaliser of its own (#4944): its two phone methods hand
 * their arguments to the identity phone module and return its answers unchanged.
 *
 * The module is replaced with sentinels here, so a copy kept inside the service would
 * return a real number instead of the sentinel, and these rows would go red.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { UserIdentificationService } from '../user-identification-di.js';

const { normalizePhoneNumber, isValidPhoneNumber } = vi.hoisted(() => ({
  normalizePhoneNumber: vi.fn((_phone: string, _country?: string) => 'SENTINEL-NORMALIZED'),
  isValidPhoneNumber: vi.fn((_phone: string) => false),
}));

vi.mock('../../identity/phone-number.js', () => ({ normalizePhoneNumber, isValidPhoneNumber }));

const service = new UserIdentificationService({
  store: { getProfile: async () => null, saveProfile: async () => {} },
});

describe('UserIdentificationService phone methods delegate to identity/phone-number', () => {
  beforeEach(() => {
    normalizePhoneNumber.mockClear();
    isValidPhoneNumber.mockClear();
  });

  it('normalizePhoneNumber passes the number and country through and returns the answer', () => {
    expect(service.normalizePhoneNumber('202-555-0123', 'GB')).toBe('SENTINEL-NORMALIZED');
    expect(normalizePhoneNumber).toHaveBeenCalledWith('202-555-0123', 'GB');
  });

  it("normalizePhoneNumber's default country is still US", () => {
    service.normalizePhoneNumber('202-555-0123');
    expect(normalizePhoneNumber).toHaveBeenCalledWith('202-555-0123', 'US');
  });

  it('isValidPhoneNumber returns the module answer, even for a well-formed number', () => {
    // A copy inside the service would say true for this number; the sentinel says false.
    expect(service.isValidPhoneNumber('+12025550123')).toBe(false);
    expect(isValidPhoneNumber).toHaveBeenCalledWith('+12025550123');
  });
});
