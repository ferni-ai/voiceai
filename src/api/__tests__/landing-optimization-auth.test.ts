/**
 * Landing optimization scheduled job routes (/api/landing/optimization/jobs/*)
 * execute LLM-backed checks and reports. They previously trusted the spoofable
 * `X-CloudScheduler` header; now they require Cloud Scheduler's verified OIDC
 * token (via verifySchedulerRequest) or a valid admin key.
 */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const dailyOptimizationCheck = vi.fn(async () => ({ alerts: [], recommendations: [] }));
const weeklyOptimizationReport = vi.fn(async () => ({ id: 'report-weekly-1' }));
const verifySchedulerRequest = vi.fn(
  async (req: { headers: Record<string, string | string[] | undefined> }, _path: string) =>
    req.headers.authorization === 'Bearer valid-scheduler-oidc'
      ? ({ ok: true, caller: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com' } as const)
      : ({ ok: false, reason: 'missing bearer token' } as const)
);

vi.mock('../../services/landing-intelligence/optimization-agent.js', () => ({
  collectLandingMetrics: vi.fn(async () => ({})),
  dailyOptimizationCheck,
  generateOptimizationReport: vi.fn(async () => ({ id: 'report-1' })),
  runAutomatedOptimization: vi.fn(async () => ({ success: true })),
  weeklyOptimizationReport,
}));

vi.mock('../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: vi.fn(),
}));

vi.mock('../../services/experiments/index.js', () => ({
  createWebExperiment: vi.fn(),
  startWebExperiment: vi.fn(),
}));

vi.mock('../scheduled-jobs/scheduler-auth.js', () => ({
  verifySchedulerRequest,
}));

const { handleLandingOptimizationRoutes } = await import('../landing-optimization.routes.js');

let server: Server;
let base = '';
const originalEnv = { ...process.env };

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleLandingOptimizationRoutes(req, res, url.pathname);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(
  () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
    })
);

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NODE_ENV = 'production';
  process.env.ADMIN_KEY = 'super-secret-admin-key';
});

afterEach(() => {
  process.env.NODE_ENV = originalEnv.NODE_ENV;
  if (originalEnv.ADMIN_KEY === undefined) {
    delete process.env.ADMIN_KEY;
  } else {
    process.env.ADMIN_KEY = originalEnv.ADMIN_KEY;
  }
});

const postJob = (job: 'daily' | 'weekly', headers: Record<string, string> = {}) =>
  fetch(`${base}/api/landing/optimization/jobs/${job}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: '{}',
  });

describe('landing optimization scheduled job authentication', () => {
  it.each(['daily', 'weekly'] as const)(
    'rejects spoofed X-CloudScheduler: true on /jobs/%s with 401',
    async (job) => {
      const res = await postJob(job, { 'x-cloudscheduler': 'true' });

      expect(res.status).toBe(401);
      expect(verifySchedulerRequest).toHaveBeenCalledWith(
        expect.anything(),
        `/api/landing/optimization/jobs/${job}`
      );
      expect(dailyOptimizationCheck).not.toHaveBeenCalled();
      expect(weeklyOptimizationReport).not.toHaveBeenCalled();
    }
  );

  it.each(['daily', 'weekly'] as const)(
    'rejects spoofed X-CloudScheduler: 1 with invalid bearer token on /jobs/%s with 401',
    async (job) => {
      const res = await postJob(job, {
        'x-cloudscheduler': '1',
        authorization: 'Bearer forged-token',
      });

      expect(res.status).toBe(401);
      expect(dailyOptimizationCheck).not.toHaveBeenCalled();
      expect(weeklyOptimizationReport).not.toHaveBeenCalled();
    }
  );

  it('rejects dev-mode X-Admin-Key in production', async () => {
    const res = await postJob('daily', { 'x-admin-key': 'dev-mode' });

    expect(res.status).toBe(401);
    expect(dailyOptimizationCheck).not.toHaveBeenCalled();
  });

  it('rejects wrong X-Admin-Key even when paired with spoofed X-CloudScheduler', async () => {
    const res = await postJob('weekly', {
      'x-admin-key': 'wrong-key',
      'x-cloudscheduler': 'true',
    });

    expect(res.status).toBe(401);
    expect(weeklyOptimizationReport).not.toHaveBeenCalled();
  });

  it('allows /jobs/daily with a verified Cloud Scheduler OIDC bearer token', async () => {
    const res = await postJob('daily', { authorization: 'Bearer valid-scheduler-oidc' });
    const body = (await res.json()) as { success?: boolean; job?: string };

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true, job: 'daily' });
    expect(verifySchedulerRequest).toHaveBeenCalledWith(
      expect.anything(),
      '/api/landing/optimization/jobs/daily'
    );
    expect(dailyOptimizationCheck).toHaveBeenCalledTimes(1);
  });

  it('allows /jobs/weekly with a verified Cloud Scheduler OIDC bearer token', async () => {
    const res = await postJob('weekly', { authorization: 'Bearer valid-scheduler-oidc' });
    const body = (await res.json()) as { success?: boolean; job?: string; reportId?: string };

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true, job: 'weekly', reportId: 'report-weekly-1' });
    expect(verifySchedulerRequest).toHaveBeenCalledWith(
      expect.anything(),
      '/api/landing/optimization/jobs/weekly'
    );
    expect(weeklyOptimizationReport).toHaveBeenCalledTimes(1);
  });

  it('allows /jobs/daily for an authenticated admin operator via X-Admin-Key', async () => {
    const res = await postJob('daily', { 'x-admin-key': 'super-secret-admin-key' });
    const body = (await res.json()) as { success?: boolean; job?: string };

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true, job: 'daily' });
    expect(dailyOptimizationCheck).toHaveBeenCalledTimes(1);
    expect(verifySchedulerRequest).not.toHaveBeenCalled();
  });

  it('allows /jobs/weekly for an authenticated admin operator via X-Admin-Key', async () => {
    const res = await postJob('weekly', { 'x-admin-key': 'super-secret-admin-key' });
    const body = (await res.json()) as { success?: boolean; job?: string; reportId?: string };

    expect(res.status).toBe(200);
    expect(body).toEqual({ success: true, job: 'weekly', reportId: 'report-weekly-1' });
    expect(weeklyOptimizationReport).toHaveBeenCalledTimes(1);
    expect(verifySchedulerRequest).not.toHaveBeenCalled();
  });

  it('allows dev-mode X-Admin-Key only when NODE_ENV is development', async () => {
    process.env.NODE_ENV = 'development';
    const res = await postJob('daily', { 'x-admin-key': 'dev-mode' });

    expect(res.status).toBe(200);
    expect(dailyOptimizationCheck).toHaveBeenCalledTimes(1);
  });
});
