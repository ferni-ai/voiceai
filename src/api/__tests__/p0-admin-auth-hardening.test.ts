/**
 * Security & correctness regressions for P0 Admin API & telemetry fixes:
 * - Intelligent routing control plane requires admin auth (GET + POST mutations)
 * - LLM content metrics routes require admin auth
 * - Landing optimization GET routes require admin auth
 * - Music analytics uses unified requireAdmin (ADMIN_API_KEYS/ADMIN_KEY), not unset ADMIN_API_KEY
 * - Admin flags toggle awaits async updateFlag and returns the resolved flag
 * - E2E latency tracker stores transcript length only (no raw user speech PII) and bounds active timelines
 */
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.hoisted(() => {
  process.env.API_KEYS = 'test-member-key';
  process.env.ADMIN_API_KEYS = 'test-admin-key';
  process.env.ADMIN_KEY = 'test-admin-key';
  delete process.env.ADMIN_API_KEY;
});

vi.mock('../../services/security-events.js', () => ({
  detectAnomalies: vi.fn(() => []),
  isLockedOut: vi.fn(() => ({ locked: false })),
  recordSecurityEvent: vi.fn(async () => undefined),
  recordSuccessfulAuth: vi.fn(async () => undefined),
  trackFailedAuth: vi.fn(async () => undefined),
}));

const updateFlagMock = vi.fn(async (id: string, patch: { enabled: boolean }) => ({
  id,
  enabled: patch.enabled,
  updated: true,
}));
const reloadMock = vi.fn(async () => undefined);
vi.mock('../../services/feature-flags.js', () => ({
  getFeatureFlags: () => ({
    getFlag: (id: string) => (id === 'test-flag' ? { id, enabled: false } : undefined),
    updateFlag: updateFlagMock,
    reload: reloadMock,
    getAllFlags: () => [],
  }),
  getAllFlags: () => [],
  getFlag: () => undefined,
  getFlagMetrics: () => ({}),
  initializeFeatureFlags: vi.fn(async () => undefined),
  isFeatureEnabled: () => false,
  refreshFlags: vi.fn(async () => undefined),
}));

import { handleIntelligentRoutingRoutes } from '../../servers/api/routes/intelligent-routing.js';
import { handleDORARoutes } from '../dora-routes.js';
import { handleLLMContentRoutes } from '../llm-content-routes.js';
import { handleLandingOptimizationRoutes } from '../landing-optimization.routes.js';
import { handleMusicAnalyticsRoutes } from '../music-analytics-routes.js';
import { handleAdminFlagsRoutes } from '../v1/admin/flags.js';
import { getCurrentTimeline, startTurn } from '../../agents/shared/e2e-latency-tracker.js';

let ipCounter = 1;

function makeReq(
  method: string,
  url: string,
  headers: Record<string, string> = {},
  body?: unknown
): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.url = url;
  ipCounter += 1;
  req.headers = {
    host: 'app.ferni.ai',
    'x-forwarded-for': `203.0.113.${ipCounter % 250}`,
    ...headers,
  };
  (req as unknown as { socket: { remoteAddress: string } }).socket = {
    remoteAddress: `198.51.100.${ipCounter % 250}`,
  };
  setTimeout(() => {
    if (body !== undefined) req.emit('data', JSON.stringify(body));
    req.emit('end');
  }, 0);
  return req;
}

