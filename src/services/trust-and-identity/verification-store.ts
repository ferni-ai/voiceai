/**
 * Verification Code Storage
 *
 * Persistent storage for phone verification codes using Firestore.
 * Codes expire after 10 minutes and are automatically cleaned up.
 *
 * Storage path: verification_codes/{codeId}
 *
 * @module VerificationStore
 */

import { randomInt, timingSafeEqual } from 'node:crypto';
import { type Firestore } from 'firebase-admin/firestore';
import { removeUndefined, cleanForFirestore } from '../../utils/firestore-utils.js';
import { getLogger } from '../../utils/safe-logger.js';
import { registerInterval } from '../../utils/interval-manager.js';
import { getAdminFirestore } from '../../utils/firebase-admin-app.js';
import { maskPhone } from '../../utils/privacy/phone-mask.js';

const log = getLogger().child({ module: 'VerificationStore' });

// ============================================================================
// TYPES
// ============================================================================

export interface VerificationCode {
  userId: string;
  phone: string;
  code: string;
  createdAt: Date;
  expiresAt: Date;
  attempts: number;
  verified: boolean;
  verifiedAt?: Date;
}

interface StoredVerificationCode {
  userId: string;
  phone: string;
  code: string;
  createdAt: FirebaseFirestore.Timestamp;
  expiresAt: FirebaseFirestore.Timestamp;
  attempts: number;
  verified: boolean;
  verifiedAt?: FirebaseFirestore.Timestamp;
}

// ============================================================================
// CONSTANTS
// ============================================================================

const COLLECTION_NAME = 'verification_codes';
const CODE_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS = 3;

// ============================================================================
// FIRESTORE ACCESS
// ============================================================================

let firestoreInstance: Firestore | null = null;

function getFirestoreInstance(): Firestore | null {
  if (!firestoreInstance) {
    try {
      firestoreInstance = getAdminFirestore();
    } catch {
      log.warn('Firestore not available - using in-memory fallback');
      return null;
    }
  }
  return firestoreInstance;
}

// ============================================================================
// IN-MEMORY FALLBACK (for development without Firestore)
// ============================================================================

const inMemoryStore = new Map<string, VerificationCode>();

// Cleanup expired codes periodically (every 5 minutes, managed by IntervalManager)
registerInterval(
  'verification-code-cleanup',
  () => {
    const now = new Date();
    for (const [key, code] of inMemoryStore.entries()) {
      if (code.expiresAt < now) {
        inMemoryStore.delete(key);
      }
    }
  },
  5 * 60 * 1000
);

// ============================================================================
// CORE FUNCTIONS
// ============================================================================

/** Constant-time comparison of two codes (a length mismatch is simply false). */
function sameCode(stored: string, provided: string): boolean {
  const a = Buffer.from(stored);
  const b = Buffer.from(provided);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Create a new verification code for a user
 */
export async function createVerificationCode(
  userId: string,
  phone: string
): Promise<{ code: string; expiresAt: Date }> {
  // A 6-digit code from the CSPRNG (Math.random is guessable).
  const code = randomInt(100000, 1000000).toString();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CODE_EXPIRY_MS);

  const verificationCode: VerificationCode = {
    userId,
    phone,
    code,
    createdAt: now,
    expiresAt,
    attempts: 0,
    verified: false,
  };

  // Try Firestore first
  const db = getFirestoreInstance();
  if (db) {
    try {
      const docRef = db.collection(COLLECTION_NAME).doc(userId);
      await docRef.set(
        removeUndefined({
          ...verificationCode,
          createdAt: now,
          expiresAt,
        })
      );

      log.info(
        { userId, phone: maskPhone(phone), expiresAt },
        'Verification code created in Firestore'
      );
    } catch (error) {
      log.warn({ error, userId }, 'Failed to save to Firestore - using in-memory');
      inMemoryStore.set(userId, verificationCode);
    }
  } else {
    // Use in-memory fallback
    inMemoryStore.set(userId, verificationCode);
    log.debug({ userId, phone: maskPhone(phone) }, 'Verification code created in-memory');
  }

  return { code, expiresAt };
}

/**
 * Verify a code provided by the user
 */
