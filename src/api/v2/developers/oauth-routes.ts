/**
 * Developer Platform API v2 - OAuth Routes
 *
 * Route dispatcher for /api/v2/developers/oauth/*. Provider CRUD, authorize/
 * callback flows, token lifecycle handlers, and shared encryption helpers live
 * in sibling modules under ./oauth/.
 *
 * @module api/v2/developers/oauth-routes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { handleAuthorize, handleCallback } from './oauth/authorize-and-callback-handlers.js';
import {
  handleCreateProvider,
  handleDeleteProvider,
  handleGetProvider,
  handleListProviders,
  handleUpdateProvider,
} from './oauth/provider-handlers.js';
import {
  handleGetAccessToken,
  handleListTokens,
  handleRefreshToken,
  handleRevokeToken,
} from './oauth/token-handlers.js';
import { extractIdFromPath } from './shared/middleware.js';

const BASE_PATH = '/api/v2/developers/oauth';

export async function handleOAuthRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith(BASE_PATH)) {
    return false;
  }

  const method = req.method || 'GET';
  const subPath = pathname.slice(BASE_PATH.length);

  if (subPath.startsWith('/providers')) {
    const providerSubPath = subPath.slice('/providers'.length);

    if (method === 'POST' && (providerSubPath === '' || providerSubPath === '/')) {
      return handleCreateProvider(req, res);
    }
    if (method === 'GET' && (providerSubPath === '' || providerSubPath === '/')) {
      return handleListProviders(req, res);
    }

    const providerId = extractIdFromPath(providerSubPath, '/');
    if (providerId) {
      if (method === 'GET') return handleGetProvider(req, res, providerId);
      if (method === 'PUT') return handleUpdateProvider(req, res, providerId);
      if (method === 'DELETE') return handleDeleteProvider(req, res, providerId);
    }
  }

  if (subPath.startsWith('/tokens')) {
    const tokenSubPath = subPath.slice('/tokens'.length);

    if (method === 'GET' && (tokenSubPath === '' || tokenSubPath === '/')) {
      return handleListTokens(req, res);
    }

    const tokenPathParts = tokenSubPath.slice(1).split('/');
    const tokenId = tokenPathParts[0];
    const action = tokenPathParts[1];

    if (tokenId) {
      if (method === 'POST' && action === 'refresh') {
        return handleRefreshToken(req, res, tokenId);
      }
      if (method === 'GET' && action === 'access') {
        return handleGetAccessToken(req, res, tokenId);
      }
      if (method === 'DELETE' && !action) {
        return handleRevokeToken(req, res, tokenId);
      }
    }
  }

  if (method === 'POST' && subPath === '/authorize') {
    return handleAuthorize(req, res);
  }
  if (method === 'POST' && subPath === '/callback') {
    return handleCallback(req, res);
  }

  return false;
}

export default { handleOAuthRoutes };