function makeRes() {
  const captured = { status: 0, body: '' };
  const state = { headersSent: false };
  const res = Object.assign(state, {
    setHeader: vi.fn(),
    getHeader: vi.fn(),
    writeHead(status: number) {
      captured.status = status;
      state.headersSent = true;
      return res;
    },
    end(chunk?: string) {
      captured.body = chunk ?? '';
      return res;
    },
  }) as unknown as ServerResponse;
  return { res, captured };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('P0 admin auth hardening', () => {
  it('blocks unauthenticated and non-admin requests on /api/intelligent-routing/*', async () => {
    const r1 = makeRes();
    await handleIntelligentRoutingRoutes(
      makeReq('POST', '/api/intelligent-routing/ab-test/traffic', {}, { percentage: 100 }),
      r1.res,
      '/api/intelligent-routing/ab-test/traffic',
      {} as never
    );
    expect(r1.captured.status).toBe(401);

    const r2 = makeRes();
    await handleIntelligentRoutingRoutes(
      makeReq(
        'POST',
        '/api/intelligent-routing/outcome',
        { 'x-api-key': 'test-member-key' },
        { userId: 'u1', toolId: 't1', success: true }
      ),
      r2.res,
      '/api/intelligent-routing/outcome',
      {} as never
    );
    expect(r2.captured.status).toBe(403);
  });

  it('blocks unauthenticated and non-admin requests on /api/llm-content/{metrics,summary,stats}', async () => {
    for (const path of [
      '/api/llm-content/metrics',
      '/api/llm-content/summary',
      '/api/llm-content/stats',
    ]) {
      const unauth = makeRes();
      await handleLLMContentRoutes(makeReq('GET', path), unauth.res, path);
      expect(unauth.captured.status).toBe(401);

      const nonAdmin = makeRes();
      await handleLLMContentRoutes(
        makeReq('GET', path, { 'x-api-key': 'test-member-key' }),
        nonAdmin.res,
        path
      );
      expect(nonAdmin.captured.status).toBe(403);
    }
  });

  it('blocks unauthenticated and non-admin requests on /api/landing/optimization/metrics and /reports', async () => {
    for (const path of ['/api/landing/optimization/metrics', '/api/landing/optimization/reports']) {
      const unauth = makeRes();
      await handleLandingOptimizationRoutes(makeReq('GET', path), unauth.res, path);
      expect(unauth.captured.status).toBe(401);

      const nonAdmin = makeRes();
      await handleLandingOptimizationRoutes(
        makeReq('GET', path, { 'x-api-key': 'test-member-key' }),
        nonAdmin.res,
        path
      );
      expect(nonAdmin.captured.status).toBe(403);
    }
  });

  it('guards /api/admin/music-analytics with requireAdmin using ADMIN_API_KEYS', async () => {
    const unauth = makeRes();
    await handleMusicAnalyticsRoutes(
      makeReq('GET', '/api/admin/music-analytics'),
      unauth.res,
      '/api/admin/music-analytics'
    );
    expect(unauth.captured.status).toBe(401);

    const admin = makeRes();
    await handleMusicAnalyticsRoutes(
      makeReq('GET', '/api/admin/music-analytics', { 'x-api-key': 'test-admin-key' }),
      admin.res,
      '/api/admin/music-analytics'
    );
    expect(admin.captured.status).toBe(200);
  });

  it('awaits flagsService.updateFlag on POST /api/v1/admin/flags/:id/toggle', async () => {
    const { res, captured } = makeRes();
    const url = new URL('http://app.ferni.ai/api/v1/admin/flags/test-flag/toggle');
    await handleAdminFlagsRoutes(
      makeReq('POST', url.pathname, { 'x-api-key': 'test-admin-key' }),
      res,
      url.pathname,
      url
    );
    expect(captured.status).toBe(200);
    expect(updateFlagMock).toHaveBeenCalledWith('test-flag', { enabled: true });
    expect(JSON.parse(captured.body)).toEqual({
      success: true,
      flag: { id: 'test-flag', enabled: true, updated: true },
    });
  });

  it('blocks DORA query-string /webhook/ bypass attempts on GET routes', async () => {
    const r1 = makeRes();
    await handleDORARoutes(makeReq('GET', '/api/dora/deployments?x=/webhook/'), r1.res);
    expect(r1.captured.status).toBe(401);

    const r2 = makeRes();
    await handleDORARoutes(
      makeReq('GET', '/api/dora/incidents?x=/webhook/', { 'x-api-key': 'test-member-key' }),
      r2.res
    );
    expect(r2.captured.status).toBe(403);
  });

  it('stores transcript length without raw user speech PII and evicts superseded turns', () => {
    const t1 = startTurn('sess-privacy-1', 'My SSN is 123-45-6789');
    const current1 = getCurrentTimeline('sess-privacy-1');
    expect(current1?.turnId).toBe(t1);
    expect(current1?.userTranscriptChars).toBe('My SSN is 123-45-6789'.length);
    expect(JSON.stringify(current1)).not.toContain('123-45-6789');

    const t2 = startTurn('sess-privacy-1', 'second turn');
    const current2 = getCurrentTimeline('sess-privacy-1');
    expect(current2?.turnId).toBe(t2);
    expect(current2?.turnId).not.toBe(t1);
  });
});
