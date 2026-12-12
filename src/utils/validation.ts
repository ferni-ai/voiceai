/**
 * Input Validation Utilities
 *
 * Provides sanitization and validation for user-provided data
 * to prevent injection attacks and API misuse.
 *
 * ARCHITECTURE: Level 10 (utils) - can be imported by any layer
 */

import { getLogger } from './safe-logger.js';

const log = getLogger();

// ============================================================================
// EMAIL VALIDATION
// ============================================================================

/**
 * Validate email address format
 */
export function isValidEmail(email: string): boolean {
  // RFC 5322 compliant regex (simplified)
  const emailRegex =
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

  if (!email || typeof email !== 'string') return false;
  if (email.length > 254) return false; // Max email length per RFC

  return emailRegex.test(email);
}

/**
 * Validate email and return a result type
 */
export function validateEmail(email: string): { valid: boolean; error?: string } {
  if (!email || typeof email !== 'string') {
    return { valid: false, error: 'Email is required' };
  }
  if (!isValidEmail(email)) {
    return { valid: false, error: 'Invalid email format' };
  }
  return { valid: true };
}

/**
 * Sanitize email for logging (mask domain)
 */
export function sanitizeEmailForLog(email: string): string {
  if (!email || !email.includes('@')) return '[invalid]';
  const parts = email.split('@');
  const local = parts[0];
  const domain = parts[1];
  if (!local || !domain) return '[invalid]';
  const maskedLocal = local.length > 2 ? `${local.slice(0, 2)}***` : '***';
  return `${maskedLocal}@${domain}`;
}

// ============================================================================
// PHONE VALIDATION
// ============================================================================

/**
 * Validate phone number format (E.164 or common formats)
 */
export function isValidPhone(phone: string): boolean {
  if (!phone || typeof phone !== 'string') return false;

  // Remove common formatting
  const cleaned = phone.replace(/[\s\-\(\)\.]/g, '');

  // E.164 format: +[country code][number] (8-15 digits)
  const e164Regex = /^\+?[1-9]\d{7,14}$/;

  return e164Regex.test(cleaned);
}

/**
 * Validate phone and return a result type
 */
export function validatePhone(phone: string): { valid: boolean; error?: string } {
  if (!phone || typeof phone !== 'string') {
    return { valid: false, error: 'Phone number is required' };
  }
  if (!isValidPhone(phone)) {
    return { valid: false, error: 'Invalid phone number format' };
  }
  return { valid: true };
}

/**
 * Normalize phone to E.164 format
 */
export function normalizePhone(phone: string): string | null {
  if (!phone) return null;

  // Remove all non-digit characters except leading +
  let cleaned = phone.replace(/[^\d+]/g, '');

  // Handle US numbers without country code
  if (cleaned.length === 10 && !cleaned.startsWith('+')) {
    cleaned = `+1${cleaned}`;
  } else if (cleaned.length === 11 && cleaned.startsWith('1')) {
    cleaned = `+${cleaned}`;
  } else if (!cleaned.startsWith('+') && cleaned.length > 10) {
    cleaned = `+${cleaned}`;
  }

  // Validate the result
  if (!isValidPhone(cleaned)) {
    // Lengths only. Both values are someone's number: `cleaned` is not a key the log
    // redaction knows, and a number followed by an extension was printed whole.
    log.warn(
      { inputLength: phone.length, digitCount: cleaned.replace(/\D/g, '').length },
      'Invalid phone number after normalization'
    );
    return null;
  }

  return cleaned;
}

/**
 * Sanitize phone for logging (mask middle digits)
 */
export function sanitizePhoneForLog(phone: string): string {
  if (!phone) return '[invalid]';
  const cleaned = phone.replace(/[^\d+]/g, '');
  if (cleaned.length < 6) return '[invalid]';

  const start = cleaned.slice(0, 3);
  const end = cleaned.slice(-2);
  return `${start}****${end}`;
}

// ============================================================================
// TEXT SANITIZATION
// ============================================================================

/** How sanitizePlainText cleans text. The defaults are the tools' (#4900). */
interface PlainTextOptions {
  /** Longest result kept. Default 1000. */
  maxLength?: number;
  /** Also drop `<` and `>`. Default false. */
  stripAngleBrackets?: boolean;
  /** Cut to maxLength after removing characters, not before. Default false. */
  capAfterStrip?: boolean;
}

/**
 * Plain text with control characters removed (newlines and tabs kept), trimmed and
 * length-capped. A number is the maxLength, as the tools pass it.
 */
export function sanitizePlainText(text: string, limit: number | PlainTextOptions = {}): string {
  if (!text || typeof text !== 'string') return '';
  const {
    maxLength = 1000,
    stripAngleBrackets = false,
    capAfterStrip = false,
  } = typeof limit === 'number' ? { maxLength: limit } : limit;
  const strip = (s: string): string => {
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    const kept = s.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
    return stripAngleBrackets ? kept.replace(/[<>]/g, '') : kept;
  };
  const trimmed = text.trim();
  return capAfterStrip ? strip(trimmed).slice(0, maxLength) : strip(trimmed.slice(0, maxLength));
}

/**
 * Sanitize text for use in SQL queries (basic escaping)
 * Note: Always use parameterized queries when possible
 */
export function sanitizeForSql(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/'/g, "''").replace(/\\/g, '\\\\');
}
