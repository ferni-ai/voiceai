/**
 * Admin auth & query validation tests for:
 * - GET /api/observability/slo-burn
 * - GET /api/observability/trace-waterfall?windowMinutes=60
 *
 * Drives real HTTP and real auth-middleware (401 unauthenticated, 403 signed-in
 * non-admin, 200 admin) with zero PII in responses.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.API_KEYS = 'test-member-key';
  process.env.ADMIN_API_KEYS = 'test-admin-key';
});

const evaluateFleetSloBurnMock = vi.fn();
const getTraceWaterfallMock = vi.fn();

vi.mock('../../services/sre/burn-rate-service.js', () => ({
  evaluateFleetSloBurn: (...args: unknown[]) => evaluateFleetSloBurnMock(...args),
  getTraceWaterfall: (...args: unknown[]) => getTraceWaterfallMock(...args),
}));

const { handleObservabilityRoutes } = await import('../observability-routes.js');

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://local');
    void handleObservabilityRoutes(req, res, pathname);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((resolve) => {
    server.close(resolve);
  });
  delete process.env.API_KEYS;
  delete process.env.ADMIN_API_KEYS;
});

beforeEach(() => {
  evaluateFleetSloBurnMock.mockReset();
  getTraceWaterfallMock.mockReset();
  evaluateFleetSloBurnMock.mockResolvedValue({
    enabled: false,
    status: 'disabled',
    catalogVersion: 1,
    highestSeverity: null,
    slos: [],
    breaches: [],
    unavailableSlos: [],
    escalations: [],
    evaluatedAtIso: '2026-12-10T19:00:00.000Z',
  });
  getTraceWaterfallMock.mockResolvedValue({
    status: 'ok',
    windowMinutes: 60,
    sampleCount: 100,
    hops: [{ hop: 'glass_to_glass', p50Ms: 700, p95Ms: 1200, p99Ms: 1800 }],
    reason: null,
    collectedAtIso: '2026-12-10T19:00:00.000Z',
  });
});

const get = async (path: string, key?: string) =>
  fetch(`${base}${path}`, { headers: key ? { 'X-API-Key': key } : {} });

describe('SRE observability routes require admin auth', () => {
  it('enforces 401 unauthenticated and 403 non-admin on /api/observability/slo-burn', async () => {
    expect((await get('/api/observability/slo-burn')).status).toBe(401);
    expect((await get('/api/observability/slo-burn', 'test-member-key')).status).toBe(403);
    expect(evaluateFleetSloBurnMock).not.toHaveBeenCalled();

    const adminRes = await get('/api/observability/slo-burn', 'test-admin-key');
    expect(adminRes.status).toBe(200);
    const body = await adminRes.json();
    expect(body).toMatchObject({ status: 'disabled', catalogVersion: 1 });
    expect(evaluateFleetSloBurnMock).toHaveBeenCalledWith({ notify: false });
  });

  it('enforces 401 unauthenticated and 403 non-admin on /api/observability/trace-waterfall', async () => {
    expect((await get('/api/observability/trace-waterfall?windowMinutes=60')).status).toBe(401);
    expect(
      (await get('/api/observability/trace-waterfall?windowMinutes=60', 'test-member-key')).status
    ).toBe(403);
    expect(getTraceWaterfallMock).not.toHaveBeenCalled();

    const adminRes = await get(
      '/api/observability/trace-waterfall?windowMinutes=60',
      'test-admin-key'
    );
    expect(adminRes.status).toBe(200);
    const body = await adminRes.json();
    expect(body).toMatchObject({ status: 'ok', windowMinutes: 60, sampleCount: 100 });
    expect(getTraceWaterfallMock).toHaveBeenCalledWith({ windowMinutes: 60 });
  });

  it('validates bounded windowMinutes (1..1440, default 60) on trace-waterfall', async () => {
    const defaultRes = await get('/api/observability/trace-waterfall', 'test-admin-key');
    expect(defaultRes.status).toBe(200);
    expect(getTraceWaterfallMock).toHaveBeenLastCalledWith({ windowMinutes: 60 });

    const minRes = await get(
      '/api/observability/trace-waterfall?windowMinutes=1',
      'test-admin-key'
    );
    expect(minRes.status).toBe(200);
    expect(getTraceWaterfallMock).toHaveBeenLastCalledWith({ windowMinutes: 1 });

    const maxRes = await get(
      '/api/observability/trace-waterfall?windowMinutes=1440',
      'test-admin-key'
    );
    expect(maxRes.status).toBe(200);
    expect(getTraceWaterfallMock).toHaveBeenLastCalledWith({ windowMinutes: 1440 });

    const badResponses = await Promise.all(
      ['0', '-5', '1441', 'abc', '60.5'].map(async (invalid) =>
        get(`/api/observability/trace-waterfall?windowMinutes=${invalid}`, 'test-admin-key')
      )
    );
    for (const badRes of badResponses) {
      expect(badRes.status).toBe(400);
    }
  });
});
