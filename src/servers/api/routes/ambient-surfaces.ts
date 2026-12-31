/**
 * Wave 12 PR 12.1 Ambient Surfaces API Routes
 *
 * Routes opt-in iOS Sensor Pack (W7 daily totals, R2 place_arrival, hashed contacts,
 * ephemeral EventKit), Zero-Retention LiveKit Vision Keyframes, and Unified WhatsApp/RCS
 * messaging endpoints behind feature flags (byte-identical off behavior).
 *
 * @module servers/api/routes/ambient-surfaces
 */

import { createHash, createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'http';

import { flagOn } from '../../../config/env-flag.js';
import { constantTimeEqualHex } from '../../../services/actions/index.js';
import { sendWhatsAppCloudMessage } from '../../../services/messaging/whatsapp-cloud-client.js';
import {
  createWorkplaceAction,
  searchWorkplace,
  type WorkplaceProvider,
} from '../../../services/workplace/index.js';
import {
  computeMessagingActionHash,
  dispatchGuardedMessagingAction,
  routeInboundChannelMessage,
  type GuardedActionExecutor,
  type GuardedMessagingActionRequest,
  type MessagingChannel,
} from '../../../services/messaging/unified-bus.js';
import {
  IOS_SENSOR_SYNC_STATE_COLLECTION,
  W7_MAX_WINDOW_DAYS,
  W7_SUMMARY_COLLECTION,
  createFirestoreW7Store,
  disconnectAndPurgeW7Health,
  ingestW7DailyTotals,
  validateEphemeralEvents,
  validateHashedContactLookup,
  validatePlaceArrivalCue,
  validateW7DailyBatch,
  type W7DailyTotal,
  type W7HealthStore,
} from '../../../services/sensors/index.js';
import {
  MAX_KEYFRAMES_PER_TURN,
  ZeroRetentionVisionTrack,
  assertVisionCannotInvokeMutatingTool,
  type TaintedVisionContext,
  type VisionFrameAnalyzer,
  type VisionKeyframeInput,
  type VisionToolCandidate,
} from '../../../speech/multimodal/index.js';
import { getDb } from '../../../utils/safe-firestore.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { handleFrontierProsodyRoutes } from './frontier-prosody.js';
import {
  resolveServerLinkedJiraHost,
  verifyServerMessagingApproval,
  verifyServerWorkplaceApproval,
  type AmbientSurfacesDeps,
} from './ambient-approvals.js';

const log = createLogger({ module: 'ambient-surfaces-routes' });
const META_SIGNATURE_RE = /^sha256=([0-9a-f]{64})$/i;
const WORKPLACE_SEARCH = '/api/ambient-mode/workplace/search';
const WORKPLACE_ACTION = '/api/ambient-mode/workplace/action';

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readRawBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(null));
  });
}

async function parseJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  const raw = await readRawBody(req);
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

