import { describe, expect, it } from 'vitest';
import { cleanForFirestore } from '../document-sanitization.js';

describe('cleanForFirestore (L2 pure document sanitization)', () => {
  it('strips undefined values recursively and preserves defined primitives', () => {
    const input = {
      name: 'Ferni',
      empty: undefined,
      nested: { keep: 42, drop: undefined },
      list: [1, undefined, { a: 'ok', b: undefined }],
    };

    expect(cleanForFirestore(input)).toEqual({
      name: 'Ferni',
      nested: { keep: 42 },
      list: [1, { a: 'ok' }],
    });
  });

  it('converts Date instances to ISO strings and preserves Timestamp and FieldValue sentinels', () => {
    const date = new Date('2026-12-19T00:00:00.000Z');
    const timestampLike = { toDate: () => date };
    const sentinel = { _methodName: 'FieldValue.serverTimestamp' };

    const result = cleanForFirestore({
      date,
      timestampLike,
      sentinel,
    });

    expect(result.date).toBe('2026-12-19T00:00:00.000Z');
    expect(result.timestampLike).toBe(timestampLike);
    expect(result.sentinel).toBe(sentinel);
  });
});
