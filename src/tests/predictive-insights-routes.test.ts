/**
 * Predictive Insights Routes Tests
 *
 * Covers:
 * - Auth enforcement (401 when unauthenticated; never falls back to 'anonymous')
 * - Feedback persistence via Firestore
 * - Dismissal persistence to bogle_users/{userId}/dismissed_insights/{insightId}
 * - Filtering dismissed insight IDs out of /predictions and /summary
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSet = vi.fn().mockResolvedValue(undefined);
const mockDismissedGet = vi.fn().mockResolvedValue({ docs: [] });

const mockDoc = vi.fn(() => ({
  set: mockSet,
  collection: vi.fn((subName: string) => {
    if (subName === 'dismissed_insights') {
      return {
        doc: vi.fn(() => ({ set: mockSet })),
        get: mockDismissedGet,
      };
    }
    return {
      doc: vi.fn(() => ({ set: mockSet })),
    };
  }),
}));

const mockCollection = vi.fn(() => ({
  doc: mockDoc,
}));

vi.mock('firebase-admin/firestore', () => ({
  getFirestore: vi.fn(() => ({
    collection: mockCollection,
  })),
  FieldValue: {
    serverTimestamp: vi.fn(() => new Date()),
  },
}));

vi.mock('../utils/firebase-admin-app.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAdminFirestore: vi.fn(() => ({
    collection: mockCollection,
  })),
}));

vi.mock('../utils/safe-logger.js', () => ({
  getLogger: vi.fn(() => ({
    child: vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    })),
  })),
  createLogger: vi.fn(() => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  })),
}));

const mockRunPredictiveAnalysis = vi.fn();
vi.mock('../services/predictive-insights/index.js', () => ({
  runPredictiveAnalysis: (...args: unknown[]) => mockRunPredictiveAnalysis(...args),
}));

const mockRequireAuth = vi.fn();
vi.mock('../api/auth-middleware.js', () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

import { handlePredictiveInsightsRequest } from '../api/predictive-insights-routes.js';

function createMockRequest(options: {
  method?: string;
  url?: string;
  body?: string;
  headers?: Record<string, string>;
}): IncomingMessage {
  const { method = 'POST', url = '/', body = '', headers = {} } = options;

  const req = {
    method,
    url,
    headers: { host: 'localhost:3002', ...headers },
    on: vi.fn((event: string, callback: (chunk?: unknown) => void) => {
      if (event === 'data' && body) {
        setTimeout(() => callback(Buffer.from(body)), 0);
      }
      if (event === 'end') {
        setTimeout(() => callback(), 1);
      }
      return req;
    }),
    removeListener: vi.fn(() => req),
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as IncomingMessage;

  return req;
}

function createMockResponse(): {
  res: ServerResponse;
  getWrittenData: () => { status?: number; body?: string };
} {
  let status: number | undefined;
  let body = '';

  const res = {
    writeHead: vi.fn((s: number) => {
      status = s;
      return res;
    }),
    end: vi.fn((data?: string) => {
      if (data) body = data;
    }),
  } as unknown as ServerResponse;

  return { res, getWrittenData: () => ({ status, body }) };
}

describe('Predictive Insights Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDismissedGet.mockResolvedValue({ docs: [] });
    mockRunPredictiveAnalysis.mockResolvedValue([]);
    mockRequireAuth.mockResolvedValue({
      userId: 'user-abc',
      isAdmin: false,
      isDevMode: false,
      authMethod: 'firebase',
    });
  });

  it('rejects unauthenticated requests with 401 and never falls back to anonymous', async () => {
    mockRequireAuth.mockImplementationOnce(async (_req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Authentication required' }));
      return null;
    });

    const req = createMockRequest({
      method: 'GET',
      url: '/api/insights/predictions',
      headers: { 'x-user-id': 'spoofed-user' },
    });
    const { res, getWrittenData } = createMockResponse();
    const parsedUrl = new URL('/api/insights/predictions', 'http://localhost:3002');

    const handled = await handlePredictiveInsightsRequest(req, res, parsedUrl);

    expect(handled).toBe(true);
    expect(getWrittenData().status).toBe(401);
    expect(mockRunPredictiveAnalysis).not.toHaveBeenCalled();
  });

  it('should persist insight feedback via Firestore', async () => {
    const req = createMockRequest({
      method: 'POST',
      url: '/api/insights/feedback',
      body: JSON.stringify({
        insightId: 'insight-123',
        helpful: true,
        accurate: false,
        notes: 'This felt off for today',
      }),
    });
    const { res, getWrittenData } = createMockResponse();
    const parsedUrl = new URL('/api/insights/feedback', 'http://localhost:3002');

    const handled = await handlePredictiveInsightsRequest(req, res, parsedUrl);

    expect(handled).toBe(true);
    expect(mockCollection).toHaveBeenCalledWith('profiles');
    expect(mockSet).toHaveBeenCalled();

    const json = JSON.parse(getWrittenData().body || '{}') as {
      success?: boolean;
      recorded?: boolean;
    };
    expect(json.success).toBe(true);
    expect(json.recorded).toBe(true);
  });

  it('persists dismissals to bogle_users/{userId}/dismissed_insights/{insightId}', async () => {
    const req = createMockRequest({
      method: 'POST',
      url: '/api/insights/dismiss',
      body: JSON.stringify({ insightId: 'ins-dismiss-1' }),
    });
    const { res, getWrittenData } = createMockResponse();
    const parsedUrl = new URL('/api/insights/dismiss', 'http://localhost:3002');

    const handled = await handlePredictiveInsightsRequest(req, res, parsedUrl);

    expect(handled).toBe(true);
    expect(mockCollection).toHaveBeenCalledWith('bogle_users');
    expect(mockDoc).toHaveBeenCalledWith('user-abc');
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ insightId: 'ins-dismiss-1', dismissedAt: expect.any(String) })
    );
    expect(JSON.parse(getWrittenData().body || '{}')).toEqual({
      success: true,
      dismissed: 'ins-dismiss-1',
    });
  });

  it.each(['.', '..', '__reserved__', 'bad/id', 'bad id', 'a'.repeat(129)])(
    'rejects illegal Firestore insightId %j with 400 without writing to Firestore',
    async (badId) => {
      const req = createMockRequest({
        method: 'POST',
        url: '/api/insights/dismiss',
        body: JSON.stringify({ insightId: badId }),
      });
      const { res, getWrittenData } = createMockResponse();
      const parsedUrl = new URL('/api/insights/dismiss', 'http://localhost:3002');

      const handled = await handlePredictiveInsightsRequest(req, res, parsedUrl);

      expect(handled).toBe(true);
      expect(getWrittenData().status).toBe(400);
      expect(mockSet).not.toHaveBeenCalled();
    }
  );

  it('filters dismissed insight IDs out of GET /api/insights/predictions and GET /api/insights/summary', async () => {
    const now = new Date('2026-12-16T12:00:00Z');
    mockRunPredictiveAnalysis.mockResolvedValue([
      {
        id: 'ins-1',
        type: 'energy',
        title: 'Dismissed insight',
        message: 'Should be filtered',
        suggestion: 'None',
        priority: 'high',
        confidence: 0.9,
        createdAt: now,
      },
      {
        id: 'ins-2',
        type: 'habit',
        title: 'Active insight',
        message: 'Should stay visible',
        suggestion: 'Keep going',
        priority: 'medium',
        confidence: 0.85,
        createdAt: now,
      },
    ]);
    mockDismissedGet.mockResolvedValue({ docs: [{ id: 'ins-1' }] });

    const predReq = createMockRequest({ method: 'GET', url: '/api/insights/predictions' });
    const predRes = createMockResponse();
    await handlePredictiveInsightsRequest(
      predReq,
      predRes.res,
      new URL('/api/insights/predictions', 'http://localhost:3002')
    );
    const predBody = JSON.parse(predRes.getWrittenData().body || '{}') as {
      insights: Array<{ id: string }>;
      count: number;
    };
    expect(predBody.count).toBe(1);
    expect(predBody.insights.map((i) => i.id)).toEqual(['ins-2']);

    const sumReq = createMockRequest({ method: 'GET', url: '/api/insights/summary' });
    const sumRes = createMockResponse();
    await handlePredictiveInsightsRequest(
      sumReq,
      sumRes.res,
      new URL('/api/insights/summary', 'http://localhost:3002')
    );
    const sumBody = JSON.parse(sumRes.getWrittenData().body || '{}') as {
      summary: { totalInsights: number; topPriority: { id: string } | null };
    };
    expect(sumBody.summary.totalInsights).toBe(1);
    expect(sumBody.summary.topPriority?.id).toBe('ins-2');
  });
});
