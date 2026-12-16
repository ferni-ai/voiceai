/**
 * Track A Backend API Security & Route Regression Tests
 *
 * Covers:
 * 1. landing-intelligence POST /api/landing/generate-content auth lockdown
 * 2. worker-routes GET /api/workers/stats & /api/workers/health requireAdmin
 * 3. music routes GET /api/music/status & POST /api/music/test-itunes requireAuth
 * 4. action-routes GET /api/actions & GET /api/actions/stream
 * 5. engagement-routes passthrough for /api/analytics/health and /api/journal/prompt(s)
 * 6. dora-routes pathname matching with query strings (?window=30d)
 * 7. evalops.routes quick-check camelCase/snake_case compatibility & run-suite default persona
 * 8. v1/admin/agents PUT create-new-agent & removal of deleted persona 'jack'
 * 9. daily-progress-note-job global DONE_REPORTS=on fallback query
 */
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequireAuth = vi.fn();
const mockRequireAdmin = vi.fn();
const mockOptionalAuthAsync = vi.fn();
const mockRateLimit = vi.fn((..._args: unknown[]) => false);
const mockVerifySchedulerRequest = vi.fn();

vi.mock('../auth-middleware.js', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
  requireAdmin: (...args: unknown[]) => mockRequireAdmin(...args),
  optionalAuthAsync: (...args: unknown[]) => mockOptionalAuthAsync(...args),
  rateLimit: (...args: unknown[]) => mockRateLimit(...args),
}));

vi.mock('../scheduled-jobs/scheduler-auth.js', () => ({
  verifySchedulerRequest: (...args: unknown[]) => mockVerifySchedulerRequest(...args),
}));

const mockRunBatchGeneration = vi.fn(async () => ({ heroes: 2, totalCost: 0.05 }));
vi.mock('../../services/landing-intelligence/content-cache.js', () => ({
  runBatchGeneration: () => mockRunBatchGeneration(),
}));

const mockGetUserActions = vi.fn(async (..._args: unknown[]): Promise<unknown[]> => []);
const mockOnEvent = vi.fn(() => vi.fn());
vi.mock('../../services/action-tracker/index.js', () => ({
  getActionTracker: () => ({
    getUserActions: mockGetUserActions,
    onEvent: mockOnEvent,
  }),
}));

const mockGetEnabledAgents = vi.fn(async () => []);
const mockGetAgentOrNull = vi.fn(async (..._args: unknown[]) => null);
vi.mock('../../personas/registry/unified-registry.js', () => ({
  AgentRegistry: {
    getEnabledAgents: () => mockGetEnabledAgents(),
    getAgentOrNull: (...args: unknown[]) => mockGetAgentOrNull(...args),
  },
}));

const mockGetRuntimePersona = vi.fn(async (..._args: unknown[]): Promise<unknown> => null);
const mockRegisterPersona = vi.fn(async (p: { id: string }) => ({
  success: true,
  personaId: p.id,
  replaced: false,
  message: 'registered',
}));
vi.mock('../../personas/registry/persona-registry-impl.js', () => ({
  getPersonaRegistry: () => ({
    get: (...args: unknown[]) => mockGetRuntimePersona(...args),
    register: mockRegisterPersona,
    unregister: vi.fn(async () => true),
    getStats: vi.fn(async () => ({ total: 0 })),
  }),
}));

const mockQuickHealthCheck = vi.fn((..._args: unknown[]) => ({
  score: 92,
  passed: true,
  issues: [],
}));
const mockGetScenariosForPersona = vi.fn((..._args: unknown[]) => [
  { id: 'sc-1', name: 'Warm greeting', probe: 'Hello', applicablePersonas: ['ferni'] },
]);
vi.mock('../../services/evalops/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/evalops/index.js')>();
  return {
    ...actual,
    quickHealthCheck: (...args: unknown[]) => mockQuickHealthCheck(...args),
    getScenariosForPersona: (...args: unknown[]) => mockGetScenariosForPersona(...args),
  };
});

const mockUsersWithFlag = vi.fn(async (..._args: unknown[]) => [] as string[]);
vi.mock('../../services/platform/cohort-flags.js', () => ({
  usersWithFlag: (...args: unknown[]) => mockUsersWithFlag(...args),
}));

