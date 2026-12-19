/**
 * Intelligence Worker HTTP auth, production guard, and unimplemented handler tests.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createApp,
  isProductionRuntime,
  resetGoogleJwksCache,
  type IdTokenVerifier,
  type IntelligenceServerDependencies,
} from '../server.js';
import type { IntelligenceEventType, WorkerConfig } from '../types.js';

const SCHEDULER_EMAIL = 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com';
const WORKER_ORIGIN = 'https://ferni-intelligence-worker-bmopaivmsq-uc.a.run.app';
const JSON_HEADERS = { 'content-type': 'application/json' };

interface TestHarness {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startServer(
  overrides: {
    env?: Record<string, string | undefined>;
    verify?: IdTokenVerifier;
    config?: WorkerConfig;
  } = {}
): Promise<TestHarness> {
  const defaultVerify: IdTokenVerifier = async (token, audiences) => {
    if (token === 'valid-oidc') {
      return { email: SCHEDULER_EMAIL, email_verified: true, aud: audiences[0] };
    }
    if (token === 'untrusted-oidc') {
      return { email: 'attacker@example.com', email_verified: true, aud: audiences[0] };
    }
    throw new Error('Invalid token');
  };

  const stubConfig: WorkerConfig = overrides.config ?? {
    db: {} as unknown as WorkerConfig['db'],
    projectId: 'johnb-2025',
    dryRun: true,
  };

  const deps: IntelligenceServerDependencies = {
    env: overrides.env ?? {
      NODE_ENV: 'production',
      GCP_PROJECT_ID: 'johnb-2025',
      INTELLIGENCE_WORKER_ORIGINS: WORKER_ORIGIN,
      ADMIN_API_KEYS: 'secret-admin-key',
    },
    verify: overrides.verify ?? defaultVerify,
    config: stubConfig,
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
  };
}

function makePubSubEvent(type: IntelligenceEventType, eventId = 'evt-1'): string {
  return JSON.stringify({
    message: {
      data: Buffer.from(
        JSON.stringify({
          eventId,
          userId: 'u1',
          sessionId: 's1',
          type,
          timestamp: new Date().toISOString(),
          payload: {},
        })
      ).toString('base64'),
    },
  });
}

describe('intelligence-worker server auth and unimplemented handlers', () => {
  let harness: TestHarness | null = null;

  afterEach(async () => {
    resetGoogleJwksCache();
    if (harness) {
      await harness.close();
      harness = null;
    }
  });

  it('keeps GET /health public while rejecting unauthenticated /metrics, /process-event, /process-batch, /test-event', async () => {
    harness = await startServer();

    const health = await fetch(`${harness.baseUrl}/health`);
    expect(health.status).toBe(200);

    const metrics = await fetch(`${harness.baseUrl}/metrics`);
    expect(metrics.status).toBe(401);

    const processEvent = await fetch(`${harness.baseUrl}/process-event`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: makePubSubEvent('outreach_extraction'),
    });
    expect(processEvent.status).toBe(401);

    const processBatch = await fetch(`${harness.baseUrl}/process-batch`, {
      method: 'POST',
      headers: JSON_HEADERS,
    });
    expect(processBatch.status).toBe(401);

    const testEvent = await fetch(`${harness.baseUrl}/test-event`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ eventId: 'e1', type: 'outreach_extraction' }),
    });
    expect(testEvent.status).toBe(401);
  });

  it('accepts valid Google OIDC and admin key on /metrics and blocks /test-event in production with 403', async () => {
    expect(isProductionRuntime({ NODE_ENV: 'production' })).toBe(true);
    expect(isProductionRuntime({ K_SERVICE: 'ferni-intelligence-worker' })).toBe(true);

    harness = await startServer();

    const oidcMetrics = await fetch(`${harness.baseUrl}/metrics`, {
      headers: { Authorization: 'Bearer valid-oidc' },
    });
    expect(oidcMetrics.status).toBe(200);

    const adminMetrics = await fetch(`${harness.baseUrl}/metrics`, {
      headers: { 'X-Admin-Key': 'secret-admin-key' },
    });
    expect(adminMetrics.status).toBe(200);

    const blockedTest = await fetch(`${harness.baseUrl}/test-event`, {
      method: 'POST',
      headers: { ...JSON_HEADERS, Authorization: 'Bearer valid-oidc' },
      body: JSON.stringify({ eventId: 'e1', type: 'pattern_detection' }),
    });
    expect(blockedTest.status).toBe(403);
  });

  it.each<IntelligenceEventType>([
    'outreach_extraction',
    'voice_identity',
    'tool_usage',
    'humanization_analytics',
    'profile_save',
    'mismatch_insight',
    'creative_you_topic',
  ])(
    'returns HTTP 501 and { success: false, implemented: false } for unimplemented %s',
    async (eventType) => {
      harness = await startServer();

      const res = await fetch(`${harness.baseUrl}/process-event`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, Authorization: 'Bearer valid-oidc' },
        body: makePubSubEvent(eventType, `evt-${eventType}`),
      });

      expect(res.status).toBe(501);
      const body = (await res.json()) as {
        success: boolean;
        implemented: boolean;
        error: string;
      };
      expect(body).toMatchObject({
        success: false,
        implemented: false,
        error: 'Handler not implemented',
      });
    }
  );

  it('marks unimplemented queued events as failed (not completed) in /process-batch', async () => {
    const updates: Array<Record<string, unknown>> = [];
    const mockDb = {
      collection: () => ({
        where: () => ({
          orderBy: () => ({
            limit: () => ({
              get: async () => ({
                size: 1,
                docs: [
                  {
                    data: () => ({
                      eventId: 'q-1',
                      userId: 'u1',
                      sessionId: 's1',
                      type: 'voice_identity',
                      timestamp: new Date().toISOString(),
                      payload: {},
                    }),
                    ref: {
                      update: vi.fn(async (data: Record<string, unknown>) => {
                        updates.push(data);
                      }),
                    },
                  },
                ],
              }),
            }),
          }),
        }),
      }),
    };

    harness = await startServer({
      config: { db: mockDb as never, projectId: 'johnb-2025', dryRun: false },
    });

    const res = await fetch(`${harness.baseUrl}/process-batch`, {
      method: 'POST',
      headers: { Authorization: 'Bearer valid-oidc' },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { processed: number; succeeded: number; failed: number };
    expect(body).toMatchObject({ processed: 1, succeeded: 0, failed: 1 });
    expect(updates[updates.length - 1]).toMatchObject({
      status: 'failed',
      implemented: false,
      error: 'Handler not implemented',
    });
  });
});
