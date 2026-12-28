/**
 * #1212 Signed Dispatch Session Identity (`SIGNED_DISPATCH_IDENTITY=on`).
 *
 * Enforces HMAC-SHA256 / HS256 JWT-signed dispatch session identity at dispatch
 * auth entrypoints, rejecting forged or unsigned dispatch account claims
 * fail-closed with HTTP 401. Off by default for byte-identical baseline parity.
 *
 * Logs structured reason codes only — never raw tokens, secrets, or PII.
 *
 * @module api/auth/dispatch-session-signature
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  dispatchVerifySecrets,
  signDispatch,
  verifyOnBehalfDispatch,
  type DispatchSecrets,
} from '../../services/outreach/on-behalf-dispatch.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'DispatchSessionSignature' });

const SIGNED_DISPATCH_TTL_SEC = 10 * 60;
const CLOCK_SKEW_SEC = 60;
const JWT_HEADER_B64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString(
  'base64url'
);

const DISPATCH_ACCOUNT_CLAIM_FIELDS = [
  'user_id',
  'userId',
  'firebase_uid',
  'firebaseUid',
  'device_id',
  'deviceId',
  'auth_token',
  'token',
  'callerPhone',
  'familyUserId',
  'sponsoredIdentityId',
  'sponsorUserId',
] as const;

interface DispatchSessionClaims {
  sub: string;
  room?: string;
  deviceId?: string;
  iat: number;
  exp: number;
}

export type DispatchVerifyResult =
  | { ok: true; bypassed?: true; claims?: DispatchSessionClaims }
  | { ok: false; status: 401; reason: string };

function normalizeSecrets(secrets: DispatchSecrets): string[] {
  const list = Array.isArray(secrets) ? secrets : [secrets];
  return list.filter((s): s is string => typeof s === 'string' && s.length > 0);
}

function hmacB64Url(input: string, secret: string): string {
  return createHmac('sha256', secret).update(input).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function reject(reason: string): DispatchVerifyResult {
  log.warn(
    { event: 'DISPATCH_IDENTITY_REJECTED', reason, status: 401 },
    'Dispatch identity rejected'
  );
  return { ok: false, status: 401, reason };
}

/** Mint a short-lived HS256 JWT proving server-issued dispatch session identity. */
function signDispatchSessionToken(
  subject: { sub: string; room?: string; deviceId?: string },
  secret: string,
  nowMs: number = Date.now()
): string {
  const iat = Math.floor(nowMs / 1000);
  const payload: DispatchSessionClaims = {
    sub: subject.sub,
    ...(subject.room && { room: subject.room }),
    ...(subject.deviceId && { deviceId: subject.deviceId }),
    iat,
    exp: iat + SIGNED_DISPATCH_TTL_SEC,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signingInput = `${JWT_HEADER_B64}.${payloadB64}`;
  return `${signingInput}.${hmacB64Url(signingInput, secret)}`;
}

/** Verify an HS256 dispatch session JWT fail-closed (401 on any defect). */
function verifyDispatchSessionToken(
  token: string | undefined,
  opts: { secrets?: DispatchSecrets; expectedSub?: string; nowMs?: number } = {}
): DispatchVerifyResult {
  const keys = normalizeSecrets(opts.secrets ?? dispatchVerifySecrets());
  if (keys.length === 0) return reject('missing_secret');
  if (!token || typeof token !== 'string') return reject('missing_signature');

  const parts = token.split('.');
  if (parts.length !== 3) return reject('malformed_token');
  const [headerB64, payloadB64, sigB64] = parts;

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    return reject('malformed_token');
  }

  if (header.alg !== 'HS256') return reject('unsupported_alg');

  const signingInput = `${headerB64}.${payloadB64}`;
  if (!keys.some((key) => safeEqual(hmacB64Url(signingInput, key), sigB64))) {
    return reject('invalid_signature');
  }

  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  const iat = typeof payload.iat === 'number' ? payload.iat : NaN;
  const exp = typeof payload.exp === 'number' ? payload.exp : NaN;
  const nowSec = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  if (!sub || !Number.isFinite(iat) || !Number.isFinite(exp)) return reject('invalid_claims');
  if (nowSec > exp + CLOCK_SKEW_SEC || iat > nowSec + CLOCK_SKEW_SEC) {
    return reject('expired_token');
  }
  if (opts.expectedSub && sub !== opts.expectedSub) return reject('subject_mismatch');

  const claims: DispatchSessionClaims = {
    sub,
    ...(typeof payload.room === 'string' && { room: payload.room }),
    ...(typeof payload.deviceId === 'string' && { deviceId: payload.deviceId }),
    iat,
    exp,
  };
  log.info({ event: 'DISPATCH_IDENTITY_VERIFIED', kind: 'jwt' }, 'Dispatch identity verified');
  return { ok: true, claims };
}

/**
 * Sign outgoing LiveKit room/dispatch metadata when SIGNED_DISPATCH_IDENTITY=on.
 * Flag-off returns raw JSON.stringify(metadata) byte-identically.
 */
