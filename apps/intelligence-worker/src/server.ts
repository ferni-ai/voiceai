/**
 * Intelligence Worker Server
 *
 * HTTP server for Cloud Run that processes intelligence events.
 * Receives Pub/Sub push messages and Cloud Scheduler invocations.
 *
 * Endpoints:
 * - GET  /health              - Health check (public for Cloud Run probes)
 * - POST /process-event       - Process single event (Pub/Sub push, OIDC/admin required)
 * - POST /process-batch       - Process batch of pending events (Cloud Scheduler, OIDC/admin required)
 * - POST /test-event          - Manual event for non-production testing (OIDC/admin required; disabled in production)
 * - GET  /metrics             - Worker metrics (OIDC/admin required)
 */

import {
  createPublicKey,
  timingSafeEqual,
  verify as cryptoVerify,
  type JsonWebKey,
} from 'node:crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createLogger } from './logger.js';
import {
  handlePatternDetection,
  handlePredictiveIntelligence,
  handleKeyMoment,
  handleTrustRecording,
  handleResponseQuality,
} from './handlers/index.js';
import type {
  WorkerConfig,
  IntelligenceEvent,
  IntelligenceEventType,
  ProcessingResult,
  BatchProcessingResult,
} from './types.js';

const log = createLogger('server');

// ============================================================================
// Google OIDC & Admin Key Verification
// ============================================================================

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const DEFAULT_WORKER_ORIGIN = 'https://ferni-intelligence-worker-bmopaivmsq-uc.a.run.app';
const CLOCK_SKEW_SECONDS = 60;
const MIN_JWKS_REFRESH_INTERVAL_MS = 60_000;
const DEFAULT_JWKS_TTL_MS = 3_600_000;

interface GoogleJwk extends JsonWebKey {
  kid?: string;
  kty?: string;
}

interface JwksCacheEntry {
  keys: GoogleJwk[];
  fetchedAtMs: number;
  expiresAtMs: number;
}

interface IdTokenPayload {
  email?: string;
  email_verified?: boolean;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
  iat?: number;
}

export type IdTokenVerifier = (
  token: string,
  audiences: string[]
) => Promise<IdTokenPayload | null>;

type WorkerAuthResult = { ok: true; caller: string } | { ok: false; reason: string };

let jwksCache: JwksCacheEntry | null = null;

export function resetGoogleJwksCache(): void {
  jwksCache = null;
}

export function isProductionRuntime(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.NODE_ENV === 'production' || Boolean(env.K_SERVICE);
}

function allowedWorkerInvokers(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.INTELLIGENCE_INVOKER_EMAILS || env.SCHEDULER_INVOKER_EMAILS;
  const listed = raw
    ?.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (listed?.length) return listed;
  const project = env.GCP_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
  return [`scheduler-invoker@${project}.iam.gserviceaccount.com`];
}

function workerAudiences(
  reqPath: string,
  originalUrl?: string,
  env: Record<string, string | undefined> = process.env
): string[] {
  const rawOrigins =
    env.INTELLIGENCE_WORKER_ORIGINS ||
    env.INTELLIGENCE_WORKER_URL ||
    env.SCHEDULED_JOBS_ORIGINS ||
    DEFAULT_WORKER_ORIGIN;
  const origins = rawOrigins
    .split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);
  const audiences = new Set<string>();
  for (const origin of origins) {
    audiences.add(origin);
    audiences.add(`${origin}${reqPath}`);
    if (originalUrl && originalUrl !== reqPath) {
      audiences.add(`${origin}${originalUrl}`);
    }
  }
  return Array.from(audiences);
}

function parseMaxAgeMs(cacheControl: string | null): number {
  const match = cacheControl ? /max-age=(\d+)/i.exec(cacheControl) : null;
  const seconds = match ? Number.parseInt(match[1], 10) : NaN;
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_JWKS_TTL_MS;
  return Math.max(MIN_JWKS_REFRESH_INTERVAL_MS, Math.min(seconds * 1000, 86_400_000));
}

async function fetchGoogleJwks(
  forceRefresh: boolean,
  nowMs: number,
  fetchImpl: typeof fetch
): Promise<GoogleJwk[]> {
  if (jwksCache && !forceRefresh && nowMs < jwksCache.expiresAtMs) return jwksCache.keys;
  if (jwksCache && forceRefresh && nowMs - jwksCache.fetchedAtMs < MIN_JWKS_REFRESH_INTERVAL_MS) {
    return jwksCache.keys;
  }
  const response = await fetchImpl(GOOGLE_JWKS_URL);
  if (!response.ok) throw new Error(`Failed to fetch Google JWKS: HTTP ${response.status}`);
  const body = (await response.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) throw new Error('Google JWKS response missing keys array');
  const keys = body.keys as GoogleJwk[];
  const ttlMs = parseMaxAgeMs(response.headers.get('cache-control'));
  jwksCache = { keys, fetchedAtMs: nowMs, expiresAtMs: nowMs + ttlMs };
  return keys;
}

