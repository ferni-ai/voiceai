/**
 * Canonical action hashing and cryptographic confirmation tokens for UnifiedActionGate.
 *
 * Binds every confirmation token to the exact SHA-256 digest of
 * (userId, kind, tier, channel, canonicalPayload). Mutating any target,
 * recipient, amount, or body after approval invalidates the token (anti-TOCTOU).
 *
 * @module services/actions/action-hash
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ActionChannel, ActionTier } from './action-tiers.js';

export type ConfirmationMethod = 'spoken_yes' | 'app_tap' | 'passkey';

interface ActionHashInput {
  readonly userId: string;
  readonly kind: string;
  readonly tier: ActionTier;
  readonly channel: ActionChannel;
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface ConfirmationToken {
  readonly tokenId: string;
  readonly actionId: string;
  readonly userId: string;
  readonly actionHash: string;
  readonly method: ConfirmationMethod;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly signature: string;
}

interface TokenVerifyResult {
  readonly valid: boolean;
  readonly reason?: 'HASH_MISMATCH' | 'USER_MISMATCH' | 'TOKEN_EXPIRED' | 'TOKEN_INVALID';
}

const HASH_DOMAIN_TAG = 'ferni-action-gate-v1';
const HASH_PREFIX_LEN = 12;

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value);
    return Object.is(value, -0) ? 0 : value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : canonicalizeValue(item)));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value).sort();
    for (const key of keys) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry !== undefined) {
        out[key] = canonicalizeValue(entry);
      }
    }
    return out;
  }
  return String(value);
}

export function computeActionHash(input: ActionHashInput): string {
  const canonical = JSON.stringify({
    domain: HASH_DOMAIN_TAG,
    userId: input.userId,
    kind: input.kind.trim().toLowerCase(),
    tier: input.tier,
    channel: input.channel,
    payload: canonicalizeValue(input.payload),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export function hashPrefix(actionHash: string): string {
  return actionHash.slice(0, HASH_PREFIX_LEN);
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length === 0 || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function tokenSigningPayload(token: Omit<ConfirmationToken, 'signature'>): string {
  return [
    HASH_DOMAIN_TAG,
    token.tokenId,
    token.actionId,
    token.userId,
    token.actionHash,
    token.method,
    String(token.issuedAt),
    String(token.expiresAt),
  ].join('|');
}

export function createEphemeralSigningSecret(): string {
  return randomBytes(32).toString('hex');
}

export function issueConfirmationToken(
  params: Omit<ConfirmationToken, 'tokenId' | 'signature'>,
  secret: string
): ConfirmationToken {
  const unsigned: Omit<ConfirmationToken, 'signature'> = {
    tokenId: `acttok_${randomBytes(12).toString('hex')}`,
    actionId: params.actionId,
    userId: params.userId,
    actionHash: params.actionHash,
    method: params.method,
    issuedAt: params.issuedAt,
    expiresAt: params.expiresAt,
  };
  const signature = createHmac('sha256', secret)
    .update(tokenSigningPayload(unsigned))
    .digest('hex');
  return { ...unsigned, signature };
}

export function verifyConfirmationToken(
  token: ConfirmationToken,
  expectedActionHash: string,
  expectedUserId: string,
  nowMs: number,
  secret: string
): TokenVerifyResult {
  if (!token || typeof token.signature !== 'string' || !token.tokenId || !token.actionHash) {
    return { valid: false, reason: 'TOKEN_INVALID' };
  }
  if (token.userId !== expectedUserId) {
    return { valid: false, reason: 'USER_MISMATCH' };
  }
  const unsigned: Omit<ConfirmationToken, 'signature'> = {
    tokenId: token.tokenId,
    actionId: token.actionId,
    userId: token.userId,
    actionHash: token.actionHash,
    method: token.method,
    issuedAt: token.issuedAt,
    expiresAt: token.expiresAt,
  };
  const expectedSig = createHmac('sha256', secret)
    .update(tokenSigningPayload(unsigned))
    .digest('hex');
  if (!constantTimeEqualHex(token.signature, expectedSig)) {
    return { valid: false, reason: 'TOKEN_INVALID' };
  }
  if (nowMs >= token.expiresAt || token.expiresAt <= token.issuedAt) {
    return { valid: false, reason: 'TOKEN_EXPIRED' };
  }
  if (!constantTimeEqualHex(token.actionHash, expectedActionHash)) {
    return { valid: false, reason: 'HASH_MISMATCH' };
  }
  return { valid: true };
}
