/**
 * Developer OAuth Authorize & Callback Handlers
 *
 * Handles POST /api/v2/developers/oauth/authorize and POST /oauth/callback.
 *
 * @module api/v2/developers/oauth/authorize-and-callback-handlers
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import * as outbound from '../../../../utils/outbound-url-guard.js';
import { getLogger } from '../../../../utils/safe-logger.js';
import { sendError } from '../../../helpers.js';
import {
  generateId,
  parseJsonBody,
  requireApiKeyAuth,
  sendItemResponse,
} from '../shared/middleware.js';
import { COLLECTIONS, ID_PREFIXES, type DeveloperOAuthToken } from '../shared/types.js';
import {
  convertTimestamp,
  decryptSecret,
  encryptSecret,
  generateStateToken,
} from './oauth-helpers.js';

const log = getLogger().child({ module: 'oauth-routes' });

export async function handleAuthorize(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  const body = await parseJsonBody(req);
  if (!body) {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  const providerId = body.providerId as string;
  const redirectUri = body.redirectUri as string;
  const userId = body.userId as string | undefined;
  const customState = body.state as string | undefined;

  if (!providerId || !redirectUri) {
    sendError(res, 'Missing required fields: providerId, redirectUri', 400);
    return true;
  }

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const doc = await db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(providerId).get();
    const data = doc.exists ? (doc.data() as Record<string, unknown> | undefined) : undefined;
    if (!data || data.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth provider not found', 404);
      return true;
    }

    if (!data.enabled) {
      sendError(res, 'OAuth provider is disabled', 400);
      return true;
    }

    const stateToken = generateStateToken();
    const stateData = {
      providerId,
      publisherId: auth.publisherId,
      redirectUri,
      userId,
      customState,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    };

    await db.collection('oauth_states').doc(stateToken).set(cleanForFirestore(stateData));

    const authUrl = new URL(data.authorizationUrl as string);
    authUrl.searchParams.set('client_id', data.clientId as string);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', (data.scopes as string[]).join(' '));
    authUrl.searchParams.set('state', stateToken);

    log.info({ providerId, publisherId: auth.publisherId }, 'OAuth authorization URL generated');

    sendItemResponse(res, {
      authorizationUrl: authUrl.toString(),
      state: stateToken,
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, providerId }, 'Failed to generate authorization URL');
    sendError(res, 'Failed to generate authorization URL', 500);
    return true;
  }
}

export async function handleCallback(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const body = await parseJsonBody(req);
  if (!body) {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  const code = body.code as string;
  const state = body.state as string;

  if (!code || !state) {
    sendError(res, 'Missing required fields: code, state', 400);
    return true;
  }

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const stateDoc = await db.collection('oauth_states').doc(state).get();
    if (!stateDoc.exists) {
      sendError(res, 'Invalid or expired state token', 400);
      return true;
    }

    const stateData = stateDoc.data();
    if (!stateData) {
      sendError(res, 'Invalid state data', 400);
      return true;
    }

    const expiresAt = convertTimestamp(stateData.expiresAt);
    if (expiresAt && expiresAt < new Date()) {
      await stateDoc.ref.delete();
      sendError(res, 'State token has expired', 400);
      return true;
    }

    const providerId = stateData.providerId as string;
    const providerDoc = await db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(providerId).get();
    if (!providerDoc.exists) {
      sendError(res, 'OAuth provider not found', 404);
      return true;
    }

    const providerData = providerDoc.data() as Record<string, unknown>;
    const tokenResponse = await outbound.safeOutboundFetch(providerData.tokenUrl as string, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: stateData.redirectUri as string,
        client_id: providerData.clientId as string,
        client_secret: await decryptSecret(providerData.clientSecret as string),
      }).toString(),
    });

    if (!tokenResponse.ok) {
      const errorText = await outbound.readCappedText(tokenResponse, 500);
      log.error({ status: tokenResponse.status, error: errorText }, 'Token exchange failed');
      sendError(res, 'Failed to exchange authorization code', 400);
      return true;
    }

    const tokenData = await outbound.readCappedJson<Record<string, unknown>>(tokenResponse);
    const tokenId = generateId(ID_PREFIXES.OAUTH_TOKEN);
    const now = new Date();

    const token: Omit<DeveloperOAuthToken, 'id'> = {
      publisherId: stateData.publisherId as string,
      providerId,
      userId: stateData.userId as string | undefined,
      accessToken: await encryptSecret(tokenData.access_token as string),
      refreshToken: tokenData.refresh_token
        ? await encryptSecret(tokenData.refresh_token as string)
        : undefined,
      expiresAt: tokenData.expires_in
        ? new Date(now.getTime() + (tokenData.expires_in as number) * 1000)
        : undefined,
      scopes: providerData.scopes as string[],
      createdAt: now,
      updatedAt: now,
    };

    await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).set(cleanForFirestore(token));
    await stateDoc.ref.delete();

    log.info({ tokenId, providerId, publisherId: stateData.publisherId }, 'OAuth token stored');

    sendItemResponse(res, {
      tokenId,
      providerId,
      userId: stateData.userId,
      scopes: token.scopes,
      expiresAt: token.expiresAt?.toISOString(),
      customState: stateData.customState,
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, state }, 'Failed to handle OAuth callback');
    sendError(res, 'Failed to handle OAuth callback', 500);
    return true;
  }
}