async function handleSensorRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string
): Promise<boolean> {
  if (!pathname.startsWith('/api/ambient-mode/sensors/')) return false;
  // Disconnect is served flag or not: days kept while IOS_SENSOR_PACK was on must still go.
  if (pathname === '/api/ambient-mode/sensors/w7-health' && req.method === 'DELETE') {
    const db = getDb();
    if (!db) {
      sendJson(res, 503, { error: 'Storage unavailable' });
      return true;
    }
    const result = await disconnectAndPurgeW7Health(userId, createFirestoreW7Store(db));
    sendJson(res, result.status === 'purged' ? 200 : 500, result);
    return true;
  }
  if (!flagOn('IOS_SENSOR_PACK')) return false;

  if (pathname === '/api/ambient-mode/sensors/w7-health' && req.method === 'POST') {
    const startedIso = new Date().toISOString();
    const body = await parseJsonBody(req);
    const preview = validateW7DailyBatch(body);
    if (!preview.ok) {
      sendJson(res, 400, { status: 'rejected', code: preview.code, reason: preview.reason });
      return true;
    }
    const db = getDb();
    if (!db) {
      sendJson(res, 503, { error: 'Storage unavailable' });
      return true;
    }
    const store: W7HealthStore = createFirestoreW7Store(db);
    const validatedRows: readonly W7DailyTotal[] = preview.summaries;
    const result = await ingestW7DailyTotals(
      userId,
      { dailyTotals: validatedRows },
      store,
      new Date(),
      process.env,
      startedIso
    );
    const code = result.status === 'ingested' ? 200 : result.status === 'disconnected' ? 409 : 400;
    sendJson(res, code, {
      ...result,
      collection: W7_SUMMARY_COLLECTION,
      syncStateCollection: IOS_SENSOR_SYNC_STATE_COLLECTION,
      windowDays: W7_MAX_WINDOW_DAYS,
    });
    return true;
  }

  if (pathname === '/api/ambient-mode/sensors/place-arrival' && req.method === 'POST') {
    const result = validatePlaceArrivalCue(await parseJsonBody(req));
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  if (pathname === '/api/ambient-mode/sensors/contact-hash' && req.method === 'POST') {
    const result = validateHashedContactLookup(await parseJsonBody(req));
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  if (pathname === '/api/ambient-mode/sensors/ephemeral-events' && req.method === 'POST') {
    const result = validateEphemeralEvents(await parseJsonBody(req));
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  return false;
}

async function handleVisionRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/ambient-mode/vision/keyframe' || req.method !== 'POST') return false;
  if (!flagOn('LIVEKIT_VISION_TRACK')) return false;

  const body = await parseJsonBody(req);
  if (!body || !Array.isArray(body.keyframes)) {
    sendJson(res, 400, {
      error: 'Invalid vision keyframe payload',
      maxKeyframes: MAX_KEYFRAMES_PER_TURN,
    });
    return true;
  }

  const keyframes: VisionKeyframeInput[] = body.keyframes
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item, idx) => ({
      frameId: typeof item.frameId === 'string' ? item.frameId : `frame-${idx}`,
      sourceKind:
        item.sourceKind === 'screen_share_push_to_show'
          ? 'screen_share_push_to_show'
          : 'camera_push_to_show',
      mimeType:
        item.mimeType === 'image/png'
          ? 'image/png'
          : item.mimeType === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg',
      capturedAtMs: typeof item.capturedAtMs === 'number' ? item.capturedAtMs : Date.now(),
      bytes:
        typeof item.base64 === 'string'
          ? new Uint8Array(Buffer.from(item.base64, 'base64'))
          : new Uint8Array(0),
    }));

  const analyzer: VisionFrameAnalyzer = {
    async describeKeyframe(frame) {
      return {
        summary: `On-demand ${frame.sourceKind} frame analyzed in memory`,
        detectedLabels: ['ephemeral_turn'],
      };
    },
  };
  const track = new ZeroRetentionVisionTrack();
  const result = await track.processPushToShowTurn(
    {
      turnId: typeof body.turnId === 'string' ? body.turnId : 'turn-unknown',
      pushToShowOptIn: body.pushToShowOptIn === true,
      keyframes,
    },
    analyzer
  );
  const candidate = body.toolCandidate as VisionToolCandidate | undefined;
  const firstTainted: TaintedVisionContext | undefined = result.contextItems[0];
  const toolDecision =
    candidate && firstTainted
      ? assertVisionCannotInvokeMutatingTool(firstTainted, candidate)
      : undefined;
  sendJson(res, result.status === 'processed' ? 200 : 400, {
    ...result,
    activeRetainedBuffers: track.activeRetainedBuffers(),
    ...(toolDecision ? { toolDecision } : {}),
  });
  return true;
}

/**
 * True only when `header` is `sha256=<64 hex>` and equals the HMAC-SHA256 of the raw body.
 * Malformed, non-hex or non-ASCII headers return false; it never throws.
 */
