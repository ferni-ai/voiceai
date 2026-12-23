/**
 * #4069 honest states, server side: a value the server could not measure is
 * sent as null or as an error, never as a zero or a made-up constant.
 *
 * - Dashboard stats (DB4): when the latency/activity read fails, response time,
 *   error rate and sessions are null, not 0. When it works, the values nothing measures
 *   (error rate, conversations) are still null, not a constant 2% or sessions x10.
 * - Operations budget (OP5): with no GCP budget found, no "Ferni Monthly
 *   Budget, limit 50" is invented.
 * - Analytics summary (BM2): without Firestore the summary is a 503, not
 *   zeros read from empty in-memory maps.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../auth-middleware.js', () => ({
  rateLimit: vi.fn(() => false),
  requireAuth: vi.fn(async () => ({ userId: 'admin-1' })),
  requireAdmin: vi.fn(async () => ({ userId: 'admin-1', isAdmin: true })),
}));

const latency = vi.hoisted(() => ({ down: true }));
// Cloud Billing REST API mock: by default ADC fails, so every billing lookup falls back.
const billing = vi.hoisted(() => ({ budgets: null as unknown[] | null }));
// outbound-guard: own-refusing-mock (billing auth throws or returns a test token without network)
vi.mock('google-auth-library', () => ({
  GoogleAuth: class {
    async getClient() {
      if (billing.budgets === null) throw new Error('ADC unavailable');
      return { getAccessToken: async () => ({ token: 'test-billing-token' }) };
    }
  },
}));

vi.mock('../../services/analytics/bq-admin-reader.js', () => ({
  readConversationCountsFromBq: vi.fn(async () => null),
  readVoiceAgentOpsMetricsFromBq: async () => {
    if (latency.down) throw new Error('latency store down');
    return { latencyMs: { p50: 420, p95: 800, p99: 1200 }, turnCount: 10, canaryErrorRate: null };
  },
}));
vi.mock('../../services/admin-activity.js', () => ({
  getActivityByType: vi.fn(async () => []),
  getRecentActivity: vi.fn(async () => []),
  initializeActivityLog: vi.fn(async () => undefined),
  recordActivity: vi.fn(),
}));
vi.mock('../../services/outreach/index.js', () => ({
  calculatePeriodAnalytics: () => ({ totalOutreach: 0, responseRate: 0 }),
}));
vi.mock('../../services/analytics/better-than-human-telemetry.js', () => ({
  getBetterThanHumanTelemetry: () => ({ getSummary: () => undefined }),
}));
vi.mock('../../personas/registry/unified-registry.js', () => ({
  AgentRegistry: { getEnabledAgents: async () => [{ id: 'ferni' }] },
}));
vi.mock('../../services/evalops/automation.js', () => ({
  getEvalMetrics: () => ({ totalEvaluations: 0, averageScore: 0, flaggedResponses: 0 }),
}));
vi.mock('../../services/trust-systems/index.js', () => ({
  getTrustAggregates: () => ({ totalProfiles: 0, avgTrustScore: 0, activeRelationships: 0 }),
}));

const analytics = vi.hoisted(() => ({
  getAnalyticsSummary: vi.fn(async () => ({ uniqueUsersToday: 0 })),
  getCurrentConcurrent: vi.fn(() => 0),
  initializeAnalytics: vi.fn(async () => false),
}));
vi.mock('../../services/analytics/user-analytics.js', () => analytics);

type Handler = (
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  url: URL
) => Promise<boolean>;

async function get(handler: Handler, path: string) {
  const req = { method: 'GET', url: path, headers: { host: 'x' } } as unknown as IncomingMessage;
  const res = {
    statusCode: 200,
    body: '',
    writeHead(status: number) {
      this.statusCode = status;
      return this;
    },
    setHeader() {},
    end(data?: string) {
      this.body = data ?? '';
    },
  };
  await handler(req, res as unknown as ServerResponse, path, new URL(`http://x${path}`));
  return { status: res.statusCode, json: JSON.parse(res.body || '{}') as Record<string, unknown> };
}

beforeEach(() => vi.clearAllMocks());

describe('dashboard stats (DB4)', () => {
  it('sends null for what it could not measure, not 0', async () => {
    const { handleAdminDashboardRoutes } = await import('../v1/admin/dashboard.js');
    const { status, json } = await get(handleAdminDashboardRoutes, '/api/v1/admin/dashboard/stats');
    expect(status).toBe(200);
    expect(json.system).toMatchObject({
      responseTime: null,
      errorRate: null,
      activeSessions: null,
    });
    expect(json.conversations).toMatchObject({ today: null, thisWeek: null });
  });

  it('sends null, not a constant, for what nothing measures even when the reads work', async () => {
    latency.down = false;
    try {
      const { handleAdminDashboardRoutes } = await import('../v1/admin/dashboard.js');
      const { json } = await get(handleAdminDashboardRoutes, '/api/v1/admin/dashboard/stats');
      expect(json.system).toMatchObject({ responseTime: 420, errorRate: null, activeSessions: 0 });
      expect(json.conversations).toEqual({ today: null, thisWeek: null, trend: 'neutral' });
    } finally {
      latency.down = true;
    }
  });
});

describe('operations budget (OP5)', () => {
  it('with no budget found it invents no name or limit', async () => {
    const { handleAdminOperationsRoutes } = await import('../v1/admin/operations.js');
    const { status, json } = await get(
      handleAdminOperationsRoutes,
      '/api/v1/admin/operations/budget'
    );
    expect(status).toBe(200);
    expect(json).toMatchObject({
      name: null,
      limit: null,
      spent: null,
      percentage: null,
      alertThresholds: [],
      source: 'fallback',
    });
    expect(JSON.stringify(json)).not.toContain('Ferni Monthly Budget');
  });

  /** The budget route on a fresh module (the budget is cached for 5 minutes). */
  async function budgetFrom(budgets: unknown[]) {
    billing.budgets = budgets;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/billingInfo')) {
        return new Response(
          JSON.stringify({ billingAccountName: 'billingAccounts/000000-TEST01' }),
          {
            status: 200,
          }
        );
      }
      if (url.includes('/budgets')) {
        return new Response(JSON.stringify({ budgets: billing.budgets }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    });
    vi.resetModules();
    try {
      const { handleAdminOperationsRoutes } = await import('../v1/admin/operations.js');
      return (await get(handleAdminOperationsRoutes, '/api/v1/admin/operations/budget')).json;
    } finally {
      fetchSpy.mockRestore();
      billing.budgets = null;
      vi.resetModules();
    }
  }

  it('a real budget with no fixed amount has a null limit and its own thresholds', async () => {
    const json = await budgetFrom([
      {
        displayName: 'Ferni monthly',
        amount: { lastPeriodAmount: {} },
        thresholdRules: [{ thresholdPercent: 0.9 }],
      },
    ]);
    expect(json).toMatchObject({
      name: 'Ferni monthly',
      limit: null,
      spent: null,
      percentage: null,
      alertThresholds: [90],
      source: 'billing-api',
    });
  });

  it('a fixed budget sends its limit, and spend as not measured, not an estimate', async () => {
    const json = await budgetFrom([
      { displayName: 'Ferni monthly', amount: { specifiedAmount: { units: '120' } } },
    ]);
    expect(json).toMatchObject({ limit: 120, spent: null, percentage: null, alertThresholds: [] });
    expect(json).not.toHaveProperty('estimated');
  });
});

