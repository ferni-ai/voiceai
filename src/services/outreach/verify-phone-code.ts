/**
 * Prove a member holds a phone number: text a code to it, then check the code
 * they read back and put the number on their own Firebase account. A number on
 * the Firebase account is what caller recognition reads, so this is the one
 * way a phone becomes "verified". Every place that offers it (Contact
 * Settings, a call) goes through these two functions, and so through the same
 * send limits (verification-text.ts) and confirm-try limits.
 *
 * - sendPhoneCode: texts a code to `phone` for `userId`. A refusal about the
 *   number itself ('quiet') looks like a send to the caller.
 * - confirmPhoneCode: checks `code` against the code pending for `userId`.
 *   Only the number the code went to is ever attached, never one the caller
 *   names now, and only when `attach` is true (the member's own signed-in
 *   account). A number already on another account is refused ('in-use').
 *
 * Logs show the last four digits only.
 *
 * @module services/outreach/verify-phone-code
 */
import { attachVerifiedPhone } from '../identity/firebase-auth.js';
import { linkPhoneToProfile } from '../identity/user-identification.js';
import {
  createVerificationCode,
  getVerificationStatus,
  verifyCode,
} from '../trust-and-identity/verification-store.js';
import { createLogger } from '../../utils/safe-logger.js';
import { redactNumbers } from './guarded-text.js';
import { reserveConfirmTry, textVerificationCode, type CodeOutcome } from './verification-text.js';

const log = createLogger({ module: 'verify-phone-code' });

const tail = (phone: string): string => phone.replace(/\D/g, '').slice(-4);

/** Text a verification code to `phone` for `userId`. */
export function sendPhoneCode(userId: string, phone: string, ip?: string): Promise<CodeOutcome> {
  const makeCode = async (e164: string): Promise<string> =>
    (await createVerificationCode(userId, e164)).code;
  return textVerificationCode(userId, phone, makeCode, undefined, ip);
}

export type ConfirmOutcome =
  { ok: true; phone: string; linked: boolean } | { ok: false; reason: 'failed' | 'in-use' };

/**
 * Check the code `userId` read back. 'failed' covers wrong, expired, used up,
 * no code pending and over the try limit alike, so a confirm can't tell anyone
 * which. `attach` puts the number on the account; leave it false for anyone
 * acting for someone else.
 */
export async function confirmPhoneCode(
  userId: string,
  code: string,
  attach: boolean
): Promise<ConfirmOutcome> {
  // Tries are capped per (user, number): the number their pending code went to.
  const pendingFor = (await getVerificationStatus(userId))?.phone;
  if (pendingFor && (await reserveConfirmTry(userId, pendingFor)) !== 'ok') {
    log.warn({ phone: tail(pendingFor), reason: 'confirm-limit' }, 'Confirm refused');
    return { ok: false, reason: 'failed' };
  }
  const result = await verifyCode(userId, code);
  if (!result.valid || !result.phone) {
    log.info({ reason: result.reason }, 'Confirm refused');
    return { ok: false, reason: 'failed' };
  }
  const verified = result.phone;
  log.info({ phone: tail(verified) }, 'Phone verified');
  if (!attach) return { ok: true, phone: verified, linked: false };
  const linked = await attachVerifiedPhone(userId, verified);
  if (!linked.ok && linked.reason === 'in-use') return { ok: false, reason: 'in-use' };
  if (linked.ok) {
    void linkPhoneToProfile(userId, verified).catch((err: unknown) => {
      log.warn(
        { error: redactNumbers(String(err)), phone: tail(verified) },
        'Best-effort phone-to-profile link failed'
      );
    });
  }
  return { ok: true, phone: verified, linked: linked.ok };
}