function metaSignatureMatches(
  rawBody: string,
  header: string | undefined,
  appSecret: string
): boolean {
  const provided = META_SIGNATURE_RE.exec(header?.trim() ?? '')?.[1];
  if (!provided) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return constantTimeEqualHex(expected, provided.toLowerCase());
}

/** Constant-time string compare that also hides the length: both sides are hashed first. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (v: string): string => createHash('sha256').update(v, 'utf8').digest('hex');
  return constantTimeEqualHex(digest(given), digest(expected));
}

/**
 * Public Meta WhatsApp webhook routes (mounted BEFORE Firebase user auth in `ambient-mode.ts`).
 * Authenticated via `hub.verify_token` (GET) or `X-Hub-Signature-256` HMAC over raw bytes (POST).
 *
 * POST requires WHATSAPP_APP_SECRET. Without it the route answers 503 and routes nothing: an
 * unsigned request can never reach the inbound handler. A missing, malformed or wrong
 * signature answers 401.
 */
export async function handlePublicMetaWebhookRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== '/api/ambient-mode/messaging/inbound') return false;
  if (!flagOn('MESSAGING_WHATSAPP_RCS')) return false;

  if (req.method === 'GET') {
    const parsedUrl = new URL(req.url ?? pathname, 'http://localhost');
    const mode = parsedUrl.searchParams.get('hub.mode');
    const token = parsedUrl.searchParams.get('hub.verify_token');
    const challenge = parsedUrl.searchParams.get('hub.challenge') ?? '';
    const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    if (mode === 'subscribe' && expected && token !== null && sameSecret(token, expected)) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(challenge);
      return true;
    }
    sendJson(res, 403, { error: 'Webhook verification failed' });
    return true;
  }

  if (req.method === 'POST') {
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    if (!appSecret) {
      log.warn(
        { route: 'messaging/inbound' },
        'Inbound webhook refused: app secret not configured'
      );
      sendJson(res, 503, { error: 'Webhook not configured' });
      return true;
    }
    const rawBody = await readRawBody(req);
    if (rawBody === null) {
      sendJson(res, 400, { error: 'Unreadable request body' });
      return true;
    }
    const sigHeader = req.headers?.['x-hub-signature-256'];
    const sig = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
    if (!metaSignatureMatches(rawBody, sig, appSecret)) {
      sendJson(res, 401, { error: 'Invalid webhook signature' });
      return true;
    }
    let body: Record<string, unknown> | null;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      body =
        typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : null;
    } catch {
      body = null;
    }
    const channel: MessagingChannel = body?.channel === 'rcs' ? 'rcs' : 'whatsapp';
    const payload = body?.payload ?? body;
    const result = routeInboundChannelMessage(channel, payload);
    sendJson(res, result.status === 'routed' ? 200 : 400, result);
    return true;
  }

  return false;
}

async function handleMessagingRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string,
  deps: AmbientSurfacesDeps
): Promise<boolean> {
  if (!pathname.startsWith('/api/ambient-mode/messaging/')) return false;
  if (!flagOn('MESSAGING_WHATSAPP_RCS')) return false;

  if (pathname === '/api/ambient-mode/messaging/dispatch' && req.method === 'POST') {
    const body = await parseJsonBody(req);
    const request = body?.request as GuardedMessagingActionRequest | undefined;
    if (!request) {
      sendJson(res, 400, { error: 'Missing guarded messaging request' });
      return true;
    }
    const expectedHash = computeMessagingActionHash(request);
    // SECURITY: approval proof must come from a verified server-held record, never request fields.
    const verifyFn = deps.verifyMessagingApproval ?? verifyServerMessagingApproval;
    const serverProof = await verifyFn(userId, request, expectedHash);
    const executor: GuardedActionExecutor = {
      async execute(reqItem, envelope) {
        const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
        const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
        // Send the envelope that dispatch built from the approved request, so the text and
        // recipient that go out are exactly the ones the approval covered.
        if (envelope && 'messaging_product' in envelope && phoneNumberId && accessToken) {
          const sent = await sendWhatsAppCloudMessage({
            phoneNumberId,
            accessToken,
            payload: envelope,
          });
          if (!sent.ok) throw new Error(sent.error ?? 'whatsapp_send_failed');
          return;
        }
        log.info(
          { channel: reqItem.channel, actionId: reqItem.actionId },
          'Accepted guarded messaging execution'
        );
      },
    };
    const result = await dispatchGuardedMessagingAction(request, serverProof, executor);
    sendJson(res, result.executed ? 200 : 202, { ...result, expectedHash });
    return true;
  }

  return false;
}

