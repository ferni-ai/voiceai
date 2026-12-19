/**
 * Developer OAuth Provider CRUD Handlers
 *
 * Handles POST/GET/PUT/DELETE on /api/v2/developers/oauth/providers*.
 *
 * @module api/v2/developers/oauth/provider-handlers
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { cleanForFirestore } from '../../../../utils/firestore-utils.js';
import { getLogger } from '../../../../utils/safe-logger.js';
import { sendError } from '../../../helpers.js';
import {
  generateId,
  parseJsonBody,
  requireApiKeyAuth,
  sendItemResponse,
  sendPaginatedResponse,
} from '../shared/middleware.js';
import { COLLECTIONS, ID_PREFIXES, type DeveloperOAuthProvider } from '../shared/types.js';
import {
  CreateOAuthProviderSchema,
  PaginationSchema,
  UpdateOAuthProviderSchema,
} from '../shared/validation.js';
import { encryptSecret, mapProviderDocument, parseQueryParams } from './oauth-helpers.js';

const log = getLogger().child({ module: 'oauth-routes' });
const MAX_BATCH_OPS = 450;

export async function handleCreateProvider(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  const body = await parseJsonBody(req);
  if (!body) {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  const parseResult = CreateOAuthProviderSchema.safeParse(body);
  if (!parseResult.success) {
    sendError(res, `Validation error: ${parseResult.error.message}`, 400);
    return true;
  }

  const input = parseResult.data;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const providerId = generateId(ID_PREFIXES.OAUTH_PROVIDER);
    const now = new Date();
    const provider: Omit<DeveloperOAuthProvider, 'id'> = {
      publisherId: auth.publisherId,
      name: input.name,
      authorizationUrl: input.authorizationUrl,
      tokenUrl: input.tokenUrl,
      clientId: input.clientId,
      clientSecret: await encryptSecret(input.clientSecret),
      scopes: input.scopes,
      enabled: input.enabled ?? true,
      createdAt: now,
      updatedAt: now,
    };

    await db
      .collection(COLLECTIONS.OAUTH_PROVIDERS)
      .doc(providerId)
      .set(cleanForFirestore(provider));

    log.info(
      { providerId, publisherId: auth.publisherId, name: input.name },
      'OAuth provider created'
    );

    sendItemResponse(res, {
      ...provider,
      id: providerId,
      clientSecret: '***REDACTED***',
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message }, 'Failed to create OAuth provider');
    sendError(res, 'Failed to create OAuth provider', 500);
    return true;
  }
}

export async function handleListProviders(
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

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    let query = db
      .collection(COLLECTIONS.OAUTH_PROVIDERS)
      .where('publisherId', '==', auth.publisherId)
      .orderBy('createdAt', 'desc');

    if (cursor) {
      const cursorDoc = await db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(cursor).get();
      if (cursorDoc.exists) {
        query = query.startAfter(cursorDoc);
      }
    }

    const snapshot = await query.limit(limit + 1).get();
    const providers: DeveloperOAuthProvider[] = [];
    const now = new Date();
    let hasMore = false;

    for (let i = 0; i < snapshot.docs.length; i++) {
      if (i === limit) {
        hasMore = true;
        break;
      }
      const doc = snapshot.docs[i];
      providers.push(mapProviderDocument(doc.id, doc.data() as Record<string, unknown>, now));
    }

    sendPaginatedResponse(res, providers, {
      limit,
      cursor: hasMore ? providers[providers.length - 1]?.id : undefined,
    });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message }, 'Failed to list OAuth providers');
    sendError(res, 'Failed to list OAuth providers', 500);
    return true;
  }
}

export async function handleGetProvider(
  req: IncomingMessage,
  res: ServerResponse,
  providerId: string
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const doc = await db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(providerId).get();
    const data = doc.exists ? (doc.data() as Record<string, unknown> | undefined) : undefined;
    if (!data || data.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth provider not found', 404);
      return true;
    }

    sendItemResponse(res, mapProviderDocument(doc.id, data, new Date()));
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, providerId }, 'Failed to get OAuth provider');
    sendError(res, 'Failed to get OAuth provider', 500);
    return true;
  }
}

export async function handleUpdateProvider(
  req: IncomingMessage,
  res: ServerResponse,
  providerId: string
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  const body = await parseJsonBody(req);
  if (!body) {
    sendError(res, 'Invalid JSON body', 400);
    return true;
  }

  const parseResult = UpdateOAuthProviderSchema.safeParse(body);
  if (!parseResult.success) {
    sendError(res, `Validation error: ${parseResult.error.message}`, 400);
    return true;
  }

  const input = parseResult.data;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const doc = await db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(providerId).get();
    const data = doc.exists ? (doc.data() as Record<string, unknown> | undefined) : undefined;
    if (!data || data.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth provider not found', 404);
      return true;
    }

    const updates: Record<string, unknown> = { ...input, updatedAt: new Date() };
    if (input.clientSecret) {
      updates.clientSecret = await encryptSecret(input.clientSecret);
    }

    await db
      .collection(COLLECTIONS.OAUTH_PROVIDERS)
      .doc(providerId)
      .update(cleanForFirestore(updates));
    log.info({ providerId, publisherId: auth.publisherId }, 'OAuth provider updated');

    const updatedDoc = await db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(providerId).get();
    const updatedData = updatedDoc.data() as Record<string, unknown>;
    sendItemResponse(res, mapProviderDocument(updatedDoc.id, updatedData, new Date()));
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, providerId }, 'Failed to update OAuth provider');
    sendError(res, 'Failed to update OAuth provider', 500);
    return true;
  }
}

export async function handleDeleteProvider(
  req: IncomingMessage,
  res: ServerResponse,
  providerId: string
): Promise<boolean> {
  const auth = await requireApiKeyAuth(req, res);
  if (!auth) return true;

  try {
    const { getFirestore } = await import('../../../v1/developers/shared/developer-auth.js');
    const db = await getFirestore();

    const providerRef = db.collection(COLLECTIONS.OAUTH_PROVIDERS).doc(providerId);
    const doc = await providerRef.get();
    if (!doc.exists || doc.data()?.publisherId !== auth.publisherId) {
      sendError(res, 'OAuth provider not found', 404);
      return true;
    }

    for (;;) {
      const tokensSnapshot = await db
        .collection(COLLECTIONS.OAUTH_TOKENS)
        .where('providerId', '==', providerId)
        .limit(MAX_BATCH_OPS)
        .get();
      if (tokensSnapshot.docs.length === 0) break;

      for (let i = 0; i < tokensSnapshot.docs.length; i += MAX_BATCH_OPS) {
        const batch = db.batch();
        for (const tokenDoc of tokensSnapshot.docs.slice(i, i + MAX_BATCH_OPS)) {
          batch.delete(tokenDoc.ref);
        }
        await batch.commit();
      }
      if (tokensSnapshot.docs.length < MAX_BATCH_OPS) break;
    }

    await providerRef.delete();
    log.info({ providerId, publisherId: auth.publisherId }, 'OAuth provider deleted');
    sendItemResponse(res, { deleted: true });
    return true;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    log.error({ error: err.message, providerId }, 'Failed to delete OAuth provider');
    sendError(res, 'Failed to delete OAuth provider', 500);
    return true;
  }
}
