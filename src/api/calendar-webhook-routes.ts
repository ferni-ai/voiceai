/**
 * Calendar Webhook Routes
 *
 * Handles incoming webhook notifications from calendar providers.
 * These endpoints receive push notifications when calendar events change.
 *
 * Endpoints:
 * - POST /webhooks/calendar/google - Google Calendar push notifications
 * - POST /webhooks/calendar/outlook - Microsoft Outlook push notifications
 *
 * @module api/calendar-webhook-routes
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { getLogger } from '../utils/safe-logger.js';
import { BodyTooLargeError } from './bounded-body.js';
import {
  handleWebhookNotification as handleGoogleNotification,
  type WebhookNotification,
} from '../services/calendar/webhooks/google-webhook.js';
import {
  handleWebhookNotification as handleOutlookNotification,
  getValidationResponse,
  type WebhookPayload,
} from '../services/calendar/webhooks/outlook-webhook.js';

const log = getLogger();

export const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024; // 1 MiB
const MAX_VALIDATION_TOKEN_LENGTH = 1024;
// Reject ASCII control chars and angle brackets to prevent reflection/header abuse
// while preserving valid Microsoft Graph tokens (spaces, colons, base64, UUIDs).
// eslint-disable-next-line no-control-regex
const UNSAFE_VALIDATION_TOKEN_RE = /[\x00-\x1f\x7f<>]/;

// ============================================================================
// HELPERS
// ============================================================================

function sendOk(res: ServerResponse): void {
  res.writeHead(200);
  res.end();
}

function sendError(res: ServerResponse, status = 400): void {
  res.writeHead(status);
  res.end();
}

function sendPayloadTooLarge(res: ServerResponse): void {
  res.writeHead(413, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Payload Too Large', maxBytes: MAX_WEBHOOK_BODY_BYTES }));
}

function hasOversizedContentLength(req: IncomingMessage, maxBytes: number): boolean {
  const declared = Number(req.headers?.['content-length']);
  return Number.isFinite(declared) && declared > maxBytes;
}

async function readBoundedBody(req: IncomingMessage, maxBytes: number): Promise<string> {
  if (hasOversizedContentLength(req, maxBytes)) {
    throw new BodyTooLargeError(maxBytes);
  }

  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const cleanup = (): void => {
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('close', onClose);
    };

    const onData = (chunk: Buffer | string): void => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > maxBytes) {
        cleanup();
        req.pause();
        chunks.length = 0;
        reject(new BodyTooLargeError(maxBytes));
        return;
      }
      chunks.push(buf);
    };

    const onEnd = (): void => {
      cleanup();
      resolve(Buffer.concat(chunks).toString('utf8'));
    };

    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };

    const onClose = (): void => {
      cleanup();
      reject(new Error('Request closed before body ended'));
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
  });
}

// ============================================================================
// GOOGLE WEBHOOK HANDLER
// ============================================================================

/**
 * Handle Google Calendar webhook
 * Google sends specific headers with notification info
 */
async function handleGoogleWebhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (hasOversizedContentLength(req, MAX_WEBHOOK_BODY_BYTES)) {
    log.warn('Google webhook rejected: Content-Length exceeds 1 MiB cap');
    sendPayloadTooLarge(res);
    return;
  }

  // Extract Google notification headers
  const channelId = req.headers['x-goog-channel-id'] as string;
  const resourceId = req.headers['x-goog-resource-id'] as string;
  const resourceState = req.headers['x-goog-resource-state'] as string;
  const channelToken = req.headers['x-goog-channel-token'] as string;
  const channelExpiration = req.headers['x-goog-channel-expiration'] as string;
  const messageNumber = req.headers['x-goog-message-number'] as string;

  // Validate required headers
  if (!channelId || !resourceId || !resourceState) {
    log.warn('Google webhook missing required headers');
    sendError(res, 400);
    return;
  }

  if (!channelToken) {
    log.warn({ channelId }, 'Google webhook missing channel token');
    sendError(res, 401);
    return;
  }

  // Build notification object
  const notification: WebhookNotification = {
    channelId,
    resourceId,
    resourceState: resourceState as 'sync' | 'exists' | 'not_exists',
    channelToken,
    channelExpiration,
    messageNumber,
  };

  // Process the notification
  try {
    const result = await handleGoogleNotification(notification);

    if (result.success) {
      log.debug({ channelId, resourceState }, 'Google webhook processed');
      sendOk(res);
      return;
    }

    if (result.reason === 'unauthorized') {
      log.warn({ channelId, resourceState }, 'Google webhook rejected: invalid credentials');
      sendError(res, 401);
      return;
    }

    log.warn({ channelId, resourceState }, 'Google webhook processing failed');
    // Acknowledge unknown channels / transient errors to avoid retry storms
    sendOk(res);
  } catch (error) {
    log.error({ error: String(error), channelId }, 'Error processing Google webhook');
    sendOk(res); // Still acknowledge to prevent retries
  }
}