async function handleWorkplaceSearch(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string,
  deps: AmbientSurfacesDeps
): Promise<void> {
  const body = await parseJsonBody(req);
  const provider = body?.provider as WorkplaceProvider | undefined;
  const query = typeof body?.query === 'string' ? body.query.trim() : '';
  const token = typeof body?.accessToken === 'string' ? body.accessToken : null;
  if (!provider || !query) {
    sendJson(res, 400, { error: 'Missing provider or query' });
    return;
  }
  const resolveJira = deps.resolveLinkedJiraHost ?? resolveServerLinkedJiraHost;
  const jiraCloudHost = provider === 'jira' ? await resolveJira(userId) : undefined;
  const result = await searchWorkplace({ provider, accessToken: token, query, jiraCloudHost });
  sendJson(res, result.ok ? 200 : 400, result);
}

async function handleWorkplaceAction(
  req: IncomingMessage,
  res: ServerResponse,
  userId: string,
  deps: AmbientSurfacesDeps
): Promise<void> {
  const body = await parseJsonBody(req);
  const provider = body?.provider as 'slack' | 'github' | 'linear' | undefined;
  const target = typeof body?.target === 'string' ? body.target : '';
  const text = typeof body?.body === 'string' ? body.body : '';
  const approvalId = typeof body?.approvalId === 'string' ? body.approvalId : '';
  const token = typeof body?.accessToken === 'string' ? body.accessToken : null;
  if (!provider || !target || !text) {
    sendJson(res, 400, { error: 'Missing provider, target, or body' });
    return;
  }
  const verifyFn = deps.verifyWorkplaceApproval ?? verifyServerWorkplaceApproval;
  const result = await createWorkplaceAction({
    provider,
    accessToken: token,
    approvalId,
    verifyApproval: (id, scope) => verifyFn(userId, id, scope),
    target,
    title: typeof body?.title === 'string' ? body.title : undefined,
    body: text,
  });
  sendJson(res, result.ok ? 200 : result.error === 'approval_required' ? 403 : 400, result);
}

/** Each workplace route is served only while its own flag is on (off = not handled at all). */
async function handleWorkplaceRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string,
  deps: AmbientSurfacesDeps
): Promise<boolean> {
  if (req.method !== 'POST') return false;
  const handler =
    pathname === WORKPLACE_SEARCH && flagOn('WORKPLACE_SEARCH_ROUTE')
      ? handleWorkplaceSearch
      : pathname === WORKPLACE_ACTION && flagOn('WORKPLACE_ACTION_ROUTE')
        ? handleWorkplaceAction
        : null;
  if (!handler) return false;
  if (!userId) {
    sendJson(res, 401, { error: 'Sign in required' });
    return true;
  }
  await handler(req, res, userId, deps);
  return true;
}

export async function handleAmbientSurfacesRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  userId: string,
  deps: AmbientSurfacesDeps = {}
): Promise<boolean> {
  if (await handleSensorRoutes(req, res, pathname, userId)) return true;
  if (await handleVisionRoutes(req, res, pathname)) return true;
  if (await handleMessagingRoutes(req, res, pathname, userId, deps)) return true;
  if (await handleWorkplaceRoutes(req, res, pathname, userId, deps)) return true;
  if (await handleFrontierProsodyRoutes(req, res, pathname)) return true;
  return false;
}
