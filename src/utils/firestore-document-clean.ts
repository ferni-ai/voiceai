/**
 * Pure L2 Document Sanitization for Firestore Writes.
 *
 * Strips `undefined` values recursively, converts `Date` instances to ISO
 * strings, and preserves Firestore `Timestamp` and `FieldValue`/`FieldTransform`
 * sentinels by structural duck-typing — with zero vendor SDK imports so L3
 * domain modules stay decoupled from L1 `@google-cloud/firestore`.
 *
 * @module utils/firestore-document-clean
 */

function isFieldValueSentinel(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const ctorName = (value as { constructor?: { name?: string } }).constructor?.name;
  const looksLikeTransform =
    typeof ctorName === 'string' && (ctorName === 'FieldValue' || ctorName.endsWith('Transform'));
  const hasIsEqual = typeof (value as { isEqual?: unknown }).isEqual === 'function';
  return looksLikeTransform && hasIsEqual;
}

function isTimestampLike(value: object): boolean {
  return 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function';
}

/**
 * Recursively clean an object for Firestore writes:
 * 1. Removes `undefined` properties and array entries.
 * 2. Converts `Date` instances to ISO strings.
 * 3. Preserves `Timestamp` and `FieldValue` sentinel transforms by identity.
 */
export function cleanForFirestore<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (obj instanceof Date) {
    return obj.toISOString() as T;
  }

  if (typeof obj === 'object' && isTimestampLike(obj)) {
    return obj;
  }

  if (isFieldValueSentinel(obj)) {
    return obj;
  }

  if (Array.isArray(obj)) {
    const items: unknown[] = obj;
    return items.filter((item) => item !== undefined).map((item) => cleanForFirestore(item)) as T;
  }

  if (typeof obj === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      if (value !== undefined) {
        result[key] = cleanForFirestore(value);
      }
    }
    return result as T;
  }

  return obj;
}
