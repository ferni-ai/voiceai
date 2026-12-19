/**
 * Async worker HTTP authentication tests.
 *
 * Proves:
 * - GET /health stays reachable without authentication
 * - All POST endpoints reject unauthenticated and spoofed X-CloudScheduler /
 *   X-Appengine-Cron requests with 401
 * - Valid verified Google OIDC tokens from allowed invokers succeed
 * - POST /test-trigger/:triggerId is blocked in production (NODE_ENV=production or K_SERVICE)
 * - verifyGoogleIdToken verifies real RS256 signatures, issuer, audience, and expiry
 */

import { generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allowedAsyncInvokers,
  createApp,
  isProductionRuntime,
  resetGoogleJwksCache,
  verifyGoogleIdToken,
  type AsyncServerDependencies,
  type IdTokenVerifier,
} from '../server.js';
import type { WorkerConfig } from '../types.js';

const SCHEDULER_EMAIL = 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com';
const ASYNC_ORIGIN = 'https://ferni-async-bmopaivmsq-uc.a.run.app';
const JSON_HEADERS = { 'content-type': 'application/json' };

const stubConfig: WorkerConfig = {
  db: {} as unknown as WorkerConfig['db'],
  projectId: 'johnb-2025',
  dryRun: true,
};

interface TestHarness {
  baseUrl: string;
  close: () => Promise<void>;
  processTriggerFn: ReturnType<typeof vi.fn>;
  processPendingTriggersFn: ReturnType<typeof vi.fn>;
  runDailyOutreachJobFn: ReturnType<typeof vi.fn>;
  receivedAudiences: string[][];
}

async function startTestServer(
  overrides: { env?: Record<string, string | undefined>; verify?: IdTokenVerifier } = {}
): Promise<TestHarness> {
  const receivedAudiences: string[][] = [];
  const processTriggerFn = vi.fn(async (_config: WorkerConfig, triggerId: string) => ({
    triggerId,
    success: true,
  }));
  const processPendingTriggersFn = vi.fn(async () => ({ processed: 3, failed: 0 }));
  const runDailyOutreachJobFn = vi.fn(async () => ({
    usersEvaluated: 5,
    outreachSent: 1,
    durationMs: 42,
    errors: [],
  }));

  const defaultVerify: IdTokenVerifier = async (token, audiences) => {
    receivedAudiences.push(audiences);
    if (token === 'valid-scheduler-token') {
      return { email: SCHEDULER_EMAIL, email_verified: true, aud: audiences[0] };
    }
    if (token === 'untrusted-caller-token') {
      return { email: 'attacker@gmail.com', email_verified: true, aud: audiences[0] };
    }
    if (token === 'unverified-email-token') {
      return { email: SCHEDULER_EMAIL, email_verified: false, aud: audiences[0] };
    }
    throw new Error('Invalid token signature');
  };

  const deps: AsyncServerDependencies = {
    env: overrides.env ?? {
      NODE_ENV: 'production',
      GCP_PROJECT_ID: 'johnb-2025',
      ASYNC_WORKER_ORIGINS: ASYNC_ORIGIN,
    },
    verify: overrides.verify ?? defaultVerify,
    config: stubConfig,
    processTriggerFn,
    processPendingTriggersFn,
    runDailyOutreachJobFn,
  };

  const app = createApp(deps);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
    processTriggerFn,
    processPendingTriggersFn,
    runDailyOutreachJobFn,
    receivedAudiences,
  };
}

function makePubSubPayload(triggerId: string): string {
  return JSON.stringify({
    message: { data: Buffer.from(JSON.stringify({ triggerId })).toString('base64') },
  });
}

