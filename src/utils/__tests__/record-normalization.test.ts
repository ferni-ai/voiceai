import { describe, expect, it } from 'vitest';
import { cleanForFirestore, toSafeDate, toSafeDateOptional } from '../record-normalization.js';

describe('record-normalization', () => {
  it('strips undefined values, converts Dates to ISO strings, and preserves Timestamps and FieldValue sentinels', () => {
    const tsLike = { toDate: (): Date => new Date('2026-01-01T00:00:00.000Z') };
    class ServerTimestampTransform {
      isEqual(other: unknown): boolean {
        return other === this;
      }
    }
    const sentinel = new ServerTimestampTransform();

    const cleaned = cleanForFirestore({
      keep: 'ok',
      drop: undefined,
      when: new Date('2026-05-01T10:00:00.000Z'),
      tsLike,
      sentinel,
      nested: { a: 1, b: undefined },
      list: [1, undefined, { x: undefined, y: 2 }],
    });

    expect(cleaned).toEqual({
      keep: 'ok',
      when: '2026-05-01T10:00:00.000Z',
      tsLike,
      sentinel,
      nested: { a: 1 },
      list: [1, { y: 2 }],
    });
    expect(cleaned.sentinel).toBe(sentinel);
    expect(cleaned.tsLike).toBe(tsLike);
  });

  it('normalizes Date, Timestamp-like, serialized seconds, ISO strings, and nullish optionals', () => {
    const fallback = new Date('2026-01-01T00:00:00.000Z');
    expect(toSafeDate(null, fallback)).toBe(fallback);
    expect(toSafeDate({ seconds: 1_700_000_000, nanoseconds: 0 }).getTime()).toBe(
      1_700_000_000_000
    );
    expect(toSafeDate({ _seconds: 1_700_000_000 }).getTime()).toBe(1_700_000_000_000);
    expect(toSafeDate('2026-06-15T00:00:00.000Z').toISOString()).toBe('2026-06-15T00:00:00.000Z');
    expect(toSafeDateOptional(undefined)).toBeUndefined();
    expect(toSafeDateOptional('2026-06-15T00:00:00.000Z')?.toISOString()).toBe(
      '2026-06-15T00:00:00.000Z'
    );
  });
});
