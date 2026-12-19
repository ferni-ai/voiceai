/**
 * Pure Document Sanitization Utilities (L2 Shared Kernel)
 *
 * Vendor-free helpers for stripping `undefined` fields, converting Dates to ISO
 * strings, and sanitizing document path segments before persistence writes.
 * Preserves Firestore `Timestamp` (duck-typed via `.toDate()`) and `FieldValue`
 * transform sentinels (duck-typed via constructor name + `.isEqual()`) without
 * importing any database SDK into the shared kernel.
 *
 * @module utils/document-sanitize
 */

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function isOpaqueFieldTransform(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const ctorName = (value as { constructor?: { name?: string } }).constructor?.name;
  const looksLikeTransform =
    typeof ctorName === 'string' && (ctorName === 'FieldValue' || ctorName.endsWith('Transform'));
  const hasIsEqual = typeof (value as { isEqual?: unknown }).isEqual === 'function';
  return looksLikeTransform && hasIsEqual;
}

/** Remove top-level `undefined` values from an object. */
export function removeUndefined<T extends object>(obj: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as T;
}

/** Recursively remove `undefined` values from plain objects and arrays. */
export function deepRemoveUndefined<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return (obj as unknown[]).map((item) => deepRemoveUndefined(item)) as T;
  }
  if (typeof obj === 'object' && isPlainObject(obj)) {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      if (value !== undefined) {
        result[key] = deepRemoveUndefined(value);
      }
    }
    return result as T;
  }
  return obj;
}

/** Deterministically map free text to a safe single document ID path segment. */
export function sanitizeFirestoreDocId(input: string): string {
  const MAX_BYTES = 1400;
  let safe = input.replace(/\//g, '-').trim();
  if (safe === '.' || safe === '..') {
    safe = safe.replace(/\./g, '_dot_');
  }
  if (safe.length === 0) {
    safe = '_';
  }
  if (Buffer.byteLength(safe, 'utf8') > MAX_BYTES) {
    safe = Buffer.from(safe, 'utf8').subarray(0, MAX_BYTES).toString('utf8');
  }
  return safe;
}

/**
 * Recursively prepare a payload for Firestore writes by stripping `undefined`,
 * converting `Date` instances to ISO strings, and preserving `Timestamp` and
 * `FieldValue` transform sentinels by identity.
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
  if (isOpaqueFieldTransform(obj)) {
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
