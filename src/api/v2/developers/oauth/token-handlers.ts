/**
 * Developer OAuth Token Handlers
 *
 * Handles GET /tokens, POST /tokens/:id/refresh, GET /tokens/:id/access,
 * and DELETE /tokens/:id under /api/v2/developers/oauth.
 *
 * @module api/v2/developers/oauth/token-handlers
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { getLogger } from '../../../../utils/safe-logger.js';
import { sendError } from '../../../helpers.js';
import {
  requireApiKeyAuth,
  sendItemResponse,
  sendPaginatedResponse,
} from '../shared/middleware.js';
import { COLLECTIONS, type DeveloperOAuthToken } from '../shared/types.js';
import { PaginationSchema } from '../shared/validation.js';
import {
  convertTimestamp,
  decryptSecret,
  executeTokenRefresh,
  parseQueryParams,
} from './oauth-helpers.js';

const log = getLogger().child({ module: 'oauth-routes' });

export async function handleListTokens(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  const queryParams = parseQueryParams(req.url || '');
  const parseResult = PaginationSchema.safeParse(queryParams);
  if (!parseResult.success) {
    sendError(res, `Invalid query parameters: ${parseResult.error.message}`, 400);
    return true;
  }

  const { limit = 50, cursor } = parseResult.data;
  const { providerId, userId } = queryParams;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    let query = db
      .collection(COLLECTIONS.OAUTH_TOKENS)
      .where('publisherId', '==', auth.publisherId)
      .orderBy('createdAt', 'desc');

    if (providerId) {
      query = query.where('providerId', '==', providerId);
    }
    if (userId) {
      query = query.where('userId', '==', userId);
    }

    if (cursor) {
      const cursorDoc = await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(cursor).get();
      if (cursorDoc.exists) {
        query = query.startAfter(cursorDoc);
      }
    }

    const snapshot = await query.limit(limit + 1).get();
    const tokens: Array<
      Omit<DeveloperOAuthToken, 'accessToken' | 'refreshToken'> & { hasRefreshToken: boolean }
    > = [];
    let hasMore = false;

    for (let i = 0; i < snapshot.docs.length; i++) {
      if (i === limit) {
        hasMore = true;
        break;
      }

      const doc = snapshot.docs[i];
      const data = doc.data() as Record<string, unknown>;
      tokens.push({
        id: doc.id,
        publisherId: data.publisherId as string,
        providerId: data.providerId as string,
        userId: data.userId as string | undefined,
        scopes: data.scopes as string[],
        expiresAt: convertTimestamp(data.expiresAt),
        hasRefreshToken: !!data.refreshToken,
        createdAt: convertTimestamp(data.createdAt) || new Date(),
        updatedAt: convertTimestamp(data.updatedAt) || new Date(),
      });
    }

    sendPaginatedResponse(res, tokens, {
      limit,
      cursor: hasMore ? tokens[tokens.length - 1]?.id : undefined,
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message }, 'Failed to list OAuth tokens');
    sendError(res, 'Failed to list OAuth tokens', 500);
    return true;
  }
}

export async function handleRefreshToken(
  req: IncomingMessage,
  res: ServerResponse,
  tokenId: string
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const tokenDoc = await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).get();
    const tokenData = tokenDoc.exists ? (tokenDoc.data() as Record<string, unknown>) : undefined;
    if (!tokenData || tokenData.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth token not found', 404);
      return true;
    }

    if (!tokenData.refreshToken) {
      sendError(res, 'Token does not have a refresh token', 400);
      return true;
    }

    const result = await executeTokenRefresh(db, tokenId, tokenData, new Date());
    if (!result.ok) {
      sendError(res, result.message, result.status);
      return true;
    }

    log.info(
      { tokenId, providerId: tokenData.providerId, publisherId: auth.publisherId },
      'OAuth token refreshed'
    );

    sendItemResponse(res, {
      tokenId,
      refreshed: true,
      expiresAt: result.expiresAt?.toISOString(),
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, tokenId }, 'Failed to refresh OAuth token');
    sendError(res, 'Failed to refresh OAuth token', 500);
    return true;
  }
}

export async function handleGetAccessToken(
  req: IncomingMessage,
  res: ServerResponse,
  tokenId: string
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const tokenDoc = await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).get();
    const tokenData = tokenDoc.exists ? (tokenDoc.data() as Record<string, unknown>) : undefined;
    if (!tokenData || tokenData.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth token not found', 404);
      return true;
    }

    const expiresAt = convertTimestamp(tokenData.expiresAt);
    const bufferMs = 5 * 60 * 1000;
    const needsRefresh = expiresAt && expiresAt.getTime() - bufferMs < Date.now();

    if (needsRefresh && tokenData.refreshToken) {
      log.info({ tokenId }, 'Auto-refreshing expired token');
      const result = await executeTokenRefresh(db, tokenId, tokenData, new Date());

      if (!result.ok && result.status === 404) {
        sendError(res, result.message, 404);
        return true;
      }

      if (result.ok) {
        const updatedDoc = await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).get();
        const updatedTokenData = updatedDoc.data() as Record<string, unknown>;
        const accessToken = await decryptSecret(updatedTokenData.accessToken as string);

        sendItemResponse(res, {
          tokenId,
          accessToken,
          expiresAt: result.expiresAt?.toISOString(),
          refreshed: true,
        });
        return true;
      }
    }

    const accessToken = await decryptSecret(tokenData.accessToken as string);
    sendItemResponse(res, {
      tokenId,
      accessToken,
      expiresAt: expiresAt?.toISOString(),
      refreshed: false,
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, tokenId }, 'Failed to get access token');
    sendError(res, 'Failed to get access token', 500);
    return true;
  }
}

export async function handleRevokeToken(
  req: IncomingMessage,
  res: ServerResponse,
  tokenId: string
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const doc = await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).get();
    const data = doc.exists ? doc.data() : undefined;
    if (!data || data.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth token not found', 404);
      return true;
    }

    await db.collection(COLLECTIONS.OAUTH_TOKENS).doc(tokenId).delete();
    log.info({ tokenId, publisherId: auth.publisherId }, 'OAuth token revoked');
    sendItemResponse(res, { revoked: true });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, tokenId }, 'Failed to revoke OAuth token');
    sendError(res, 'Failed to revoke OAuth token', 500);
    return true;
  }
}