export function signDispatchMetadataPayload(
  metadata: Record<string, unknown>,
  roomName: string,
  env: Env = process.env
): string {
  if (!flagOn('SIGNED_DISPATCH_IDENTITY', env)) return JSON.stringify(metadata);
  const secret = env.DISPATCH_SIGNING_SECRET || env.LIVEKIT_API_SECRET || '';
  if (!secret) return JSON.stringify(metadata);

  const sub =
    (typeof metadata.firebase_uid === 'string' && metadata.firebase_uid) ||
    (typeof metadata.user_id === 'string' && metadata.user_id) ||
    (typeof metadata.device_id === 'string' && metadata.device_id) ||
    roomName;
  const token = signDispatchSessionToken(
    {
      sub,
      room: roomName,
      deviceId: typeof metadata.device_id === 'string' ? metadata.device_id : undefined,
    },
    secret
  );
  return JSON.stringify(signDispatch({ ...metadata, dispatch_session_token: token }, secret));
}

/**
 * Verify incoming LiveKit job metadata carries a valid HMAC or JWT dispatch
 * signature when SIGNED_DISPATCH_IDENTITY=on.
 */
function verifyDispatchMetadataIdentity(
  rawJobMetadata: string | undefined,
  parsedMetadata: Record<string, unknown>,
  opts: { secrets?: DispatchSecrets; env?: Env; nowMs?: number } = {}
): DispatchVerifyResult {
  if (!flagOn('SIGNED_DISPATCH_IDENTITY', opts.env ?? process.env)) {
    return { ok: true, bypassed: true };
  }
  const hasAccountClaim = DISPATCH_ACCOUNT_CLAIM_FIELDS.some(
    (k) => typeof parsedMetadata[k] === 'string' && String(parsedMetadata[k]).length > 0
  );
  if (!hasAccountClaim) return { ok: true };
  if (!rawJobMetadata) return reject('missing_raw_metadata');

  const secrets = opts.secrets ?? dispatchVerifySecrets();
  const token =
    typeof parsedMetadata.dispatch_session_token === 'string'
      ? parsedMetadata.dispatch_session_token
      : undefined;
  const claimedSub =
    (typeof parsedMetadata.firebase_uid === 'string' && parsedMetadata.firebase_uid) ||
    (typeof parsedMetadata.user_id === 'string' && parsedMetadata.user_id) ||
    (typeof parsedMetadata.userId === 'string' && parsedMetadata.userId) ||
    (typeof parsedMetadata.device_id === 'string' && parsedMetadata.device_id) ||
    undefined;

  if (token) {
    return verifyDispatchSessionToken(token, {
      secrets,
      expectedSub: claimedSub,
      nowMs: opts.nowMs,
    });
  }

  const now = opts.nowMs ?? Date.now();
  const signedAt = parsedMetadata.signedAt;
  const fresh =
    typeof signedAt === 'number' &&
    Number.isFinite(signedAt) &&
    now - signedAt <= SIGNED_DISPATCH_TTL_SEC * 1000 &&
    now - signedAt >= -CLOCK_SKEW_SEC * 1000;
  if (fresh && verifyOnBehalfDispatch(rawJobMetadata, secrets)) {
    log.info({ event: 'DISPATCH_IDENTITY_VERIFIED', kind: 'hmac' }, 'Dispatch identity verified');
    return { ok: true };
  }
  return reject('unsigned_or_forged_dispatch');
}

/**
 * Verify incoming LiveKit job metadata and strip account claim fields fail-closed
 * when SIGNED_DISPATCH_IDENTITY=on and the dispatch signature is missing or forged.
 */
export function enforceSignedDispatchMetadata(
  rawJobMetadata: string | undefined,
  parsedMetadata: Record<string, unknown>,
  opts: { secrets?: DispatchSecrets; env?: Env; nowMs?: number } = {}
): DispatchVerifyResult {
  const result = verifyDispatchMetadataIdentity(rawJobMetadata, parsedMetadata, opts);
  if (!result.ok) {
    for (const field of DISPATCH_ACCOUNT_CLAIM_FIELDS) delete parsedMetadata[field];
  }
  return result;
}

/**
 * HTTP dispatch auth middleware gate: when SIGNED_DISPATCH_IDENTITY=on,
 * verifies `x-dispatch-session-token` against claimed account identity and
 * rejects forged/unsigned claims fail-closed with HTTP 401.
 */
export function requireSignedDispatchIdentity(
  req: IncomingMessage,
  res: ServerResponse,
  opts: { expectedSub?: string; secrets?: DispatchSecrets; env?: Env; nowMs?: number } = {}
): DispatchVerifyResult {
  if (!flagOn('SIGNED_DISPATCH_IDENTITY', opts.env ?? process.env)) {
    return { ok: true, bypassed: true };
  }
  const rawHeader = req.headers['x-dispatch-session-token'];
  const token = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  const result = verifyDispatchSessionToken(token, opts);
  if (!result.ok) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        error: 'Invalid or missing signed dispatch identity',
        reason: result.reason,
      })
    );
  }
  return result;
}
