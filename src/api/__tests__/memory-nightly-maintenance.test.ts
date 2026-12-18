import { describe, it, expect, vi, beforeEach } from 'vitest';
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';

const mockRunMaintenance = vi.fn();
vi.mock('../../services/unified-memory-service.js', () => ({
  getUnifiedMemoryService: vi.fn(() => ({
    runMaintenance: mockRunMaintenance,
  })),
}));

const mockVerifySchedulerRequest = vi.fn();
vi.mock('../scheduled-jobs/scheduler-auth.js', () => ({
  verifySchedulerRequest: (...args: unknown[]) => mockVerifySchedulerRequest(...args),
}));

const mockRequireAuth = vi.fn();
vi.mock('../auth-middleware.js', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

const mockGetFirestoreDb = vi.fn();
vi.mock('../../utils/firestore-utils.js', () => ({
  getFirestoreDb: () => mockGetFirestoreDb(),
}));

const mockParseBody = vi.fn();
vi.mock('../helpers.js', async () => {
  const actual = await vi.importActual<typeof import('../helpers.js')>('../helpers.js');
  return {
    ...actual,
    handleCorsPreflightIfNeeded: vi.fn(() => false),
    parseBody: (...args: unknown[]) => mockParseBody(...args),
  };
});

function makeReq(headers: Record<string, string> = {}): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage;
  req.method = 'POST';
  req.url = '/api/memory/maintenance';
  req.headers = headers;
  return req;
}

function makeRes(): ServerResponse & { _status: number; _json: () => Record<string, unknown> } {
  const res = {
    _status: 200,
    _data: '',
    setHeader: vi.fn(),
    writeHead(status: number) {
      this._status = status;
      return this;
    },
    end(data?: string) {
      this._data = data ?? '';
      return this;
    },
    _json() {
      return JSON.parse(this._data || '{}') as Record<string, unknown>;
    },
  };
  return res as unknown as ServerResponse & {
    _status: number;
    _json: () => Record<string, unknown>;
  };
}

function makeFakeDb(userIds: string[]) {
  const limitSpy = vi.fn(() => ({
    get: vi.fn(async () => ({
      docs: userIds.map((id) => ({ id })),
    })),
  }));
  return {
    limitSpy,
    db: {
      collection: vi.fn(() => ({
        limit: limitSpy,
      })),
    },
  };
}

