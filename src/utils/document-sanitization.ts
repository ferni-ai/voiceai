/**
 * Pure L2 Document Sanitization Utilities.
 *
 * Strips `undefined` values recursively, converts `Date` instances to ISO-8601
 * strings, and preserves Firestore Timestamp / FieldValue sentinel objects by
 * duck-typing without importing any L1 vendor SDK.
 *
 * @module utils/document-sanitization
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTimestampLike(value: Record<string, unknown>): boolean {
  return 'toDate' in value && typeof value.toDate === 'function';
}

function isFieldValueSentinel(value: Record<string, unknown>): boolean {
  const ctorName = value.constructor?.name;
  if (
    ctorName === 'ServerTimestampTransform' ||
    ctorName === 'DeleteTransform' ||
    ctorName === 'NumericIncrementTransform' ||
    ctorName === 'ArrayUnionTransform' ||
    ctorName === 'ArrayRemoveTransform' ||
    ctorName === 'FieldValue'
  ) {
    return true;
  }
  return typeof value._methodName === 'string';
}

/**
 * Recursively removes `undefined` fields, converts `Date` objects to ISO
 * strings, and preserves Timestamp and FieldValue sentinel objects by identity.
 */
export function cleanForFirestore<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (obj instanceof Date) {
    return obj.toISOString() as T;
  }

  if (Array.isArray(obj)) {
    const items: unknown[] = obj;
    const cleaned = items
      .filter((item) => item !== undefined)
      .map((item) => cleanForFirestore(item));
    return cleaned as T;
  }

  if (isRecord(obj)) {
    if (isTimestampLike(obj) || isFieldValueSentinel(obj)) {
      return obj as T;
    }
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (value !== undefined) {
        result[key] = cleanForFirestore(value);
      }
    }
    return result as T;
  }

  return obj;
}
