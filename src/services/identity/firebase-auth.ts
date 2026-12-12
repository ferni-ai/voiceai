/**
 * Firebase Authentication Service (Backend)
 *
 * Verifies Firebase ID tokens from the frontend.
 * Used by auth-middleware.ts to authenticate API requests.
 *
 * Token Verification Flow:
 * 1. Frontend gets Firebase ID token from firebase.auth().currentUser.getIdToken()
 * 2. Frontend sends token in Authorization: Bearer header
 * 3. Backend verifies token using Firebase Admin SDK
 * 4. Extracts user ID (UID) and claims
 *
 * @module FirebaseAuth
 */

import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { createLogger } from '../../utils/safe-logger.js';
import { nonAccountPrefixOf } from '../../utils/synthetic-user.js';
import { erasureErrorCode } from '../platform/erasure-step.js';
import {
  invalidateAccount,
  isAuthCheckUnavailable,
  verifyIdTokenChecked,
  type TokenCheckOptions,
} from './token-revocation.js';
import { maskPhone } from '../../utils/privacy/phone-mask.js';

const log = createLogger({ module: 'FirebaseAuth' });

// ============================================================================
// ENVIRONMENT DETECTION
// ============================================================================

/**
 * Check if we're running in production.
 */
function isProduction(): boolean {
  const nodeEnv = process.env.NODE_ENV;
  const gcpProject = process.env.GOOGLE_CLOUD_PROJECT;
  const cloudRun = process.env.K_SERVICE;
  return nodeEnv === 'production' || !!gcpProject || !!cloudRun;
}

// ============================================================================
// TYPES
// ============================================================================

export interface VerifiedToken {
  /** Firebase User ID */
  uid: string;
  /** User's email (if available) */
  email?: string;
  /** Whether email is verified */
  emailVerified: boolean;
  /** Provider ID (google.com, apple.com, password, anonymous) */
  signInProvider?: string;
  /** Whether user is anonymous */
  isAnonymous: boolean;
  /** Custom claims (including admin flag) */
  claims: Record<string, unknown>;
  /** Token expiration time (Unix timestamp in seconds) */
  expiresAt: number;
}

export type TokenVerificationResult = VerifiedToken | { expired: true } | null;

/** Type guard: true if the result is a successfully verified token (not expired, not null) */
export function isVerifiedToken(
  result: TokenVerificationResult
): result is VerifiedToken {
  return result !== null && !('expired' in result);
}

// ============================================================================
// INITIALIZATION
// ============================================================================

let isInitialized = false;

/**
 * Initialize Firebase Admin SDK if not already initialized.
 * Uses application default credentials (ADC) in production.
 */
/**
 * Whether a bearer token claims to be a Firebase ID token, read from its payload without
 * verifying anything. Google service tokens (Cloud Scheduler's OIDC token, issuer
 * accounts.google.com) fail Firebase verification by design, and the route that receives them
 * verifies them itself, so that failure isn't a failed sign-in. A token we can't read counts.
 */
export function claimsFirebaseIssuer(token: string): boolean {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as {
      iss?: unknown;
    };
    return typeof payload.iss !== 'string' || payload.iss.startsWith('https://securetoken.google.com/');
  } catch {
    return true;
  }
}

export function ensureFirebaseAdmin(): boolean {
  return ensureInitialized();
}

function ensureInitialized(): boolean {
  if (isInitialized) {
    return true;
  }

  // Check if already initialized by another module
  if (getApps().length > 0) {
    isInitialized = true;
    return true;
  }

  try {
    // Check for service account key file first
    const serviceAccountPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

    if (serviceAccountPath) {
      log.info('Initializing Firebase Admin with service account');
      initializeApp({
        credential: applicationDefault(),
      });
    } else if (process.env.FIREBASE_PROJECT_ID) {
      // Use project ID with ADC (works on Cloud Run, GCE, etc.)
      log.info('Initializing Firebase Admin with project ID and ADC');
      initializeApp({
        credential: applicationDefault(),
        projectId: process.env.FIREBASE_PROJECT_ID,
      });
    } else {
      // Try to initialize with ADC only (may work on GCP)
      log.info('Initializing Firebase Admin with default credentials');
      try {
        initializeApp();
      } catch {
        log.warn('Firebase Admin initialization failed - token verification disabled');
        return false;
      }
    }

    isInitialized = true;
    log.info('Firebase Admin SDK initialized');
    return true;
  } catch (error) {
    log.error({ error: String(error) }, 'Failed to initialize Firebase Admin SDK');
    return false;
  }
}

// ============================================================================
// TOKEN VERIFICATION
// ============================================================================

/**
 * Verify a Firebase ID token, and check it against its account: a token whose account
 * was deleted or disabled, or that was revoked, is refused. It used to skip that check,
 * so an ID token from before account deletion kept working for up to an hour and
 * GET /api/user/profile recreated the erased person's record (#2966). The account is
 * looked up at most once a minute (token-revocation.ts). When it can't be checked (Auth
 * down, no recent state), this throws, as it does when Firebase isn't initialized: the
 * caller answers 503, never 401 and never a pass.
 *
 * SECURITY: In production, this will throw if Firebase is not initialized.
 * This prevents silent auth bypass due to misconfiguration.
 *
 * @param idToken - The Firebase ID token from the frontend
 * @param options - `{ strict: true }` for approval, consent, payment and step-up checks
 * @returns Verified token info, `{ expired: true }` if token is expired, or null if invalid
 * @throws Error in production if Firebase is not initialized, or the account can't be checked
 */