describe('POST /api/memory/maintenance (AD-13 scheduler OIDC & batch mode)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifySchedulerRequest.mockResolvedValue({ ok: false, reason: 'missing bearer token' });
    mockRequireAuth.mockImplementation(async (_req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return null;
    });
    mockRunMaintenance.mockResolvedValue({
      consolidation: { consolidated: [], memoriesProcessed: 5, groupsFound: 1, durationMs: 10 },
      decay: { memoriesDecayed: 3, memoriesArchived: 1, memoriesProtected: 2 },
      graphLinks: 4,
    });
    mockParseBody.mockResolvedValue({ dryRun: false });
  });

  it('rejects spoofed X-CloudScheduler header without valid OIDC token (401)', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    const req = makeReq({ 'x-cloudscheduler': 'true' });
    const res = makeRes();

    await handleMemoryRoutes(req, res, '/api/memory/maintenance');

    expect(mockVerifySchedulerRequest).toHaveBeenCalledWith(req, '/api/memory/maintenance');
    expect(res._status).toBe(401);
    expect(mockRunMaintenance).not.toHaveBeenCalled();
  });

  it('rejects authenticated non-admin caller with 403', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    mockRequireAuth.mockResolvedValue({ userId: 'u1', isAdmin: false });
    const res = makeRes();

    await handleMemoryRoutes(makeReq(), res, '/api/memory/maintenance');

    expect(res._status).toBe(403);
    expect(mockRunMaintenance).not.toHaveBeenCalled();
  });

  it('executes batch maintenance across bogle_users for verified Cloud Scheduler OIDC caller', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    mockVerifySchedulerRequest.mockResolvedValue({
      ok: true,
      caller: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com',
    });
    const { db, limitSpy } = makeFakeDb(['user-a', 'user-b']);
    mockGetFirestoreDb.mockReturnValue(db);
    mockParseBody.mockResolvedValue({ dryRun: false });

    const res = makeRes();
    await handleMemoryRoutes(
      makeReq({ authorization: 'Bearer valid-oidc-token' }),
      res,
      '/api/memory/maintenance'
    );

    expect(mockRequireAuth).not.toHaveBeenCalled();
    expect(limitSpy).toHaveBeenCalledWith(50);
    expect(mockRunMaintenance).toHaveBeenCalledTimes(2);
    expect(mockRunMaintenance).toHaveBeenNthCalledWith(1, 'user-a');
    expect(mockRunMaintenance).toHaveBeenNthCalledWith(2, 'user-b');
    expect(res._status).toBe(200);
    expect(res._json()).toEqual({
      success: true,
      mode: 'batch',
      dryRun: false,
      usersFound: 2,
      usersProcessed: 2,
      usersFailed: 0,
      totals: { memoriesDecayed: 6, memoriesArchived: 2, graphLinks: 8 },
    });
  });

  it('supports dryRun in batch mode without calling runMaintenance', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    mockVerifySchedulerRequest.mockResolvedValue({
      ok: true,
      caller: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com',
    });
    const { db, limitSpy } = makeFakeDb(['user-a', 'user-b', 'user-c']);
    mockGetFirestoreDb.mockReturnValue(db);
    mockParseBody.mockResolvedValue({ dryRun: true, maxUsers: 500 });

    const res = makeRes();
    await handleMemoryRoutes(makeReq(), res, '/api/memory/maintenance');

    expect(limitSpy).toHaveBeenCalledWith(200); // clamped to MAX_MAINTENANCE_BATCH_LIMIT
    expect(mockRunMaintenance).not.toHaveBeenCalled();
    expect(res._status).toBe(200);
    expect(res._json()).toEqual({
      success: true,
      mode: 'batch',
      dryRun: true,
      usersFound: 3,
      usersProcessed: 0,
      usersFailed: 0,
    });
  });

  it('isolates per-user failures during batch mode and returns 500 if all fail', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    mockVerifySchedulerRequest.mockResolvedValue({
      ok: true,
      caller: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com',
    });
    const { db } = makeFakeDb(['user-ok', 'user-bad']);
    mockGetFirestoreDb.mockReturnValue(db);

    // Partial failure -> 200 with success: false
    mockRunMaintenance
      .mockResolvedValueOnce({
        consolidation: { consolidated: [], memoriesProcessed: 1, groupsFound: 0, durationMs: 1 },
        decay: { memoriesDecayed: 1, memoriesArchived: 0, memoriesProtected: 0 },
        graphLinks: 2,
      })
      .mockRejectedValueOnce(new Error('transient error'));

    const partialRes = makeRes();
    await handleMemoryRoutes(makeReq(), partialRes, '/api/memory/maintenance');
    expect(partialRes._status).toBe(200);
    expect(partialRes._json()).toMatchObject({
      success: false,
      usersProcessed: 1,
      usersFailed: 1,
    });

    // Total failure -> 500
    mockRunMaintenance.mockRejectedValue(new Error('firestore down'));
    const allFailRes = makeRes();
    await handleMemoryRoutes(makeReq(), allFailRes, '/api/memory/maintenance');
    expect(allFailRes._status).toBe(500);
    expect(allFailRes._json()).toMatchObject({
      success: false,
      usersProcessed: 0,
      usersFailed: 2,
    });
  });

  it('preserves single-user admin mode when userId is provided', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    mockRequireAuth.mockResolvedValue({ userId: 'admin-1', isAdmin: true });
    mockParseBody.mockResolvedValue({ userId: 'target-user' });

    const res = makeRes();
    await handleMemoryRoutes(makeReq(), res, '/api/memory/maintenance');

    expect(mockRunMaintenance).toHaveBeenCalledTimes(1);
    expect(mockRunMaintenance).toHaveBeenCalledWith('target-user');
    expect(res._status).toBe(200);
    expect(res._json()).toMatchObject({ success: true, userId: 'target-user' });
  });

  it('returns 503 when Firestore is unavailable in batch mode', async () => {
    const { handleMemoryRoutes } = await import('../memory-routes.js');
    mockVerifySchedulerRequest.mockResolvedValue({
      ok: true,
      caller: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com',
    });
    mockGetFirestoreDb.mockReturnValue(null);

    const res = makeRes();
    await handleMemoryRoutes(makeReq(), res, '/api/memory/maintenance');

    expect(res._status).toBe(503);
  });
});
