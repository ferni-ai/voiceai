/**
 * Fail-closed and document-ID validation tests for durable-firestore.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  db: null as unknown,
}));

vi.mock('../../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => h.db,
}));

import { getDurableFirestore, isValidFirestoreDocId } from '../durable-firestore.js';

describe('durable-firestore', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    h.db = null;
  });

  it('returns null in unit tests when Firestore is unavailable, but throws fail-closed in production', () => {
    h.db = null;
    expect(getDurableFirestore()).toBeNull();

    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => getDurableFirestore()).toThrow(/Firestore is unavailable/i);
  });

  it('rejects empty, slash, dot, reserved, and oversized Firestore document IDs', () => {
    expect(isValidFirestoreDocId('ok_id-123')).toBe(true);
    expect(isValidFirestoreDocId('')).toBe(false);
    expect(isValidFirestoreDocId('.')).toBe(false);
    expect(isValidFirestoreDocId('..')).toBe(false);
    expect(isValidFirestoreDocId('foo/bar')).toBe(false);
    expect(isValidFirestoreDocId('__name__')).toBe(false);
    expect(isValidFirestoreDocId('a'.repeat(1501))).toBe(false);
    expect(isValidFirestoreDocId(null)).toBe(false);
    expect(isValidFirestoreDocId(123)).toBe(false);
  });
});
