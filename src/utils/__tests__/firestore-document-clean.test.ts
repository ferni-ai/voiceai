import { describe, expect, it } from 'vitest';
import { cleanForFirestore } from '../firestore-document-clean.js';

class ServerTimestampTransform {
  isEqual(other: unknown): boolean {
    return other instanceof ServerTimestampTransform;
  }
}

describe('cleanForFirestore (L2 pure)', () => {
  it('strips nested undefined fields and undefined array items while converting Dates to ISO', () => {
    const date = new Date('2026-12-19T12:00:00.000Z');
    const cleaned = cleanForFirestore({
      name: 'Maya',
      skipped: undefined,
      createdAt: date,
      nested: { keep: 1, drop: undefined },
      list: ['a', undefined, { x: 2, y: undefined }],
    });

    expect(cleaned).toEqual({
      name: 'Maya',
      createdAt: '2026-12-19T12:00:00.000Z',
      nested: { keep: 1 },
      list: ['a', { x: 2 }],
    });
  });

  it('preserves Timestamp-like objects and FieldValue/Transform sentinels by reference', () => {
    const ts = { toDate: () => new Date('2026-12-19T00:00:00.000Z') };
    const sentinel = new ServerTimestampTransform();

    const cleaned = cleanForFirestore({ ts, updatedAt: sentinel });
    expect(cleaned.ts).toBe(ts);
    expect(cleaned.updatedAt).toBe(sentinel);
  });
});
