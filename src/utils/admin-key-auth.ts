import { createHash, timingSafeEqual } from 'node:crypto';

/** Constant-time string comparison via SHA-256 digest (never leaks length or prefix). */
function timingSafeKeyEquals(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a).digest();
  const hashB = createHash('sha256').update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

/** Constant-time membership check across a set of configured keys (always scans every key). */
export function hasMatchingKey(keys: ReadonlySet<string>, candidate: string): boolean {
  let matched = false;
  for (const key of keys) {
    if (timingSafeKeyEquals(key, candidate)) matched = true;
  }
  return matched;
}

/**
 * Validate an admin key from X-Admin-Key / X-API-Key against configured ADMIN_API_KEYS
 * or ADMIN_KEY using constant-time comparison. Never accepts 'dev-mode' outside development.
 */
export function isValidAdminKey(
  candidate: string | undefined,
  extraKeys?: ReadonlySet<string>
): boolean {
  if (!candidate) return false;
  const runtimeAdminKeys = new Set(
    [
      ...(extraKeys ?? []),
      ...(process.env.ADMIN_API_KEYS || '')
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      ...(process.env.ADMIN_KEY ? [process.env.ADMIN_KEY.trim()] : []),
    ].filter(Boolean)
  );
  if (runtimeAdminKeys.size > 0 && hasMatchingKey(runtimeAdminKeys, candidate)) {
    return true;
  }
  return process.env.NODE_ENV === 'development' && candidate === 'dev-mode';
}