// ============================================================================
// OUTLOOK WEBHOOK HANDLER
// ============================================================================

/**
 * Handle Microsoft Outlook webhook
 * Microsoft uses JSON body with validation token for subscription verification
 */
async function handleOutlookWebhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Check for validation token in query string (subscription verification) before buffering body
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const validationToken = url.searchParams.get('validationToken');

  if (validationToken !== null) {
    if (
      validationToken.length === 0 ||
      validationToken.length > MAX_VALIDATION_TOKEN_LENGTH ||
      UNSAFE_VALIDATION_TOKEN_RE.test(validationToken)
    ) {
      log.warn('Outlook webhook validation request rejected: invalid validationToken');
      sendError(res, 400);
      return;
    }

    // Microsoft subscription validation - echo back the token safely as plain text
    log.debug('Outlook webhook validation request');
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    res.end(getValidationResponse(validationToken));
    return;
  }

  let body: string;
  try {
    body = await readBoundedBody(req, MAX_WEBHOOK_BODY_BYTES);
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      log.warn({ maxBytes: MAX_WEBHOOK_BODY_BYTES }, 'Outlook webhook payload exceeded 1 MiB cap');
      sendPayloadTooLarge(res);
      return;
    }
    log.warn({ error: String(error) }, 'Failed to read Outlook webhook body');
    sendError(res, 400);
    return;
  }

  // Parse notification payload
  let payload: WebhookPayload;
  try {
    payload = JSON.parse(body) as WebhookPayload;
  } catch (error) {
    log.warn({ error: String(error) }, 'Invalid Outlook webhook payload');
    sendError(res, 400);
    return;
  }

  // Process the notification
  try {
    const result = await handleOutlookNotification(payload);

    if (!result.success && result.unauthorized && (result.synced ?? 0) === 0) {
      log.warn('Outlook webhook rejected: missing or invalid clientState');
      sendError(res, 401);
      return;
    }

    if (result.success) {
      log.debug({ synced: result.synced }, 'Outlook webhook processed');
    } else {
      log.warn('Outlook webhook processing failed');
    }

    // Return 202 Accepted for accepted notifications
    res.writeHead(202);
    res.end();
  } catch (error) {
    log.error({ error: String(error) }, 'Error processing Outlook webhook');
    res.writeHead(202); // Still acknowledge to prevent retries
    res.end();
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

export async function handleCalendarWebhookRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith('/webhooks/calendar')) {
    return false;
  }

  // Google Calendar webhook
  if (pathname === '/webhooks/calendar/google' && req.method === 'POST') {
    await handleGoogleWebhook(req, res);
    return true;
  }

  // Microsoft Outlook webhook
  if (pathname === '/webhooks/calendar/outlook' && req.method === 'POST') {
    await handleOutlookWebhook(req, res);
    return true;
  }

  // Apple Calendar uses polling (CalDAV doesn't have native push)
  // See: src/services/calendar/polling/apple-polling.ts

  return false;
}

export default handleCalendarWebhookRoutes;