export async function verifyCode(
  userId: string,
  providedCode: string
): Promise<{
  valid: boolean;
  reason: 'success' | 'expired' | 'invalid' | 'max_attempts' | 'not_found';
  phone?: string;
}> {
  // Try Firestore first
  const db = getFirestoreInstance();
  let storedCode: VerificationCode | null = null;

  if (db) {
    try {
      const docRef = db.collection(COLLECTION_NAME).doc(userId);
      const doc = await docRef.get();

      if (doc.exists) {
        const data = doc.data() as StoredVerificationCode;
        storedCode = {
          ...data,
          createdAt: data.createdAt.toDate(),
          expiresAt: data.expiresAt.toDate(),
          verifiedAt: data.verifiedAt?.toDate(),
        };
      }
    } catch (error) {
      log.warn({ error, userId }, 'Failed to read from Firestore - checking in-memory');
    }
  }

  // Fallback to in-memory
  if (!storedCode) {
    storedCode = inMemoryStore.get(userId) || null;
  }

  // No code found
  if (!storedCode) {
    return { valid: false, reason: 'not_found' };
  }

  // A code is single-use: one already used (or from before codes were consumed) is gone.
  if (storedCode.verified) {
    await deleteVerificationCode(userId);
    return { valid: false, reason: 'not_found' };
  }

  // Expired
  if (storedCode.expiresAt < new Date()) {
    await deleteVerificationCode(userId);
    return { valid: false, reason: 'expired' };
  }

  // Too many attempts
  if (storedCode.attempts >= MAX_ATTEMPTS) {
    await deleteVerificationCode(userId);
    return { valid: false, reason: 'max_attempts' };
  }

  // Increment attempts
  storedCode.attempts++;

  // Right code: consumed on the spot, so it can never confirm twice. A delete that fails
  // throws (the confirm fails closed) rather than leaving a reusable code behind.
  if (sameCode(storedCode.code, providedCode)) {
    if (db) await db.collection(COLLECTION_NAME).doc(userId).delete();
    inMemoryStore.delete(userId);
    log.info({ userId, phone: maskPhone(storedCode.phone) }, '✅ Verification code validated');
    return { valid: true, reason: 'success', phone: storedCode.phone };
  }

  // Wrong code - update attempts
  if (db) {
    try {
      const docRef = db.collection(COLLECTION_NAME).doc(userId);
      await docRef.update(cleanForFirestore({ attempts: storedCode.attempts }));
    } catch {
      inMemoryStore.set(userId, storedCode);
    }
  } else {
    inMemoryStore.set(userId, storedCode);
  }

  log.debug({ userId, attempts: storedCode.attempts }, 'Invalid verification code attempt');
  return { valid: false, reason: 'invalid' };
}

/**
 * Get pending verification code for a user (without revealing the code)
 */
export async function getVerificationStatus(userId: string): Promise<{
  hasPendingCode: boolean;
  phone?: string;
  expiresAt?: Date;
  attemptsRemaining?: number;
  verified?: boolean;
} | null> {
  const db = getFirestoreInstance();
  let storedCode: VerificationCode | null = null;

  if (db) {
    try {
      const docRef = db.collection(COLLECTION_NAME).doc(userId);
      const doc = await docRef.get();

      if (doc.exists) {
        const data = doc.data() as StoredVerificationCode;
        storedCode = {
          ...data,
          createdAt: data.createdAt.toDate(),
          expiresAt: data.expiresAt.toDate(),
          verifiedAt: data.verifiedAt?.toDate(),
        };
      }
    } catch {
      // Fall through to in-memory
    }
  }

  if (!storedCode) {
    storedCode = inMemoryStore.get(userId) || null;
  }

  if (!storedCode) {
    return null;
  }

  // Check if expired
  if (storedCode.expiresAt < new Date()) {
    await deleteVerificationCode(userId);
    return null;
  }

  return {
    hasPendingCode: true,
    phone: storedCode.phone,
    expiresAt: storedCode.expiresAt,
    attemptsRemaining: MAX_ATTEMPTS - storedCode.attempts,
    verified: storedCode.verified,
  };
}

/**
 * Delete verification code (after verification or expiry)
 */
export async function deleteVerificationCode(userId: string): Promise<void> {
  const db = getFirestoreInstance();

  if (db) {
    try {
      const docRef = db.collection(COLLECTION_NAME).doc(userId);
      await docRef.delete();
    } catch (error) {
      log.warn({ error, userId }, 'Failed to delete from Firestore');
    }
  }

  inMemoryStore.delete(userId);
}

/** Firestore batch write limit */
const FIRESTORE_BATCH_LIMIT = 500;

/**
 * Cleanup expired codes (called periodically or on startup)
 */
export async function cleanupExpiredCodes(): Promise<number> {
  const db = getFirestoreInstance();
  let cleanedCount = 0;

  if (db) {
    try {
      const now = new Date();

      // Loop until all expired codes are cleaned (handle >500 codes)
      while (true) {
        const snapshot = await db
          .collection(COLLECTION_NAME)
          .where('expiresAt', '<', now)
          .limit(FIRESTORE_BATCH_LIMIT)
          .get();

        if (snapshot.empty) {
          break;
        }

        const batch = db.batch();
        snapshot.docs.forEach((doc) => {
          batch.delete(doc.ref);
        });

        await batch.commit();
        cleanedCount += snapshot.size;

        // If we got fewer than the limit, we're done
        if (snapshot.size < FIRESTORE_BATCH_LIMIT) {
          break;
        }
      }

      if (cleanedCount > 0) {
        log.info({ cleanedCount }, 'Expired verification codes cleaned up');
      }
    } catch (error) {
      log.warn({ error }, 'Failed to cleanup expired codes in Firestore');
    }
  }

  // Also cleanup in-memory
  const now = new Date();
  for (const [key, code] of inMemoryStore.entries()) {
    if (code.expiresAt < now) {
      inMemoryStore.delete(key);
      cleanedCount++;
    }
  }

  return cleanedCount;
}

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  createVerificationCode,
  verifyCode,
  getVerificationStatus,
  deleteVerificationCode,
  cleanupExpiredCodes,
};