function decodeJwtSegment(segment: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JWT segment must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

async function verifyGoogleIdToken(
  token: string,
  audiences: string[],
  opts: { nowMs?: number; fetchImpl?: typeof fetch } = {}
): Promise<IdTokenPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => !p)) throw new Error('Malformed JWT');
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeJwtSegment(headerB64);
  if (header.alg !== 'RS256') throw new Error(`Unsupported JWT alg: ${String(header.alg)}`);
  const kid = typeof header.kid === 'string' && header.kid.length > 0 ? header.kid : '';
  if (!kid) throw new Error('JWT header missing kid');

  const payload = decodeJwtSegment(payloadB64) as IdTokenPayload;
  if (!payload.iss || !GOOGLE_ISSUERS.has(payload.iss)) {
    throw new Error(`Invalid issuer: ${String(payload.iss)}`);
  }

  const nowMs = opts.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== 'number' || nowSec > payload.exp + CLOCK_SKEW_SECONDS) {
    throw new Error('Token expired');
  }
  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== 'number' || nowSec + CLOCK_SKEW_SECONDS < payload.nbf)
  ) {
    throw new Error('Token not yet valid');
  }

  const tokenAudiences = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  if (!tokenAudiences.some((aud) => audiences.includes(aud))) {
    throw new Error('Wrong recipient, payload audience != requiredAudience');
  }

  const fetchImpl = opts.fetchImpl ?? fetch;
  let keys = await fetchGoogleJwks(false, nowMs, fetchImpl);
  let jwk = keys.find((k) => k.kid === kid && k.kty === 'RSA');
  if (!jwk) {
    keys = await fetchGoogleJwks(true, nowMs, fetchImpl);
    jwk = keys.find((k) => k.kid === kid && k.kty === 'RSA');
  }
  if (!jwk) throw new Error(`No matching Google JWK for kid: ${kid}`);

  const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
  const valid = cryptoVerify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`, 'utf8'),
    publicKey,
    Buffer.from(signatureB64, 'base64url')
  );
  if (!valid) throw new Error('Invalid JWT signature');
  return payload;
}

function hasValidAdminKey(
  req: Pick<Request, 'headers'>,
  env: Record<string, string | undefined>
): boolean {
  const provided =
    (typeof req.headers['x-admin-key'] === 'string' && req.headers['x-admin-key']) ||
    (typeof req.headers['x-api-key'] === 'string' && req.headers['x-api-key']) ||
    '';
  if (!provided) return false;
  const configured = [
    ...(env.ADMIN_API_KEYS || '').split(','),
    ...(env.ADMIN_KEY ? [env.ADMIN_KEY] : []),
  ]
    .map((k) => k.trim())
    .filter(Boolean);
  const providedBuf = Buffer.from(provided);
  for (const candidate of configured) {
    const candidateBuf = Buffer.from(candidate);
    if (candidateBuf.length === providedBuf.length && timingSafeEqual(candidateBuf, providedBuf)) {
      return true;
    }
  }
  return false;
}

async function verifyWorkerRequest(
  req: Pick<Request, 'headers' | 'path' | 'originalUrl'>,
  opts: { env?: Record<string, string | undefined>; verify?: IdTokenVerifier } = {}
): Promise<WorkerAuthResult> {
  const env = opts.env ?? process.env;
  if (!isProductionRuntime(env) && env.SCHEDULED_JOBS_AUTH === 'off') {
    return { ok: true, caller: 'auth-disabled' };
  }

  if (hasValidAdminKey(req, env)) {
    return { ok: true, caller: 'admin-key' };
  }

  const header = req.headers.authorization;
  const token =
    typeof header === 'string' && /^Bearer\s+/i.test(header)
      ? header.replace(/^Bearer\s+/i, '').trim()
      : '';
  if (!token) return { ok: false, reason: 'missing bearer token' };

  let payload: IdTokenPayload | null;
  try {
    const audiences = workerAudiences(req.path, req.originalUrl, env);
    payload = await (opts.verify ?? verifyGoogleIdToken)(token, audiences);
  } catch (error) {
    return { ok: false, reason: `invalid token: ${String(error).slice(0, 120)}` };
  }

  const email = payload?.email?.toLowerCase();
  if (!email || payload?.email_verified === false) {
    return { ok: false, reason: 'token has no verified email' };
  }
  if (!allowedWorkerInvokers(env).includes(email)) {
    return { ok: false, reason: `caller not allowed: ${email}` };
  }
  return { ok: true, caller: email };
}

function createAuthMiddleware(
  opts: { env?: Record<string, string | undefined>; verify?: IdTokenVerifier } = {}
): (req: Request, res: Response, next: NextFunction) => Promise<void> {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.path === '/health' && req.method === 'GET') {
      next();
      return;
    }
    const auth = await verifyWorkerRequest(req, opts);
    if (!auth.ok) {
      log.warn({ path: req.path, reason: auth.reason }, 'Unauthorized intelligence worker request');
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
}

// ============================================================================
// Lazy Firebase Initialization
// ============================================================================

let defaultConfig: WorkerConfig | null = null;

function getDefaultWorkerConfig(env: Record<string, string | undefined>): WorkerConfig {
  if (!defaultConfig) {
    const projectId = env.GCP_PROJECT_ID || 'johnb-2025';
    const firebaseApp = getApps().length ? getApp() : initializeApp({ projectId });
    const databaseId = env.FIRESTORE_DATABASE;
    const db =
      databaseId && databaseId !== '(default)'
        ? getFirestore(firebaseApp, databaseId)
        : getFirestore(firebaseApp);
    defaultConfig = {
      db,
      projectId,
      dryRun: env.DRY_RUN === 'true',
    };
  }
  return defaultConfig;
}

// ============================================================================
// Event Router
// ============================================================================

async function routeEvent(
  event: IntelligenceEvent,
  config: WorkerConfig,
  dryRunOverride?: boolean
): Promise<ProcessingResult> {
  const { type } = event;
  const dryRun = dryRunOverride ?? config.dryRun;

  switch (type) {
    case 'pattern_detection':
      return handlePatternDetection(config.db, event, dryRun);

    case 'predictive_intelligence':
      return handlePredictiveIntelligence(config.db, event, dryRun);

    case 'key_moment':
      return handleKeyMoment(config.db, event, dryRun);

    case 'trust_recording':
      return handleTrustRecording(config.db, event, dryRun);

    case 'response_quality':
      return handleResponseQuality(config.db, event, dryRun);

    case 'outreach_extraction':
    case 'voice_identity':
    case 'tool_usage':
    case 'humanization_analytics':
    case 'profile_save':
    case 'mismatch_insight':
    case 'creative_you_topic':
      log.warn({ eventType: type, eventId: event.eventId }, 'Intelligence handler not implemented');
      return {
        success: false,
        implemented: false,
        eventId: event.eventId,
        eventType: type,
        durationMs: 0,
        error: 'Handler not implemented',
      };

    default:
      log.warn({ eventType: type, eventId: event.eventId }, 'Unknown event type');
      return {
        success: false,
        eventId: event.eventId,
        eventType: type,
        durationMs: 0,
        error: `Unknown event type: ${type}`,
      };
  }
}

// ============================================================================
// Express App Factory
// ============================================================================

export interface IntelligenceServerDependencies {
  env?: Record<string, string | undefined>;
  verify?: IdTokenVerifier;
  config?: WorkerConfig;
}

export function createApp(deps: IntelligenceServerDependencies = {}): Express {
  const getEnv = (): Record<string, string | undefined> => deps.env ?? process.env;
  const getConfig = (): WorkerConfig => deps.config ?? getDefaultWorkerConfig(getEnv());

  const metrics = {
    eventsProcessed: 0,
    eventsSucceeded: 0,
    eventsFailed: 0,
    byType: {} as Record<
      IntelligenceEventType,
      { processed: number; succeeded: number; failed: number }
    >,
    startTime: new Date(),
  };

  function recordMetric(eventType: IntelligenceEventType, success: boolean): void {
    metrics.eventsProcessed++;
    if (success) {
      metrics.eventsSucceeded++;
    } else {
      metrics.eventsFailed++;
    }

    if (!metrics.byType[eventType]) {
      metrics.byType[eventType] = { processed: 0, succeeded: 0, failed: 0 };
    }
    metrics.byType[eventType].processed++;
    if (success) {
      metrics.byType[eventType].succeeded++;
    } else {
      metrics.byType[eventType].failed++;
    }
  }

  const app = express();
  app.use(express.json());

  // Require OIDC or admin key on all endpoints except GET /health
  app.use((req, res, next) => {
    const middleware = createAuthMiddleware({ env: getEnv(), verify: deps.verify });
    void middleware(req, res, next).catch(next);
  });

  // Health check (public)
  app.get('/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'ferni-intelligence-worker',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || '0.1.0',
      metrics: {
        eventsProcessed: metrics.eventsProcessed,
        successRate:
          metrics.eventsProcessed > 0
            ? ((metrics.eventsSucceeded / metrics.eventsProcessed) * 100).toFixed(1) + '%'
            : 'N/A',
      },
    });
  });

  // Metrics endpoint (OIDC/admin protected)
  app.get('/metrics', (_req, res) => {
    const uptimeMs = Date.now() - metrics.startTime.getTime();
    res.json({
      ...metrics,
      uptimeMs,
      uptimeHours: (uptimeMs / 3600000).toFixed(2),
      successRate:
        metrics.eventsProcessed > 0
          ? ((metrics.eventsSucceeded / metrics.eventsProcessed) * 100).toFixed(2) + '%'
          : 'N/A',
    });
  });

  // Process a single event (Pub/Sub push)
  app.post('/process-event', async (req, res) => {
    try {
      const message = req.body?.message;
      if (!message?.data) {
        res.status(400).json({ error: 'No message data' });
        return;
      }

      const event = JSON.parse(Buffer.from(message.data, 'base64').toString()) as IntelligenceEvent;

      if (!event.eventId || !event.type) {
        res.status(400).json({ error: 'Invalid event: missing eventId or type' });
        return;
      }

      log.info(
        {
          eventId: event.eventId,
          eventType: event.type,
        },
        'Processing intelligence event from Pub/Sub'
      );

      const result = await routeEvent(event, getConfig());
      recordMetric(event.type, result.success);

      if (result.implemented === false) {
        res.status(501).json(result);
        return;
      }

      res.json(result);
    } catch (error) {
      log.error({ error }, 'Error processing event');
      res.status(500).json({ error: 'Internal error' });
    }
  });

  // Process batch of pending events (Cloud Scheduler)
  app.post('/process-batch', async (req, res) => {
    try {
      const config = getConfig();
      const limit = parseInt(req.query.limit as string, 10) || 100;
      const eventType = req.query.type as IntelligenceEventType | undefined;

      log.info({ limit, eventType }, 'Processing batch from Cloud Scheduler');

      let query = config.db
        .collection('intelligence_queue')
        .where('status', '==', 'pending')
        .orderBy('timestamp', 'asc')
        .limit(limit);

      if (eventType) {
        query = query.where('type', '==', eventType);
      }

      const snapshot = await query.get();

      const results: ProcessingResult[] = [];
      let succeeded = 0;
      let failed = 0;

      for (const doc of snapshot.docs) {
        const event = doc.data() as IntelligenceEvent;

        try {
          await doc.ref.update({ status: 'processing', processingStartedAt: new Date() });

          const result = await routeEvent(event, config);
          results.push(result);
          recordMetric(event.type, result.success);

          if (result.success) {
            succeeded++;
            await doc.ref.update({ status: 'completed', completedAt: new Date() });
          } else {
            failed++;
            await doc.ref.update({
              status: 'failed',
              error: result.error,
              ...(result.implemented === false ? { implemented: false } : {}),
              failedAt: new Date(),
            });
          }
        } catch (error) {
          failed++;
          results.push({
            success: false,
            eventId: event.eventId,
            eventType: event.type,
            durationMs: 0,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
          await doc.ref.update({
            status: 'failed',
            error: error instanceof Error ? error.message : 'Unknown error',
            failedAt: new Date(),
          });
        }
      }

      const batchResult: BatchProcessingResult = {
        processed: snapshot.size,
        succeeded,
        failed,
        results,
      };

      log.info(batchResult, 'Batch processing complete');
      res.json(batchResult);
    } catch (error) {
      log.error({ error }, 'Error processing batch');
      res.status(500).json({ error: 'Internal error' });
    }
  });

  // Manual event for testing (disabled in production)
  app.post('/test-event', async (req, res) => {
    if (isProductionRuntime(getEnv())) {
      log.warn({ path: req.path }, 'Blocked /test-event request in production');
      res.status(403).json({ error: 'Forbidden: /test-event is disabled in production' });
      return;
    }

    try {
      const config = getConfig();
      const event = req.body as IntelligenceEvent;
      const dryRun = req.query.dryRun === 'true';

      if (!event?.eventId || !event?.type) {
        res.status(400).json({ error: 'Invalid event: missing eventId or type' });
        return;
      }

      log.info(
        {
          eventId: event.eventId,
          eventType: event.type,
          dryRun,
        },
        'Test processing event'
      );

      const result = await routeEvent(event, config, dryRun || config.dryRun);
      if (result.implemented === false) {
        res.status(501).json(result);
        return;
      }

      res.json(result);
    } catch (error) {
      log.error({ error }, 'Error in test event');
      res.status(500).json({ error: 'Internal error' });
    }
  });

  return app;
}

// ============================================================================
// Start Server
// ============================================================================

const app = createApp();

if (!process.env.VITEST) {
  const PORT = parseInt(process.env.PORT || '8081', 10);
  const config = getDefaultWorkerConfig(process.env);
  app.listen(PORT, () => {
    log.info(
      {
        port: PORT,
        dryRun: config.dryRun,
        projectId: config.projectId,
      },
      '🧠 Ferni Intelligence Worker started'
    );
  });
}

export { app };
