/**
 * Phone numbers as identity keys: one normaliser, its validity check and the display form.
 *
 * Pure, with no store or I/O, so the DI service and the identity module share one copy
 * instead of keeping their own (#4944). Outputs are pinned byte-for-byte by
 * `__tests__/phone-number.test.ts`; stored lookups depend on them.
 *
 * @module services/identity/phone-number
 */

/**
 * Normalize phone number to E.164 format for consistent lookup
 * Examples:
 *   +1 (555) 123-4567 → +15551234567
 *   555-123-4567 → +15551234567 (assumes US)
 *   +44 20 7946 0958 → +442079460958
 */
export function normalizePhoneNumber(phone: string, defaultCountry = 'US'): string {
  // Remove all non-digit characters except leading +
  let normalized = phone.replace(/[^\d+]/g, '');

  // If starts with +, it's already international
  if (normalized.startsWith('+')) {
    return normalized;
  }

  // Handle US numbers (default)
  if (defaultCountry === 'US') {
    // Remove leading 1 if present
    if (normalized.length === 11 && normalized.startsWith('1')) {
      normalized = normalized.substring(1);
    }

    // Add US country code
    if (normalized.length === 10) {
      return `+1${normalized}`;
    }
  }

  // For other formats, just add + prefix if missing
  return normalized.startsWith('+') ? normalized : `+${normalized}`;
}

/**
 * Validate phone number format
 */
export function isValidPhoneNumber(phone: string): boolean {
  const normalized = normalizePhoneNumber(phone);
  // E.164 format: + followed by 7-15 digits
  return /^\+\d{7,15}$/.test(normalized);
}

/**
 * Format phone number for display
 */
export function formatPhoneForDisplay(phone: string): string {
  const normalized = normalizePhoneNumber(phone);

  // US format
  if (normalized.startsWith('+1') && normalized.length === 12) {
    const area = normalized.substring(2, 5);
    const prefix = normalized.substring(5, 8);
    const line = normalized.substring(8, 12);
    return `(${area}) ${prefix}-${line}`;
  }

  return normalized;
}
