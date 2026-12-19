/**
 * Developer OAuth Shared Helpers
 *
 * Timestamp conversion, query parsing, AES-256-GCM secret encryption/decryption,
 * provider response serialization, and refresh-token exchange helpers shared
 * across the developer OAuth route handlers.
 *
 * @module api/v2/developers/oauth/oauth-helpers
 */

import crypto from 'crypto';
import { decryptSensitive, encryptSensitive } from '../../../../services/privacy-crypto.js';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import * as outbound from '../../../../utils/outbound-url-guard.js';
import { getLogger } from '../../../../utils/safe-logger.js';
import type { Firestore } from '../../../v1/developers/shared/developer-auth.js';
import { COLLECTIONS, type DeveloperOAuthProvider } from '../shared/types.js';

const log = getLogger().child({ module: 'oauth-routes' });

export function convertTimestamp(value: unknown): Date | undefined {
  if (!value) return undefined;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate();
  }
  if (value instanceof Date) return value;
  if (typeof value === 'string') return new Date(value);
  return undefined;
}

export function parseQueryParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  const queryStart = url.indexOf('?');
  if (queryStart === -1) return params;

  const queryString = url.slice(queryStart + 1);
  for (const pair of queryString.split('&')) {
    const [key, value] = pair.split('=');
    if (key && value) {
      params[decodeURIComponent(key)] = decodeURIComponent(value);
    }
  }
  return params;
}

export async function encryptSecret(plaintext: string): Promise<string> {
  return encryptSensitive(plaintext);
}

export async function decryptSecret(ciphertext: string): Promise<string> {
  if (!ciphertext.startsWith('enc_')) {
    log.warn('Decrypting legacy base64 secret - consider migrating');
    return Buffer.from(ciphertext, 'base64').toString('utf8');
  }
  return decryptSensitive<string>(ciphertext);
}

export function generateStateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function mapProviderDocument(
  id: string,
  data: Record<string, unknown>,
  now: Date
): DeveloperOAuthProvider {
  return {
    id,
    publisherId: data.publisherId as string,
    name: data.name as string,
    authorizationUrl: data.authorizationUrl as string,
    tokenUrl: data.tokenUrl as string,
    clientId: data.clientId as string,
    clientSecret: '***REDACTED***',
    scopes: data.scopes as string[],
    enabled: data.enabled as boolean,
    createdAt: convertTimestamp(data.createdAt) || now,
    updatedAt: convertTimestamp(data.updatedAt) || now,
  };
}

export type RefreshTokenOutcome =
  { ok: true; expiresAt?: Date } | { ok: false; status: number; message: string };

export async function executeTokenRefresh(
  db: Firestore,
  tokenId: string,
  tokenData: Record<string, unknown>,
  now: Date
): Promise<RefreshTokenOutcome> {
  const providerDoc = await db
    .collection(COLLECTIONS.OAUTH_PROVIDERS)
    .doc(tokenData.providerId as string)
    .get();

  if (!providerDoc.exists) {
    return { ok: false, status: 404, message: 'OAuth provider not found' };
  }

  const providerData = providerDoc.data() as Record<string, unknown>;
  const clientSecret = await decryptSecret(providerData.clientSecret as string);
  const refreshToken = await decryptSecret(tokenData.refreshToken as string);

  const tokenResponse = await outbound.safeOutboundFetch(providerData.tokenUrl as string, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: providerData.clientId as string,
      client_secret: clientSecret,
    }).toString(),
  });

  if (!tokenResponse.ok) {
    const errorText = await outbound.readCappedText(tokenResponse, 500);
    log.error({ status: tokenResponse.status, error: errorText }, 'Token refresh failed');
    return { ok: false, status: 400, message: 'Failed to refresh token' };
  }

  const newTokenData = await outbound.readCappedJson<Record<string, unknown>>(tokenResponse);
  const expiresAt = newTokenData.expires_in
    ? new Date(now.getTime() + (newTokenData.expires_in as number) * 1000)
    : undefined;

  const updates: Record<string, unknown> = {
    accessToken: await encryptSecret(newTokenData.access_token as string),
    updatedAt: now,
  };
  if (newTokenData.refresh_token) {
    updates.refreshToken = await encryptSecret(newTokenData.refresh_token as string);
  }
  if (expiresAt) {
    updates.expiresAt = expiresAt;
  }

  await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).update(cleanForFirestore(updates));
  return { ok: true, expiresAt };
}