describe('apps/async HTTP authentication', () => {
  let harness: TestHarness | null = null;

  afterEach(async () => {
    const active = harness;
    harness = null;
    if (active) await active.close();
  });

  const post = (endpoint: string, headers: Record<string, string> = {}, body = '{}') => {
    if (!harness) throw new Error('Test server not started');
    return fetch(`${harness.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, ...headers },
      body,
    });
  };

  it('keeps GET /health accessible without auth in production', async () => {
    harness = await startTestServer();
    const res = await fetch(`${harness.baseUrl}/health`);
    const body = (await res.json()) as { status?: string; service?: string };

    expect(res.status).toBe(200);
    expect(body.status).toBe('healthy');
    expect(body.service).toBe('ferni-async');
  });

  it.each([
    ['/process-trigger', makePubSubPayload('trig-1')],
    ['/process-batch?limit=10', '{}'],
    ['/jobs/daily-outreach', '{}'],
    ['/test-trigger/trig-1', '{}'],
  ])('rejects spoofed X-CloudScheduler: true on POST %s with 401', async (endpoint, body) => {
    harness = await startTestServer();
    const res = await post(
      endpoint,
      { 'x-cloudscheduler': 'true', 'x-appengine-cron': 'true' },
      body
    );

    expect(res.status).toBe(401);
    expect(harness.processTriggerFn).not.toHaveBeenCalled();
    expect(harness.processPendingTriggersFn).not.toHaveBeenCalled();
    expect(harness.runDailyOutreachJobFn).not.toHaveBeenCalled();
  });

  it.each([
    ['/process-trigger', makePubSubPayload('trig-2')],
    ['/process-batch', '{}'],
    ['/jobs/daily-outreach', '{}'],
    ['/test-trigger/trig-2', '{}'],
  ])('rejects unauthenticated POST %s with 401', async (endpoint, body) => {
    harness = await startTestServer();
    const res = await post(endpoint, {}, body);
    expect(res.status).toBe(401);
  });

  it('rejects a valid Google token from a caller not in allowedAsyncInvokers', async () => {
    harness = await startTestServer();
    const res = await post('/jobs/daily-outreach', {
      authorization: 'Bearer untrusted-caller-token',
    });

    expect(res.status).toBe(401);
    expect(harness.runDailyOutreachJobFn).not.toHaveBeenCalled();
  });

  it('rejects a token with email_verified: false', async () => {
    harness = await startTestServer();
    const res = await post('/process-batch', { authorization: 'Bearer unverified-email-token' });

    expect(res.status).toBe(401);
    expect(harness.processPendingTriggersFn).not.toHaveBeenCalled();
  });

  it('rejects a forged bearer token', async () => {
    harness = await startTestServer();
    const res = await post(
      '/process-trigger',
      { authorization: 'Bearer forged-jwt' },
      makePubSubPayload('trig-forged')
    );

    expect(res.status).toBe(401);
    expect(harness.processTriggerFn).not.toHaveBeenCalled();
  });

  it('allows POST /process-trigger with a verified OIDC token', async () => {
    harness = await startTestServer();
    const res = await post(
      '/process-trigger',
      { authorization: 'Bearer valid-scheduler-token' },
      makePubSubPayload('trig-ok')
    );
    const body = (await res.json()) as { triggerId?: string; success?: boolean };

    expect(res.status).toBe(200);
    expect(body).toEqual({ triggerId: 'trig-ok', success: true });
    expect(harness.processTriggerFn).toHaveBeenCalledWith(stubConfig, 'trig-ok');
    expect(harness.receivedAudiences[0]).toContain(`${ASYNC_ORIGIN}/process-trigger`);
  });

  it('allows POST /process-batch with a verified OIDC token and checks full URL audience', async () => {
    harness = await startTestServer();
    const res = await post('/process-batch?limit=25', {
      authorization: 'Bearer valid-scheduler-token',
    });
    const body = (await res.json()) as { status?: string; processed?: number };

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 'complete', processed: 3, failed: 0 });
    expect(harness.processPendingTriggersFn).toHaveBeenCalledWith(stubConfig, 25);
    expect(harness.receivedAudiences[0]).toContain(`${ASYNC_ORIGIN}/process-batch?limit=25`);
    expect(harness.receivedAudiences[0]).toContain(`${ASYNC_ORIGIN}/process-batch`);
    expect(harness.receivedAudiences[0]).toContain(ASYNC_ORIGIN);
  });

  it('allows POST /jobs/daily-outreach with a verified OIDC token without X-CloudScheduler', async () => {
    harness = await startTestServer();
    const res = await post('/jobs/daily-outreach', {
      authorization: 'Bearer valid-scheduler-token',
    });
    const body = (await res.json()) as { status?: string; usersEvaluated?: number };

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: 'complete', usersEvaluated: 5, outreachSent: 1 });
    expect(harness.runDailyOutreachJobFn).toHaveBeenCalledTimes(1);
  });

  it('blocks POST /test-trigger/:triggerId when NODE_ENV=production even with valid OIDC', async () => {
    harness = await startTestServer({
      env: {
        NODE_ENV: 'production',
        GCP_PROJECT_ID: 'johnb-2025',
        ASYNC_WORKER_ORIGINS: ASYNC_ORIGIN,
      },
    });
    const res = await post('/test-trigger/trig-prod', {
      authorization: 'Bearer valid-scheduler-token',
    });

    expect(res.status).toBe(403);
    expect(harness.processTriggerFn).not.toHaveBeenCalled();
  });

  it('blocks POST /test-trigger/:triggerId when K_SERVICE is set even if NODE_ENV is not production', async () => {
    harness = await startTestServer({
      env: {
        NODE_ENV: 'development',
        K_SERVICE: 'ferni-async',
        GCP_PROJECT_ID: 'johnb-2025',
        ASYNC_WORKER_ORIGINS: ASYNC_ORIGIN,
      },
    });
    const res = await post('/test-trigger/trig-cloudrun', {
      authorization: 'Bearer valid-scheduler-token',
    });

    expect(res.status).toBe(403);
    expect(harness.processTriggerFn).not.toHaveBeenCalled();
  });

  it('allows POST /test-trigger/:triggerId in non-production with a valid OIDC token', async () => {
    harness = await startTestServer({
      env: {
        NODE_ENV: 'development',
        GCP_PROJECT_ID: 'johnb-2025',
        ASYNC_WORKER_ORIGINS: ASYNC_ORIGIN,
      },
    });
    const res = await post('/test-trigger/trig-dev?dryRun=true', {
      authorization: 'Bearer valid-scheduler-token',
    });
    const body = (await res.json()) as { triggerId?: string; success?: boolean };

    expect(res.status).toBe(200);
    expect(body).toEqual({ triggerId: 'trig-dev', success: true });
    expect(harness.processTriggerFn).toHaveBeenCalledWith(
      { ...stubConfig, dryRun: true },
      'trig-dev'
    );
  });

  it('never disables OIDC auth via SCHEDULED_JOBS_AUTH=off in production (NODE_ENV or K_SERVICE)', async () => {
    harness = await startTestServer({
      env: {
        NODE_ENV: 'development',
        K_SERVICE: 'ferni-async',
        SCHEDULED_JOBS_AUTH: 'off',
        GCP_PROJECT_ID: 'johnb-2025',
      },
    });
    const res = await post('/process-batch');

    expect(res.status).toBe(401);
    expect(harness.processPendingTriggersFn).not.toHaveBeenCalled();
  });

  it('allows SCHEDULED_JOBS_AUTH=off only in local non-production development', async () => {
    harness = await startTestServer({
      env: { NODE_ENV: 'development', SCHEDULED_JOBS_AUTH: 'off', GCP_PROJECT_ID: 'johnb-2025' },
    });
    const res = await post('/process-batch');

    expect(res.status).toBe(200);
    expect(harness.processPendingTriggersFn).toHaveBeenCalledTimes(1);
  });
});

describe('verifyGoogleIdToken cryptographic verification', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key-1', kty: 'RSA' };

  const signJwt = (header: Record<string, unknown>, payload: Record<string, unknown>): string => {
    const h = Buffer.from(JSON.stringify(header)).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = cryptoSign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'utf8'), privateKey).toString(
      'base64url'
    );
    return `${h}.${p}.${sig}`;
  };

  const mockFetch = vi.fn(async () => ({
    ok: true,
    status: 200,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === 'cache-control' ? 'public, max-age=3600' : null,
    },
    json: async () => ({ keys: [publicJwk] }),
  })) as unknown as typeof fetch;

  beforeEach(() => {
    resetGoogleJwksCache();
    vi.clearAllMocks();
  });

  it('accepts a validly signed RS256 Google ID token for the expected audience', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = signJwt(
      { alg: 'RS256', kid: 'test-key-1', typ: 'JWT' },
      {
        iss: 'https://accounts.google.com',
        aud: `${ASYNC_ORIGIN}/process-batch`,
        email: SCHEDULER_EMAIL,
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 300,
      }
    );

    const payload = await verifyGoogleIdToken(token, [`${ASYNC_ORIGIN}/process-batch`], {
      fetchImpl: mockFetch,
    });
    expect(payload?.email).toBe(SCHEDULER_EMAIL);
    expect(payload?.email_verified).toBe(true);
  });

  it('rejects a token with a tampered signature', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = signJwt(
      { alg: 'RS256', kid: 'test-key-1' },
      {
        iss: 'https://accounts.google.com',
        aud: ASYNC_ORIGIN,
        email: SCHEDULER_EMAIL,
        email_verified: true,
        exp: nowSec + 300,
      }
    );
    const [h, p, sigPart] = token.split('.');
    const sigBytes = Buffer.from(sigPart, 'base64url');
    // Flip real decoded bytes rather than trailing base64url chars (which can
    // collide with zero-valued bytes or unused padding bits on a 256-byte RSA sig).
    sigBytes[0] ^= 0xff;
    sigBytes[Math.floor(sigBytes.length / 2)] ^= 0x01;
    const tamperedSig = sigBytes.toString('base64url');
    expect(tamperedSig).not.toBe(sigPart);
    const tampered = `${h}.${p}.${tamperedSig}`;

    await expect(
      verifyGoogleIdToken(tampered, [ASYNC_ORIGIN], { fetchImpl: mockFetch })
    ).rejects.toThrow(/Invalid JWT signature/);
  });

  it('rejects a token with alg=none, wrong audience, wrong issuer, or expired exp', async () => {
    const nowSec = Math.floor(Date.now() / 1000);

    const algNone = signJwt(
      { alg: 'none', kid: 'test-key-1' },
      { iss: 'https://accounts.google.com', aud: ASYNC_ORIGIN, exp: nowSec + 300 }
    );
    await expect(
      verifyGoogleIdToken(algNone, [ASYNC_ORIGIN], { fetchImpl: mockFetch })
    ).rejects.toThrow(/Unsupported JWT alg/);

    const wrongAud = signJwt(
      { alg: 'RS256', kid: 'test-key-1' },
      { iss: 'https://accounts.google.com', aud: 'https://other.run.app', exp: nowSec + 300 }
    );
    await expect(
      verifyGoogleIdToken(wrongAud, [ASYNC_ORIGIN], { fetchImpl: mockFetch })
    ).rejects.toThrow(/audience/);

    const wrongIss = signJwt(
      { alg: 'RS256', kid: 'test-key-1' },
      { iss: 'https://evil.example.com', aud: ASYNC_ORIGIN, exp: nowSec + 300 }
    );
    await expect(
      verifyGoogleIdToken(wrongIss, [ASYNC_ORIGIN], { fetchImpl: mockFetch })
    ).rejects.toThrow(/Invalid issuer/);

    const expired = signJwt(
      { alg: 'RS256', kid: 'test-key-1' },
      { iss: 'https://accounts.google.com', aud: ASYNC_ORIGIN, exp: nowSec - 600 }
    );
    await expect(
      verifyGoogleIdToken(expired, [ASYNC_ORIGIN], { fetchImpl: mockFetch })
    ).rejects.toThrow(/Token expired/);
  });
});

describe('helper functions', () => {
  it('detects production from NODE_ENV or K_SERVICE', () => {
    expect(isProductionRuntime({ NODE_ENV: 'production' })).toBe(true);
    expect(isProductionRuntime({ K_SERVICE: 'ferni-async' })).toBe(true);
    expect(isProductionRuntime({ NODE_ENV: 'development' })).toBe(false);
  });

  it('resolves allowedAsyncInvokers from env override or default scheduler SA', () => {
    expect(allowedAsyncInvokers({ GCP_PROJECT_ID: 'johnb-2025' })).toEqual([SCHEDULER_EMAIL]);
    expect(
      allowedAsyncInvokers({ ASYNC_INVOKER_EMAILS: ' PubSub@proj.iam , Scheduler@proj.iam ' })
    ).toEqual(['pubsub@proj.iam', 'scheduler@proj.iam']);
  });
});