describe('analytics summary (BM2)', () => {
  it('without the Firestore store it answers 503 and sends no numbers', async () => {
    const { handleAnalyticsRoutes } = await import('../user-analytics-routes.js');
    const { status, json } = await get(
      (req, res, path) => handleAnalyticsRoutes(req, res, path),
      '/api/analytics/summary'
    );
    expect(status).toBe(503);
    expect(json).toEqual({ success: false, error: 'Analytics store unavailable' });
    expect(analytics.getAnalyticsSummary).not.toHaveBeenCalled();
  });
});

describe('health checks (no latency tracker)', () => {
  it('dashboard health reports each service from its config and invents no latency', async () => {
    vi.stubEnv('LIVEKIT_URL', 'wss://livekit.example.invalid');
    vi.stubEnv('GOOGLE_API_KEY', '');
    vi.stubEnv('CARTESIA_API_KEY', '');
    try {
      const { handleAdminDashboardRoutes } = await import('../v1/admin/dashboard.js');
      const { status, json } = await get(
        handleAdminDashboardRoutes,
        '/api/v1/admin/dashboard/health'
      );
      expect(status).toBe(200);
      expect(json.status).toBe('degraded');
      expect(json.services).toEqual([
        { name: 'LiveKit', status: 'healthy' },
        { name: 'Gemini', status: 'degraded' },
        { name: 'Cartesia', status: 'degraded' },
        { name: 'Firestore', status: 'healthy' },
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('diagnostics health reports each service from its config and invents no latency', async () => {
    vi.stubEnv('LIVEKIT_URL', 'wss://livekit.example.invalid');
    vi.stubEnv('GOOGLE_API_KEY', '');
    vi.stubEnv('CARTESIA_API_KEY', 'configured');
    vi.stubEnv('FIREBASE_PROJECT_ID', '');
    vi.stubEnv('GOOGLE_CLOUD_PROJECT', '');
    vi.stubEnv('REDIS_URL', '');
    try {
      const { handleAdminDiagnosticsRoutes } = await import('../v1/admin/diagnostics.js');
      const { status, json } = await get(
        handleAdminDiagnosticsRoutes,
        '/api/v1/admin/diagnostics/health'
      );
      expect(status).toBe(200);
      expect(json.status).toBe('degraded');
      const services = json.services as Array<Record<string, unknown>>;
      expect(
        services.map(({ name, status: s, details, latency }) => ({ name, s, details, latency }))
      ).toEqual([
        { name: 'LiveKit', s: 'healthy', details: 'Configured', latency: undefined },
        { name: 'Gemini', s: 'degraded', details: 'Not configured', latency: undefined },
        { name: 'Cartesia', s: 'healthy', details: 'TTS available', latency: undefined },
        { name: 'Firestore', s: 'degraded', details: 'Not configured', latency: undefined },
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