export async function verifyFirebaseToken(
  idToken: string,
  options: TokenCheckOptions = {}
): Promise<VerifiedToken | { expired: true } | null> {
  if (!ensureInitialized()) {
    if (isProduction()) {
      // SECURITY: In production, fail hard if Firebase isn't initialized
      // This prevents silent auth bypass due to misconfiguration
      log.error('SECURITY: Firebase Admin not initialized in production - rejecting token');
      throw new Error('Authentication service unavailable');
    }
    log.debug('Firebase Admin not initialized - token verification skipped (dev mode)');
    return null;
  }

  try {
    const decodedToken = await verifyIdTokenChecked(getAuth(), idToken, options);

    // Determine if user is anonymous
    // Anonymous users have the 'anonymous' provider and no email
    const isAnonymous =
      decodedToken.firebase?.sign_in_provider === 'anonymous' || !decodedToken.email;

    const result: VerifiedToken = {
      uid: decodedToken.uid,
      email: decodedToken.email,
      emailVerified: decodedToken.email_verified || false,
      signInProvider: decodedToken.firebase?.sign_in_provider,
      isAnonymous,
      claims: {
        admin: decodedToken.admin === true,
        ...decodedToken,
      },
      expiresAt: decodedToken.exp,
    };

    log.debug(
      { uid: `${result.uid.substring(0, 8)}...`, isAnonymous, provider: result.signInProvider },
      'Firebase token verified'
    );

    return result;
  } catch (error) {
    if (isAuthCheckUnavailable(error)) throw error; // its account couldn't be checked: a 503
    // Handle specific Firebase errors
    if (error instanceof Error) {
      const { code } = error as { code?: string };

      switch (code) {
        case 'auth/id-token-expired':
          log.debug('Firebase token expired');
          return { expired: true as const };
        case 'auth/id-token-revoked':
        case 'auth/user-not-found': // the account was deleted after the token was issued
        case 'auth/user-disabled':
          log.warn({ code }, 'Firebase token refused: revoked, or its account is gone');
          break;
        case 'auth/argument-error':
          log.debug('Invalid Firebase token format');
          break;
        default:
          log.warn({ error: error.message, code }, 'Firebase token verification failed');
      }
    }

    return null;
  }
}

/**
 * Get Firebase user by UID.
 * Useful for checking user status, custom claims, etc.
 * An anon: or onbehalf: session id names no account, so it is never looked up
 * (each lookup used to fail and log an error).
 */
export async function getFirebaseUser(uid: string): Promise<UserRecord | null> {
  if (nonAccountPrefixOf(uid.trim()) !== undefined) return null;
  if (!ensureInitialized()) {
    return null;
  }

  try {
    return await getAuth().getUser(uid);
  } catch (error) {
    log.error({ error: String(error), uid }, 'Failed to get Firebase user');
    return null;
  }
}

/** Lookup failures that mean the user doesn't exist, not that the lookup failed */
const NO_SUCH_USER = new Set(['auth/user-not-found', 'auth/invalid-uid']);

/**
 * getFirebaseUser for callers that must not take a failed lookup for "no such user"
 * (account erasure, which deletes by the user's email and phone): null only when
 * Firebase says the user doesn't exist, or the id is one Firebase could never have
 * issued (auth/invalid-uid: a device id, or over 128 characters). Any other failure throws.
 */
export async function getFirebaseUserOrThrow(uid: string): Promise<UserRecord | null> {
  if (!ensureInitialized()) throw new Error('Firebase Admin is not initialized');
  try {
    return await getAuth().getUser(uid);
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && NO_SUCH_USER.has(code)) return null;
    throw error;
  }
}

/**
 * The Firebase user whose sign-in phone number is `e164`, or null. Firebase
 * only puts a number on an account through phone verification (or an admin),
 * and no two accounts share one, so this is a verified owner of the number.
 */
export async function getFirebaseUserByPhone(e164: string): Promise<UserRecord | null> {
  if (!ensureInitialized()) return null;
  try {
    return await getAuth().getUserByPhoneNumber(e164);
  } catch (error) {
    if ((error as { code?: string }).code !== 'auth/user-not-found') {
      log.error({ error: String(error) }, 'Failed to look up Firebase user by phone');
    }
    return null;
  }
}

/**
 * getFirebaseUserByPhone for callers that must not take a failed lookup for "nobody holds
 * this number" (inbound SMS attribution, sms-sender-account.ts): null only when Firebase
 * says no user has it. An Admin SDK that isn't initialized, or any other error, throws.
 */