const mockDeliverDailyProgressNote = vi.fn(async (..._args: unknown[]) => ({
  status: 'push' as const,
}));
vi.mock('../../services/owner-reports/index.js', () => ({
  deliverDailyProgressNote: (...args: unknown[]) => mockDeliverDailyProgressNote(...args),
}));

const mockOwnerReportStore = vi.fn(() => ({
  claim: vi.fn(),
  markTold: vi.fn(),
  between: vi.fn(async () => []),
}));
vi.mock('../../services/stores/owner-report-store.js', () => ({
  firestoreOwnerReportStore: () => mockOwnerReportStore(),
}));

vi.mock('../../services/outreach/owner-report-senders.js', () => ({
  defaultReportSenders: () => ({}),
  reportTextOn: () => false,
}));

const mockFirestoreUsersDocs = vi.fn(async () => ({
  docs: [] as Array<{ id: string; data: () => Record<string, unknown> }>,
}));
vi.mock('../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => ({
    collection: () => ({
      limit: () => ({
        get: () => mockFirestoreUsersDocs(),
      }),
    }),
  }),
}));

import { handleLandingIntelligenceRoutes } from '../landing-intelligence.routes.js';
import { handleWorkerRoutes } from '../worker-routes.js';
import { handleMusicRoutes } from '../../servers/api/routes/music.js';
import { handleActionRoutes } from '../action-routes.js';
import { handleEngagementRoutes } from '../engagement-routes.js';
import { handleDORARoutes } from '../dora-routes.js';
import { handleEvalOpsRoutes } from '../evalops.routes.js';
import { handleAdminAgentsRoutes } from '../v1/admin/agents.js';
import { handleDailyProgressNoteJob } from '../scheduled-jobs/daily-progress-note-job.js';

function createReq(options: {
  method?: string;
  url?: string;
  body?: unknown;
  headers?: Record<string, string>;
}): IncomingMessage & EventEmitter {
  const emitter = new EventEmitter();
  const payload =
    options.body === undefined
      ? ''
      : typeof options.body === 'string'
        ? options.body
        : JSON.stringify(options.body);

  const req = Object.assign(emitter, {
    method: options.method ?? 'GET',
    url: options.url ?? '/',
    headers: { host: 'localhost:3002', ...(options.headers ?? {}) },
    socket: { remoteAddress: '127.0.0.1' },
  }) as unknown as IncomingMessage & EventEmitter;

  const origOn = emitter.on.bind(emitter);
  emitter.on = ((event: string, listener: (...args: unknown[]) => void) => {
    origOn(event, listener);
    if (event === 'data' && payload) {
      setTimeout(() => emitter.emit('data', Buffer.from(payload)), 0);
    }
    if (event === 'end') {
      setTimeout(() => emitter.emit('end'), 1);
    }
    return emitter;
  }) as typeof emitter.on;

  return req;
}

function createRes() {
  let status = 200;
  let headers: Record<string, string> = {};
  const chunks: string[] = [];

  const res = {
    writeHead: vi.fn((code: number, hdrs?: Record<string, string>) => {
      status = code;
      if (hdrs) headers = { ...headers, ...hdrs };
      return res;
    }),
    setHeader: vi.fn((k: string, v: string) => {
      headers[k] = v;
    }),
    write: vi.fn((chunk: string) => {
      chunks.push(chunk);
      return true;
    }),
    end: vi.fn((chunk?: string) => {
      if (chunk) chunks.push(chunk);
    }),
  } as unknown as ServerResponse;

  return {
    res,
    getStatus: () => status,
    getHeaders: () => headers,
    getBody: () => chunks.join(''),
    getJson: <T = Record<string, unknown>>() => JSON.parse(chunks.join('') || '{}') as T,
  };
}

function rejectWith(code: number) {
  return async (_req: IncomingMessage, res: ServerResponse) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: code === 401 ? 'Unauthorized' : 'Forbidden' }));
    return null;
  };
}

