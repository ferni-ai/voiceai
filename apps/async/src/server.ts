/**
 * Async Worker Server
 *
 * HTTP server for Cloud Run that processes outreach triggers.
 * Receives Pub/Sub push messages and Cloud Scheduler invocations.
 *
 * Endpoints:
 * - GET  /health              - Health check (unauthenticated for probes)
 * - POST /process-trigger     - Process single trigger (Pub/Sub push, OIDC required)
 * - POST /process-batch       - Process batch of pending (Cloud Scheduler, OIDC required)
 * - POST /jobs/daily-outreach - Daily outreach job (Cloud Scheduler, OIDC required)
 * - POST /test-trigger/:id    - Manual trigger for non-production testing (OIDC required; disabled in production)
 */

import { createPublicKey, verify as cryptoVerify, type JsonWebKey } from 'node:crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { createLogger } from './logger.js';
import { processPendingTriggers, processTrigger } from './outreach/processor.js';
import type { ProcessResult, WorkerConfig } from './types.js';

const log = createLogger('server');

// ============================================================================
// Google OIDC Verification (Zero Extra Dependencies for Standalone Cloud Run Image)
// ============================================================================

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const DEFAULT_ASYNC_ORIGIN = 'https://ferni-async-bmopaivmsq-uc.a.run.app';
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

export interface IdTokenPayload {
  email?: string;
  email_verified?: boolean;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
  iat?: number;
}

/** Verifies a Google ID token for the given audiences; injectable for tests. */
export type IdTokenVerifier = (
  token: string,
  audiences: string[]
) => Promise<IdTokenPayload | null>;

export type AsyncAuthResult = { ok: true; caller: string } | { ok: false; reason: string };

let jwksCache: JwksCacheEntry | null = null;

export function resetGoogleJwksCache(): void {
  jwksCache = null;
}

export function isProductionRuntime(
  env: Record<string, string | undefined> = process.env
): boolean {
  return env.NODE_ENV === 'production' || Boolean(env.K_SERVICE);
}

export function allowedAsyncInvokers(
  env: Record<string, string | undefined> = process.env
): string[] {
  const raw = env.ASYNC_INVOKER_EMAILS || env.SCHEDULER_INVOKER_EMAILS;
  const listed = raw
    ?.split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (listed?.length) return listed;
  const project = env.GCP_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || 'johnb-2025';
  return [`scheduler-invoker@${project}.iam.gserviceaccount.com`];
}

export function asyncAudiences(
  reqPath: string,
  originalUrl?: string,
  env: Record<string, string | undefined> = process.env
): string[] {
  const rawOrigins =
    env.ASYNC_WORKER_ORIGINS || env.ASYNC_URL || env.SCHEDULED_JOBS_ORIGINS || DEFAULT_ASYNC_ORIGIN;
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

export async function verifyGoogleIdToken(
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

export async function verifyAsyncOidcRequest(
  req: Pick<Request, 'headers' | 'path' | 'originalUrl'>,
  opts: { env?: Record<string, string | undefined>; verify?: IdTokenVerifier } = {}
): Promise<AsyncAuthResult> {
  const env = opts.env ?? process.env;
  if (!isProductionRuntime(env) && env.SCHEDULED_JOBS_AUTH === 'off') {
    return { ok: true, caller: 'auth-disabled' };
  }

  const header = req.headers.authorization;
  const token =
    typeof header === 'string' && /^Bearer\s+/i.test(header)
      ? header.replace(/^Bearer\s+/i, '').trim()
      : '';
  if (!token) return { ok: false, reason: 'missing bearer token' };

  let payload: IdTokenPayload | null;
  try {
    const audiences = asyncAudiences(req.path, req.originalUrl, env);
    payload = await (opts.verify ?? verifyGoogleIdToken)(token, audiences);
  } catch (error) {
    return { ok: false, reason: `invalid token: ${String(error).slice(0, 120)}` };
  }

  const email = payload?.email?.toLowerCase();
  if (!email || payload?.email_verified === false) {
    return { ok: false, reason: 'token has no verified email' };
  }
  if (!allowedAsyncInvokers(env).includes(email)) {
    return { ok: false, reason: `caller not allowed: ${email}` };
  }
  return { ok: true, caller: email };
}

export function createOidcAuthMiddleware(
  opts: { env?: Record<string, string | undefined>; verify?: IdTokenVerifier } = {}
): (req: Request, res: Response, next: NextFunction) => Promise<void> {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (req.method !== 'POST') {
      next();
      return;
    }
    const auth = await verifyAsyncOidcRequest(req, opts);
    if (!auth.ok) {
      log.warn({ path: req.path, reason: auth.reason }, 'Unauthorized async worker POST request');
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    next();
  };
}

// ============================================================================
// Lazy Firebase Initialization & Express App Factory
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
    defaultConfig = { db, projectId, dryRun: env.DRY_RUN === 'true' };
  }
  return defaultConfig;
}

export interface DailyOutreachJobResult {
  usersEvaluated: number;
  outreachSent: number;
  durationMs: number;
  errors: string[];
  [key: string]: unknown;
}

