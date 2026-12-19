/**
 * Pure L2 Record & Date Normalization Utilities.
 *
 * Zero-SDK, domain-safe helpers for preparing nested records for document
 * storage and normalizing heterogeneous timestamp representations into
 * standard JavaScript `Date` instances without importing Firestore/platform
 * SDKs into L3 domain modules.
 *
 * @module utils/record-normalization
 */

function isFieldTransformSentinel(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const ctorName = (value as { constructor?: { name?: string } }).constructor?.name;
  const looksLikeTransform =
    typeof ctorName === 'string' && (ctorName === 'FieldValue' || ctorName.endsWith('Transform'));
  const hasIsEqual = typeof (value as { isEqual?: unknown }).isEqual === 'function';
  return looksLikeTransform && hasIsEqual;
}

/**
 * Recursively strip `undefined` fields and convert `Date` values to ISO strings
 * while preserving opaque Timestamp objects (`.toDate()`) and FieldValue
 * transform sentinels by identity.
 */
export function cleanForFirestore<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (obj instanceof Date) {
    return obj.toISOString() as T;
  }

  if (
    typeof obj === 'object' &&
    'toDate' in obj &&
    typeof (obj as { toDate: unknown }).toDate === 'function'
  ) {
    return obj;
  }

  if (isFieldTransformSentinel(obj)) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return (obj as unknown[])
      .filter((item) => item !== undefined)
      .map((item) => cleanForFirestore(item)) as T;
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

function parseObjectTimestamp(value: object): Date | null {
  if ('toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if ('seconds' in value) {
    const obj = value as { seconds: number; nanoseconds?: number };
    return new Date(obj.seconds * 1000 + (obj.nanoseconds ?? 0) / 1_000_000);
  }
  if ('_seconds' in value) {
    const obj = value as { _seconds: number; _nanoseconds?: number };
    return new Date(obj._seconds * 1000 + (obj._nanoseconds ?? 0) / 1_000_000);
  }
  return null;
}

/**
 * Safely convert a Date, Timestamp-like object, serialized `{seconds/_seconds}`,
 * ISO string, or epoch number into a JavaScript `Date`.
 */
export function toSafeDate(value: unknown, fallback: Date = new Date()): Date {
  if (value === null || value === undefined || value === '' || value === false || value === 0) {
    return fallback;
  }
  if (value instanceof Date) return value;

  if (typeof value === 'object') {
    const fromObj = parseObjectTimestamp(value);
    if (fromObj !== null) return fromObj;
  }

  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  return fallback;
}

/**
 * Safely convert a timestamp-like value to a `Date`, returning `undefined` when nullish.
 */
export function toSafeDateOptional(value: unknown): Date | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  return toSafeDate(value);
}