describe('Track A backend API security and route fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T18:00:00Z'));
    delete process.env.DONE_REPORTS;
    mockVerifySchedulerRequest.mockResolvedValue({ ok: false, reason: 'missing bearer token' });
    mockRequireAuth.mockResolvedValue({
      userId: 'user-1',
      isAdmin: false,
      isDevMode: false,
      authMethod: 'firebase',
    });
    mockRequireAdmin.mockResolvedValue({
      userId: 'admin-1',
      isAdmin: true,
      isDevMode: false,
      authMethod: 'firebase',
    });
    mockOptionalAuthAsync.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('POST /api/landing/generate-content auth lockdown', () => {
    it('rejects unauthenticated requests with 401 and never runs batch generation', async () => {
      mockRequireAdmin.mockImplementationOnce(rejectWith(401));
      const req = createReq({ method: 'POST', url: '/api/landing/generate-content', body: {} });
      const r = createRes();

      const handled = await handleLandingIntelligenceRoutes(
        req,
        r.res,
        '/api/landing/generate-content'
      );

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(401);
      expect(mockRunBatchGeneration).not.toHaveBeenCalled();
    });

    it('allows verified Cloud Scheduler OIDC caller without admin fallback', async () => {
      mockVerifySchedulerRequest.mockResolvedValueOnce({
        ok: true,
        caller: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com',
      });
      const req = createReq({ method: 'POST', url: '/api/landing/generate-content', body: {} });
      const r = createRes();

      const handled = await handleLandingIntelligenceRoutes(
        req,
        r.res,
        '/api/landing/generate-content'
      );

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      expect(mockRequireAdmin).not.toHaveBeenCalled();
      expect(mockRunBatchGeneration).toHaveBeenCalledOnce();
    });

    it('allows verified admin caller when not from Cloud Scheduler', async () => {
      const req = createReq({ method: 'POST', url: '/api/landing/generate-content', body: {} });
      const r = createRes();

      const handled = await handleLandingIntelligenceRoutes(
        req,
        r.res,
        '/api/landing/generate-content'
      );

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      expect(mockRequireAdmin).toHaveBeenCalledOnce();
      expect(mockRunBatchGeneration).toHaveBeenCalledOnce();
    });
  });

  describe('worker-routes admin enforcement', () => {
    it('rejects unauthenticated GET /api/workers/stats with 401', async () => {
      mockRequireAdmin.mockImplementationOnce(rejectWith(401));
      const req = createReq({ method: 'GET', url: '/api/workers/stats' });
      const r = createRes();

      const handled = await handleWorkerRoutes(req, r.res, '/api/workers/stats');
      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(401);
    });

    it('rejects non-admin GET /api/workers/health with 403', async () => {
      mockRequireAdmin.mockImplementationOnce(rejectWith(403));
      const req = createReq({ method: 'GET', url: '/api/workers/health' });
      const r = createRes();

      const handled = await handleWorkerRoutes(req, r.res, '/api/workers/health');
      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(403);
    });
  });

  describe('music routes auth enforcement', () => {
    it('rejects unauthenticated GET /api/music/status with 401', async () => {
      mockRequireAuth.mockImplementationOnce(rejectWith(401));
      const req = createReq({ method: 'GET', url: '/api/music/status' });
      const r = createRes();

      const handled = await handleMusicRoutes(req, r.res, '/api/music/status');
      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(401);
    });

    it('rejects unauthenticated POST /api/music/test-itunes with 401', async () => {
      mockRequireAuth.mockImplementationOnce(rejectWith(401));
      const req = createReq({ method: 'POST', url: '/api/music/test-itunes' });
      const r = createRes();

      const handled = await handleMusicRoutes(req, r.res, '/api/music/test-itunes');
      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(401);
    });
  });

  describe('action-routes GET /api/actions and GET /api/actions/stream', () => {
    it('serves GET /api/actions?limit=25 for verified user', async () => {
      mockGetUserActions.mockResolvedValueOnce([
        {
          id: 'act_1',
          userId: 'user-1',
          type: 'reminder',
          status: 'completed',
          request: { description: 'Call Mom', requestedAt: new Date() },
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ]);
      const req = createReq({ method: 'GET', url: '/api/actions?limit=25' });
      const r = createRes();

      const handled = await handleActionRoutes(req, r.res, '/api/actions');

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      expect(mockGetUserActions).toHaveBeenCalledWith('user-1', { limit: 25 });
      expect(r.getJson<{ count: number; actions: unknown[] }>().count).toBe(1);
    });

    it('serves GET /api/actions/stream with SSE headers and cleans up on close', async () => {
      const unsubscribe = vi.fn();
      mockOnEvent.mockReturnValueOnce(unsubscribe);
      const req = createReq({ method: 'GET', url: '/api/actions/stream' });
      const r = createRes();

      const handled = await handleActionRoutes(req, r.res, '/api/actions/stream');

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      expect(r.getHeaders()['Content-Type']).toBe('text/event-stream');
      expect(r.getBody()).toContain('event: connected');

      req.emit('close');
      expect(unsubscribe).toHaveBeenCalledOnce();
    });
  });

  describe('engagement-routes passthrough ordering', () => {
    it.each([
      { method: 'GET', path: '/api/analytics/health' },
      { method: 'POST', path: '/api/journal/prompt' },
      { method: 'POST', path: '/api/journal/prompts' },
    ])('passes $method $path through without premature 401', async ({ method, path }) => {
      const req = createReq({ method, url: path });
      const r = createRes();

      const handled = await handleEngagementRoutes(
        req,
        r.res,
        path,
        new URL(path, 'http://localhost:3002')
      );

      expect(handled).toBe(false);
      expect(r.getBody()).toBe('');
    });
  });

  describe('dora-routes pathname query parameter handling', () => {
    it('matches GET /api/dora/metrics?window=30d instead of 404ing', async () => {
      const req = createReq({ method: 'GET', url: '/api/dora/metrics?window=30d' });
      const r = createRes();

      const handled = await handleDORARoutes(req, r.res);

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
    });
  });

  describe('evalops.routes payload compatibility', () => {
    it('accepts camelCase { text, personaId } on POST /api/evalops/quick-check', async () => {
      const req = createReq({
        method: 'POST',
        url: '/api/evalops/quick-check',
        body: { text: 'You are doing great!', personaId: 'ferni' },
      });
      const r = createRes();

      const handled = await handleEvalOpsRoutes(
        req,
        r.res,
        '/api/evalops/quick-check',
        new URL('/api/evalops/quick-check', 'http://localhost:3002')
      );

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      expect(mockQuickHealthCheck).toHaveBeenCalledWith('You are doing great!', 'ferni');
    });

    it('defaults persona_id to ferni on POST /api/evalops/run-suite with empty body', async () => {
      const req = createReq({
        method: 'POST',
        url: '/api/evalops/run-suite',
        body: {},
      });
      const r = createRes();

      const handled = await handleEvalOpsRoutes(
        req,
        r.res,
        '/api/evalops/run-suite',
        new URL('/api/evalops/run-suite', 'http://localhost:3002')
      );

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      expect(r.getJson<{ persona_id: string; dry_run: boolean }>()).toMatchObject({
        persona_id: 'ferni',
        dry_run: true,
      });
    });
  });

  describe('v1/admin/agents PUT create & fallback roster', () => {
    it('creates a new runtime agent on PUT when agent does not yet exist', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agents-test-'));
      const cwdSpy = vi.spyOn(process, 'cwd').mockReturnValue(tmpDir);
      try {
        mockGetAgentOrNull.mockResolvedValueOnce(null);
        const req = createReq({
          method: 'PUT',
          url: '/api/v1/admin/agents/new-coach',
          body: { name: 'New Coach' },
        });
        const r = createRes();

        const handled = await handleAdminAgentsRoutes(
          req,
          r.res,
          '/api/v1/admin/agents/new-coach',
          new URL('/api/v1/admin/agents/new-coach', 'http://localhost:3002')
        );

        expect(handled).toBe(true);
        expect(r.getStatus()).toBe(201);
        expect(mockRegisterPersona).toHaveBeenCalledWith(
          expect.objectContaining({
            id: 'new-coach',
            name: 'New Coach',
            description: 'New Coach',
          }),
          expect.objectContaining({ source: 'runtime' })
        );
        expect(r.getJson<{ created: boolean }>().created).toBe(true);

        // Runtime-registered agent should be readable on GET and idempotently updatable on PUT
        mockGetAgentOrNull.mockResolvedValue(null);
        mockGetRuntimePersona.mockResolvedValue({ id: 'new-coach', name: 'New Coach' });

        const getRes = createRes();
        await handleAdminAgentsRoutes(
          createReq({ method: 'GET', url: '/api/v1/admin/agents/new-coach' }),
          getRes.res,
          '/api/v1/admin/agents/new-coach',
          new URL('/api/v1/admin/agents/new-coach', 'http://localhost:3002')
        );
        expect(getRes.getStatus()).toBe(200);
        expect(getRes.getJson<{ agent: { id: string } }>().agent.id).toBe('new-coach');

        const put2Res = createRes();
        await handleAdminAgentsRoutes(
          createReq({
            method: 'PUT',
            url: '/api/v1/admin/agents/new-coach',
            body: { subtitle: 'Updated Coach' },
          }),
          put2Res.res,
          '/api/v1/admin/agents/new-coach',
          new URL('/api/v1/admin/agents/new-coach', 'http://localhost:3002')
        );
        expect(put2Res.getStatus()).toBe(200);
        expect(put2Res.getJson<{ created: boolean }>().created).toBe(false);
      } finally {
        cwdSpy.mockRestore();
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it.each(['__proto__', 'constructor', 'prototype', '123-coach', '-bad'])(
      'rejects invalid or reserved agentId %s on PUT with 400',
      async (badId) => {
        const req = createReq({
          method: 'PUT',
          url: `/api/v1/admin/agents/${badId}`,
          body: { name: 'Bad' },
        });
        const r = createRes();

        const handled = await handleAdminAgentsRoutes(
          req,
          r.res,
          `/api/v1/admin/agents/${badId}`,
          new URL(`/api/v1/admin/agents/${badId}`, 'http://localhost:3002')
        );

        expect(handled).toBe(true);
        expect(r.getStatus()).toBe(400);
        expect(mockRegisterPersona).not.toHaveBeenCalled();
      }
    );

    it('omits deleted persona jack from fallback agent list', async () => {
      mockGetEnabledAgents.mockResolvedValueOnce([]);
      const req = createReq({ method: 'GET', url: '/api/v1/admin/agents' });
      const r = createRes();

      const handled = await handleAdminAgentsRoutes(
        req,
        r.res,
        '/api/v1/admin/agents',
        new URL('/api/v1/admin/agents', 'http://localhost:3002')
      );

      expect(handled).toBe(true);
      expect(r.getStatus()).toBe(200);
      const ids = r.getJson<{ agents: Array<{ id: string }> }>().agents.map((a) => a.id);
      expect(ids).not.toContain('jack');
      expect(ids).toContain('ferni');
    });
  });

  describe('daily-progress-note-job global DONE_REPORTS=on', () => {
    it('queries opted-in active Firestore users when global flag is on and cohort list is empty', async () => {
      process.env.DONE_REPORTS = 'on';
      mockUsersWithFlag.mockResolvedValueOnce([]);
      const futureIso = new Date(Date.now() + 3_600_000).toISOString();
      mockFirestoreUsersDocs.mockResolvedValueOnce({
        docs: [
          { id: 'u-active', data: () => ({ outreachPreferences: { enabled: true } }) },
          { id: 'u-optout', data: () => ({ outreachOptOut: true }) },
          { id: 'u-disabled', data: () => ({ outreachPreferences: { enabled: false } }) },
          { id: 'u-erasing', data: () => ({ erasing: true }) },
          { id: 'u-crisis-flag', data: () => ({ activeCrisis: true }) },
          { id: 'u-crisis-state', data: () => ({ emotionalState: 'crisis' }) },
          { id: 'u-paused-top', data: () => ({ pauseUntil: futureIso }) },
          {
            id: 'u-paused-pref',
            data: () => ({ outreachPreferences: { pauseUntil: futureIso } }),
          },
          {
            id: 'u-snoozed',
            data: () => ({ outreachPreferences: { proactiveSnoozeUntil: futureIso } }),
          },
          {
            id: 'u-freq-off',
            data: () => ({ outreachPreferences: { proactiveFrequency: 'OFF' } }),
          },
          {
            id: 'u-freq-none',
            data: () => ({ outreachPreferences: { proactiveFrequency: 'None' } }),
          },
        ],
      });

      const req = createReq({ method: 'POST', url: '/api/jobs/daily-progress-note' });
      const r = createRes();

      await handleDailyProgressNoteJob(req, r.res);

      expect(r.getStatus()).toBe(200);
      expect(mockDeliverDailyProgressNote).toHaveBeenCalledTimes(1);
      expect(mockDeliverDailyProgressNote).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'u-active' }),
        expect.anything()
      );
      expect(r.getJson<{ checked: number; sent: number }>()).toMatchObject({
        checked: 1,
        sent: 1,
      });
    });
  });
});