export interface AsyncServerDependencies {
  env?: Record<string, string | undefined>;
  verify?: IdTokenVerifier;
  config?: WorkerConfig;
  processTriggerFn?: (config: WorkerConfig, triggerId: string) => Promise<ProcessResult>;
  processPendingTriggersFn?: (
    config: WorkerConfig,
    limit?: number
  ) => Promise<{ processed: number; failed: number }>;
  runDailyOutreachJobFn?: () => Promise<DailyOutreachJobResult>;
}

export function createApp(deps: AsyncServerDependencies = {}): Express {
  const getEnv = (): Record<string, string | undefined> => deps.env ?? process.env;
  const getConfig = (): WorkerConfig => deps.config ?? getDefaultWorkerConfig(getEnv());
  const runProcessTrigger = deps.processTriggerFn ?? processTrigger;
  const runProcessPendingTriggers = deps.processPendingTriggersFn ?? processPendingTriggers;

  const app = express();
  app.use(express.json());

  // Enforce Google OIDC bearer authentication on all POST routes
  app.use((req, res, next) => {
    const middleware = createOidcAuthMiddleware({ env: getEnv(), verify: deps.verify });
    void middleware(req, res, next).catch(next);
  });

  // Health check (GET stays accessible for Cloud Run / container probes)
  app.get('/health', (_req, res) => {
    res.json({
      status: 'healthy',
      service: 'ferni-async',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || '0.1.0',
    });
  });

  // Process a single trigger (Pub/Sub push)
  app.post('/process-trigger', async (req, res) => {
    try {
      const message = req.body?.message;
      if (!message?.data) {
        res.status(400).json({ error: 'No message data' });
        return;
      }
      const { triggerId } = JSON.parse(Buffer.from(message.data, 'base64').toString()) as {
        triggerId?: string;
      };
      if (!triggerId) {
        res.status(400).json({ error: 'No triggerId in message' });
        return;
      }
      log.info({ triggerId }, 'Processing trigger from Pub/Sub');
      res.json(await runProcessTrigger(getConfig(), triggerId));
    } catch (error) {
      log.error({ error }, 'Error processing trigger');
      res.status(500).json({ error: 'Internal error' });
    }
  });

  // Process batch of pending triggers (Cloud Scheduler)
  app.post('/process-batch', async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string, 10) || 100;
      log.info({ limit }, 'Processing batch from Cloud Scheduler');
      const result = await runProcessPendingTriggers(getConfig(), limit);
      res.json({ status: 'complete', ...result });
    } catch (error) {
      log.error({ error }, 'Error processing batch');
      res.status(500).json({ error: 'Internal error' });
    }
  });

  // Daily outreach job (Cloud Scheduler, 10 AM daily)
  app.post('/jobs/daily-outreach', async (_req, res) => {
    try {
      const config = getConfig();
      log.info({ dryRun: config.dryRun }, '📬 Starting daily outreach job');
      const result = deps.runDailyOutreachJobFn
        ? await deps.runDailyOutreachJobFn()
        : await (async () => {
            const { runDailyOutreachJob } = await import('./outreach/daily-outreach-runner.js');
            return runDailyOutreachJob({
              db: config.db,
              workerConfig: config,
              getUserProfiles: async () => {
                const snapshot = await config.db
                  .collection('bogle_users')
                  .where('subscription.tier', 'in', ['free', 'friend', 'partner'])
                  .limit(1000)
                  .get();
                return snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
              },
              dryRun: Boolean(config.dryRun),
              maxUsersPerRun: 500,
            });
          })();

      log.info(
        {
          usersEvaluated: result.usersEvaluated,
          outreachSent: result.outreachSent,
          durationMs: result.durationMs,
          errors: result.errors.length,
        },
        '✅ Daily outreach job complete'
      );
      res.json({ status: 'complete', ...result });
    } catch (error) {
      log.error({ error }, 'Error in daily outreach job');
      res.status(500).json({ error: 'Internal error' });
    }
  });

  // Manual trigger for non-production testing (disabled in production)
  app.post('/test-trigger/:triggerId', async (req, res) => {
    if (isProductionRuntime(getEnv())) {
      log.warn({ path: req.path }, 'Blocked /test-trigger request in production');
      res.status(403).json({ error: 'Forbidden: /test-trigger is disabled in production' });
      return;
    }
    try {
      const rawTriggerId = req.params.triggerId;
      const triggerId = Array.isArray(rawTriggerId) ? rawTriggerId[0] : rawTriggerId;
      const dryRun = req.query.dryRun === 'true';
      log.info({ triggerId, dryRun }, 'Test processing trigger');
      res.json(await runProcessTrigger({ ...getConfig(), dryRun }, triggerId));
    } catch (error) {
      log.error({ error }, 'Error in test trigger');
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
  const PORT = parseInt(process.env.PORT || '8080', 10);
  const config = getDefaultWorkerConfig(process.env);
  app.listen(PORT, () => {
    log.info(
      { port: PORT, dryRun: config.dryRun, projectId: config.projectId },
      '🚀 Ferni Async Workers started'
    );
  });
}

export { app };