export async function getFirebaseUserByPhoneOrThrow(
  e164: string
): Promise<UserRecord | null> {
  if (!ensureInitialized()) throw new Error('Firebase Admin is not initialized');
  try {
    return await getAuth().getUserByPhoneNumber(e164);
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code === 'auth/user-not-found') return null;
    throw error;
  }
}

/**
 * Set custom claims on a Firebase user.
 * Used for setting admin flag, subscription tier, etc.
 */
export async function setCustomClaims(
  uid: string,
  claims: Record<string, unknown>
): Promise<boolean> {
  if (!ensureInitialized()) {
    return false;
  }

  try {
    await getAuth().setCustomUserClaims(uid, claims);
    log.info({ uid: `${uid.substring(0, 8)}...`, claims }, 'Set custom claims');
    return true;
  } catch (error) {
    log.error({ error: String(error), uid }, 'Failed to set custom claims');
    return false;
  }
}

/**
 * Revoke all refresh tokens for a user.
 * Forces user to re-authenticate on all devices.
 */
export async function revokeRefreshTokens(uid: string): Promise<boolean> {
  if (!ensureInitialized()) {
    return false;
  }

  try {
    await getAuth().revokeRefreshTokens(uid);
    invalidateAccount(uid, 'revoked'); // this process refuses its tokens now, not in a minute
    log.info({ uid: `${uid.substring(0, 8)}...` }, 'Revoked refresh tokens');
    return true;
  } catch (error) {
    log.error({ error: String(error), uid }, 'Failed to revoke refresh tokens');
    return false;
  }
}

/**
 * Delete a Firebase user.
 * Used for GDPR account deletion.
 */
export async function deleteFirebaseUser(uid: string): Promise<boolean> {
  if (!ensureInitialized()) {
    return false;
  }

  try {
    await getAuth().deleteUser(uid);
    invalidateAccount(uid, 'gone');
    log.info({ uid: `${uid.substring(0, 8)}...` }, 'Deleted Firebase user');
    return true;
  } catch (error) {
    log.error(
      { error: erasureErrorCode(error), uid: `${uid.substring(0, 8)}...` },
      'Failed to delete Firebase user'
    );
    return false;
  }
}

/**
 * Switch a Firebase user's sign-in off or on. no_user: Firebase has no such user, or the id is
 * one it could never have issued. Never throws: any other failure answers 'failed'.
 */
export async function setFirebaseUserDisabled(
  uid: string,
  disabled: boolean
): Promise<'done' | 'no_user' | 'failed'> {
  if (!ensureInitialized()) return 'failed';
  try {
    await getAuth().updateUser(uid, { disabled });
    return 'done';
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && NO_SUCH_USER.has(code) ? 'no_user' : 'failed';
  }
}

export type AttachPhoneResult =
  { ok: true; e164: string } | { ok: false; reason: 'invalid-number' | 'in-use' | 'unavailable' };

/** The Firebase Auth calls attachVerifiedPhone makes (modular getAuth() in production). */
export interface PhoneAuthApi {
  getUserByPhoneNumber(phoneNumber: string): Promise<{ uid: string }>;
  updateUser(uid: string, update: { phoneNumber: string }): Promise<unknown>;
}

const NUMBER_IN_USE = new Set(['auth/phone-number-already-exists']);

/**
 * Put a number the user just proved they hold (SMS code) on their Firebase
 * account, which is what makes it a verified number (caller-recognition reads
 * it back). Never takes a number from another account: if one already holds
 * it, refuses with 'in-use'. Logs the last two digits only.
 */
export async function attachVerifiedPhone(
  uid: string,
  phone: string,
  api?: PhoneAuthApi
): Promise<AttachPhoneResult> {
  const { isValidPhoneNumber, normalizePhoneNumber } = await import('./user-identification.js');
  if (!isValidPhoneNumber(phone)) return { ok: false, reason: 'invalid-number' };
  const e164 = normalizePhoneNumber(phone);
  const tail = maskPhone(e164, 2);
  if (!api && !ensureInitialized()) return { ok: false, reason: 'unavailable' };
  const auth: PhoneAuthApi = api ?? getAuth();
  try {
    const holder = await auth.getUserByPhoneNumber(e164).catch((error: unknown) => {
      if ((error as { code?: string }).code === 'auth/user-not-found') return null;
      throw error;
    });
    if (holder && holder.uid !== uid) {
      log.warn({ uid: `${uid.substring(0, 8)}...`, tail }, 'Verified number is on another account');
      return { ok: false, reason: 'in-use' };
    }
    if (!holder) await auth.updateUser(uid, { phoneNumber: e164 });
    log.info({ uid: `${uid.substring(0, 8)}...`, tail }, 'Verified number on the account');
    return { ok: true, e164 };
  } catch (error) {
    if (NUMBER_IN_USE.has((error as { code?: string }).code ?? '')) {
      return { ok: false, reason: 'in-use' };
    }
    log.error({ error: String(error), tail }, 'Failed to put the verified number on the account');
    return { ok: false, reason: 'unavailable' };
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

export const firebaseAuth = {
  verifyToken: verifyFirebaseToken,
  getUser: getFirebaseUser,
  setCustomClaims,
  revokeRefreshTokens,
  deleteUser: deleteFirebaseUser,
};
