/**
 * Plaid Routes
 *
 * Handles Plaid Link integration for banking.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import * as plaidService from '../services/plaid.js';
import { syncPlaidTransactionsPage, verifyPlaidWebhook } from '../services/plaid-sync.js';
import { rateLimit, requireAuth } from '../../../api/auth-middleware.js';
import { handleHorizon0OptionValueRoutes as handleOptionValue } from './horizon0-option-value.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { onBodyEnd } from '../request-failure.js';

const log = createLogger({ module: 'PlaidRoutes' });

async function handlePlaidSync(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  if (rateLimit(req, res, { maxRequests: 15, windowMs: 60_000, keyPrefix: 'plaid-sync' }))
    return true;
  const auth = await requireAuth(req, res, { strict: true });
  if (!auth) return true;
  if (!plaidService.isConfigured()) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Plaid not configured' }));
    return true;
  }
  const tokenData = await plaidService.getToken(auth.userId);
  if (!tokenData) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ linked: false, error: 'Plaid account not linked' }));
    return true;
  }
  let body = '';
  req.on('data', (chunk: Buffer) => (body += chunk.toString()));
  return new Promise((resolve) => {
    onBodyEnd(req, res, resolve, async () => {
      const parsed = body.trim() ? (JSON.parse(body) as { cursor?: string; count?: number }) : {};
      const cfg = plaidService.getConfig();
      const page = await syncPlaidTransactionsPage({
        baseUrl: cfg.baseUrl,
        clientId: cfg.clientId,
        secret: cfg.secret,
        accessToken: tokenData.access_token,
        cursor: parsed.cursor,
        count: parsed.count,
      });
      res.writeHead(page.ok ? 200 : 502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(page));
      resolve(true);
    });
  });
}

async function handlePlaidWebhook(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  if (rateLimit(req, res, { maxRequests: 60, windowMs: 60_000, keyPrefix: 'plaid-webhook' })) {
    return true;
  }
  let body = '';
  req.on('data', (chunk: Buffer) => (body += chunk.toString()));
  return new Promise((resolve) => {
    onBodyEnd(req, res, resolve, async () => {
      let parsed: Record<string, unknown>;
      try {
        parsed = body.trim() ? (JSON.parse(body) as Record<string, unknown>) : {};
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
        resolve(true);
        return;
      }
      if (!plaidService.isConfigured()) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ accepted: false, reason: 'plaid_not_configured' }));
        resolve(true);
        return;
      }
      const rawHdr = req.headers['plaid-verification'];
      const hdr = Array.isArray(rawHdr) ? rawHdr[0] : rawHdr;
      const verdict = await verifyPlaidWebhook({
        plaidVerificationHeader: hdr,
        rawBody: body,
        body: parsed,
        plaidConfig: plaidService.getConfig(),
      });
      if (!verdict.accepted) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ accepted: false, reason: verdict.reason }));
        resolve(true);
        return;
      }
      log.info(
        { type: verdict.webhookType, code: verdict.webhookCode, action: verdict.action },
        'Accepted Plaid passive sync webhook'
      );
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(verdict));
      resolve(true);
    });
  });
}

/**
 * Handle Plaid routes
 */
export async function handlePlaidRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  _parsedUrl: URL
): Promise<boolean> {
  if (pathname === '/plaid/horizon0/option-value') return handleOptionValue(req, res, pathname);
  if (pathname === '/plaid/sync' && req.method === 'POST') return handlePlaidSync(req, res);
  if (pathname === '/plaid/webhook' && req.method === 'POST') return handlePlaidWebhook(req, res);
  // Exchange Plaid public token for access token
  if (pathname === '/plaid/exchange' && req.method === 'POST') {
    // Rate limit: 5 exchanges per minute per IP (financial operation)
    if (rateLimit(req, res, { maxRequests: 5, windowMs: 60000, keyPrefix: 'plaid-exchange' })) {
      return true; // Rate limited
    }

    // SECURITY: Require auth; user_id in body must match authenticated user
    const auth = await requireAuth(req, res, { strict: true }); // bank linking
    if (!auth) return true;

    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));

    // FIX BUG: The previous implementation never called reject() and didn't handle 'error' events.
    // If the request errored out (client disconnect, etc.), the promise would hang forever.
    return new Promise((resolve) => {
      req.on('error', (err) => {
        log.error({ error: err.message }, 'Request error in Plaid exchange');
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Request error' }));
        }
        resolve(true);
      });

      onBodyEnd(req, res, resolve, async () => {
        try {
          const { public_token, user_id, institution, accounts } = JSON.parse(body) as {
            public_token: string;
            user_id: string;
            institution?: { name?: string; institution_id?: string };
            accounts?: unknown[];
          };

          if (!public_token || !user_id) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Missing public_token or user_id' }));
            resolve(true);
            return;
          }

          if (user_id !== auth.userId && !auth.isAdmin) {
            log.warn(
              { authUserId: auth.userId, requestedUserId: user_id },
              'SECURITY: Blocked Plaid exchange for mismatched user_id'
            );
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'user_id does not match authenticated user' }));
            resolve(true);
            return;
          }

          if (!plaidService.isConfigured()) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Plaid not configured' }));
            resolve(true);
            return;
          }

          // Exchange public token for access token
          const result = await plaidService.exchangePublicToken(public_token);

          if (!result) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Token exchange failed' }));
            resolve(true);
            return;
          }

          // Store under authenticated user (never trust body user_id alone)
          const boundUserId = auth.userId;
          const saved = await plaidService.storeToken(
            boundUserId,
            result.accessToken,
            result.itemId,
            institution
          );
          if (!saved.ok) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Bank account could not be saved', code: saved.code }));
            resolve(true);
            return;
          }

          log.info(
            {
              userId: boundUserId,
              institution: institution?.name || 'Unknown',
              accounts: accounts?.length || 0,
            },
            'Plaid account linked'
          );

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              success: true,
              institution: institution?.name,
              accounts_linked: accounts?.length || 0,
            })
          );
        } catch (err) {
          log.error({ error: (err as Error).message }, 'Plaid exchange error');
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Internal server error' }));
          }
        }
        resolve(true);
      });
    });
  }

  // Check if user has Plaid linked
  if (pathname === '/plaid/status') {
    if (rateLimit(req, res, { maxRequests: 30, windowMs: 60_000, keyPrefix: 'plaid-status' }))
      return true;
    const auth = await requireAuth(req, res, { strict: true });
    if (!auth) return true;
    const user_id =
      new URL(req.url || '', 'http://localhost').searchParams.get('user_id') || auth.userId;
    if (user_id !== auth.userId && !auth.isAdmin) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Forbidden' }));
      return true;
    }
    const tokenData = await plaidService.getToken(auth.userId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        linked: !!tokenData,
        institution: tokenData?.institution?.name,
        linked_at: tokenData?.linked_at,
      })
    );
    return true;
  }

  return false;
}
