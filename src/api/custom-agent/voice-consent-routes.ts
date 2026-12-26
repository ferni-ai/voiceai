/**
 * Spoken consent before a voice is cloned (TWIN_VOICE_CONSENT, off by default).
 *
 * - POST /api/custom-agents/:agentId/voice/consent
 *   body { forWhom: 'self' | 'other', subjectName?, timeZone? }
 *   → 200 { consentId, text, expiresAt }: the statement to read aloud.
 * - POST /api/custom-agents/:agentId/voice/consent/:consentId/verify
 *   body { audio: base64, mimeType }
 *   → 200 { verified: true, consentId } on a matching reading,
 *     422 { verified: false, readAgain, attemptsLeft } when a part didn't match.
 *
 * With the flag off both answer 404 before reading the body, as if they weren't there.
 * A reading is transcribed, so it counts against the journal's transcribe limits and
 * shared audio budget, the same as a journal entry.
 * The rules live in services/custom-agent/use-cases/voice-consent-session.ts.
 *
 * @module api/custom-agent/voice-consent-routes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import { base64JsonBodyBytes } from '../bounded-body.js';
import { parseBody } from '../helpers.js';
import { rateLimit } from '../auth-middleware.js';
import {
  defaultVoiceConsentDeps,
  MAX_TRANSCRIBE_BYTES,
  startVoiceConsent,
  verifyVoiceConsent,
  withTranscribeCaller,
  type VoiceConsentDeps,
} from '../../services/custom-agent/index.js';
import { getClientIp } from '../../utils/client-ip.js';
import { rateLimitIpKey } from '../../utils/rate-limit-ip-key.js';
import { refusedBySharedPools, refusedByTranscribeLimits } from '../journal-transcribe-limits.js';
import { sentTranscribeRefusal, transcribePrincipal } from '../transcribe-refusal.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { firestoreVoiceConsentStore } from '../../services/stores/voice-consent-store.js';
import { isSignedInAccount } from '../../services/identity/verified-caller.js';
import { sendJson } from './helpers.js';

interface StartBody {
  forWhom?: unknown;
  subjectName?: unknown;
  timeZone?: unknown;
}

interface VerifyBody {
  audio?: unknown;
  mimeType?: unknown;
}

const START_STATUS = {
  agent_not_found: 404,
  account_name_needed: 409,
  name_not_speakable: 400,
} as const;

const VERIFY_STATUS = {
  not_found: 404,
  expired: 410,
  already_verified: 409,
  too_many_tries: 429,
  transcription_failed: 502,
  speaker_check_unavailable: 503,
} as const;

const text = (value: unknown, max: number): string | undefined =>
  typeof value === 'string' ? value.slice(0, max) : undefined;

/** The use case on Firestore, or null when there is no database to keep consents in. */
function productionDeps(): VoiceConsentDeps | null {
  const db = getFirestoreDb();
  return db ? defaultVoiceConsentDeps(firestoreVoiceConsentStore(db)) : null;
}

/** Whether the path is a consent route: [agentId, 'voice', 'consent', ...]. */
function isVoiceConsentPath(segments: readonly string[]): boolean {
  return segments.length >= 3 && segments[1] === 'voice' && segments[2] === 'consent';
}

/**
 * Answers a consent route. Returns false for a path under voice/consent that isn't one,
 * so the router can fall through to its own 404.
 */
export async function handleVoiceConsentRoute(
  req: IncomingMessage,
  res: ServerResponse,
  auth: { userId: string; signInProvider?: string },
  segments: readonly string[],
  deps?: VoiceConsentDeps
): Promise<boolean> {
  if (!isVoiceConsentPath(segments)) return false;
  const method = req.method || 'GET';
  const isStart = method === 'POST' && segments.length === 3;
  const isVerify = method === 'POST' && segments.length === 5 && segments[4] === 'verify';
  if (!isStart && !isVerify) return false;
  if (!flagOn('TWIN_VOICE_CONSENT')) {
    sendJson(res, 404, { error: 'Not found' });
    return true;
  }
  // A consent names the account holder, so it needs a real sign-in (phone counts). Not
  // auth's isAnonymous: that is also true for a phone-only sign-in with no email.
  if (!isSignedInAccount(auth.signInProvider)) {
    sendJson(res, 403, { error: 'sign_in_needed' });
    return true;
  }
  const { userId } = auth;
  const wired = deps ?? productionDeps();
  if (!wired) {
    sendJson(res, 503, { error: 'Busy right now, try again soon.' });
    return true;
  }
  if (isStart) await startConsent(req, res, wired, userId, segments[0]);
  else await verifyConsent(req, res, wired, userId, segments);
  return true;
}

async function startConsent(
  req: IncomingMessage,
  res: ServerResponse,
  deps: VoiceConsentDeps,
  userId: string,
  agentId: string
): Promise<void> {
  // Each start writes a record: 10 an hour per person is plenty for a few retakes
  const limit = {
    maxRequests: 10,
    windowMs: 60 * 60 * 1000,
    keyPrefix: 'voice-consent-start',
    keyGenerator: () => `user:${userId}`,
  };
  if (rateLimit(req, res, limit)) return; // 429 already sent
  // A JSON null parses to null: read it as an empty body
  const body = (await parseBody<StartBody | null>(req, { maxBytes: 4096 })) ?? {};
  if (body.forWhom !== 'self' && body.forWhom !== 'other') {
    sendJson(res, 400, { error: 'forWhom must be self or other' });
    return;
  }
  const result = await startVoiceConsent(deps, userId, agentId, {
    forWhom: body.forWhom,
    subjectName: text(body.subjectName, 200),
    timeZone: text(body.timeZone, 64),
  });
  if (!result.ok) sendJson(res, START_STATUS[result.error], { error: result.error });
  else sendJson(res, 200, result);
}

async function verifyConsent(
  req: IncomingMessage,
  res: ServerResponse,
  deps: VoiceConsentDeps,
  userId: string,
  [agentId, , , consentId]: readonly string[]
): Promise<void> {
  const ip = rateLimitIpKey(getClientIp(req));
  // Signed-in only (checked above), so per-account limits, phone sign-ins included: a
  // phone uid costs an SMS to make, unlike an anonymous one.
  const caller = { userId, isAnonymous: false };
  if (await refusedByTranscribeLimits(res, ip, caller)) return; // 429 already sent
  const body =
    (await parseBody<VerifyBody | null>(req, {
      maxBytes: base64JsonBodyBytes(MAX_TRANSCRIBE_BYTES),
    })) ?? {};
  const audio = text(body.audio, Number.MAX_SAFE_INTEGER);
  if (!audio) {
    sendJson(res, 400, { error: 'Audio data is required' });
    return;
  }
  const mimeType = text(body.mimeType, 100) || 'audio/webm';
  if (await refusedBySharedPools(res, caller)) return; // 503 already sent
  try {
    const result = await withTranscribeCaller(transcribePrincipal(ip, caller), async () =>
      verifyVoiceConsent(deps, userId, agentId, consentId, {
        audio: Buffer.from(audio, 'base64'),
        mimeType,
      })
    );
    if (!result.ok) sendJson(res, VERIFY_STATUS[result.error], { error: result.error });
    else sendJson(res, result.verified ? 200 : 422, result);
  } catch (error) {
    if (sentTranscribeRefusal(res, error)) return; // 413 too long, or 503 budget spent
    throw error;
  }
}
