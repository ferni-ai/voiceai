import { describe, expect, it, vi } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'http';
import type { FollowUp } from '../../../services/follow-through/index.js';
import { handleHomeRoute, isHomeRoute, type HomeRouteDeps } from '../home-route.js';

function makeFollowUp(overrides: Partial<FollowUp> = {}): FollowUp {
  return {
    id: 'fu_marathon_01',
    userId: 'user-1',
    text: 'that half-marathon on Saturday',
    kind: 'check_in',
    createdAt: '2026-12-17T10:00:00.000Z',
    dueAt: '2026-12-18T10:00:00.000Z',
    status: 'open',
    surfaced: [],
    ...overrides,
  } as FollowUp;
}

function mockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body = '';
  const res = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    writeHead(code: number, hdrs?: Record<string, string>) {
      statusCode = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) headers[k.toLowerCase()] = v;
      }
      return this;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
      return this;
    },
  } as unknown as ServerResponse;
  return {
    res,
    getStatus: () => statusCode,
    getHeaders: () => headers,
    getJson: () => (body ? (JSON.parse(body) as Record<string, unknown>) : null),
  };
}

function mockReq(method = 'GET'): IncomingMessage {
  return { method, headers: {}, url: '/api/home' } as IncomingMessage;
}

const firebaseAuth = vi.fn().mockResolvedValue({ userId: 'uid-1', authMethod: 'firebase' });

describe('GET /api/home (API_HOME)', () => {
  it('stays unclaimed when API_HOME is off by default', async () => {
    expect(isHomeRoute('/api/home', {})).toBe(false);
    const { res } = mockRes();
    const handled = await handleHomeRoute(mockReq(), res, '/api/home', { env: {} });
    expect(handled).toBe(false);
  });

  it('rejects unauthenticated and non-Firebase callers with 401 without loading stores', async () => {
    const env = { API_HOME: 'on' };
    const { res, getStatus } = mockRes();
    const depsFactory = vi.fn();
    const handled = await handleHomeRoute(mockReq(), res, '/api/home', {
      env,
      authenticate: vi.fn().mockResolvedValue({ userId: 'api-user', authMethod: 'api_key' }),
      deps: depsFactory,
    });
    expect(handled).toBe(true);
    expect(getStatus()).toBe(401);
    expect(depsFactory).not.toHaveBeenCalled();
  });

  it('returns a light follow-up with Cache-Control: no-store when eligible', async () => {
    const { res, getStatus, getHeaders, getJson } = mockRes();
    const deps: HomeRouteDeps = {
      recentCrisis: vi.fn().mockResolvedValue(false),
      pickOpener: vi.fn().mockResolvedValue({
        status: 'ok',
        live: 1,
        picked: makeFollowUp({ id: 'fu_garden', text: 'planting tomatoes this weekend' }),
      }),
      hasPriorHistory: vi.fn().mockResolvedValue(true),
    };
    const handled = await handleHomeRoute(mockReq(), res, '/api/home', {
      env: { API_HOME: 'on' },
      authenticate: firebaseAuth,
      deps: async () => deps,
    });
    expect(handled).toBe(true);
    expect(getStatus()).toBe(200);
    expect(getHeaders()['cache-control']).toContain('no-store');
    expect(getJson()).toEqual({
      greeting: {
        kind: 'followUp',
        text: 'planting tomatoes this weekend',
        topicId: 'fu_garden',
      },
    });
  });

  it('fails closed to timeOfDay when Firestore database is absent (null db counts as crisis)', async () => {
    const { res, getStatus, getJson } = mockRes();
    const deps: HomeRouteDeps = {
      // Omit recentCrisis so handleHomeRoute runs the default crisis gate with getDb: () => null.
      pickOpener: vi.fn().mockResolvedValue({
        status: 'ok',
        live: 1,
        picked: makeFollowUp({ id: 'fu_coffee', text: 'coffee with Sam' }),
      }),
      hasPriorHistory: vi.fn().mockResolvedValue(true),
    };
    const handled = await handleHomeRoute(mockReq(), res, '/api/home', {
      env: { API_HOME: 'on' },
      authenticate: firebaseAuth,
      getDb: () => null,
      deps: async () => deps,
    });
    expect(handled).toBe(true);
    expect(getStatus()).toBe(200);
    expect(getJson()).toEqual({ greeting: { kind: 'timeOfDay' } });
  });

  it('falls back to timeOfDay when there was a recent crisis, even with a light follow-up', async () => {
    const { res, getStatus, getJson } = mockRes();
    const deps: HomeRouteDeps = {
      recentCrisis: vi.fn().mockResolvedValue(true),
      pickOpener: vi.fn().mockResolvedValue({
        status: 'ok',
        live: 1,
        picked: makeFollowUp({ text: 'coffee with Sam' }),
      }),
      hasPriorHistory: vi.fn().mockResolvedValue(true),
    };
    await handleHomeRoute(mockReq(), res, '/api/home', {
      env: { API_HOME: 'on' },
      authenticate: firebaseAuth,
      deps: async () => deps,
    });
    expect(getStatus()).toBe(200);
    expect(getJson()).toEqual({ greeting: { kind: 'timeOfDay' } });
  });

  it('suppresses sensitive medical, legal, or long follow-ups on the semi-public Home Screen', async () => {
    for (const text of [
      'my custody lawyer meeting',
      'my back pain physical therapy',
      'a'.repeat(161),
    ]) {
      const { res, getStatus, getJson } = mockRes();
      const deps: HomeRouteDeps = {
        recentCrisis: vi.fn().mockResolvedValue(false),
        pickOpener: vi.fn().mockResolvedValue({
          status: 'ok',
          live: 1,
          picked: makeFollowUp({ text }),
        }),
        hasPriorHistory: vi.fn().mockResolvedValue(true),
      };
      await handleHomeRoute(mockReq(), res, '/api/home', {
        env: { API_HOME: 'on' },
        authenticate: firebaseAuth,
        deps: async () => deps,
      });
      expect(getStatus()).toBe(200);
      expect(getJson()).toEqual({ greeting: { kind: 'timeOfDay' } });
    }
  });

  it('fails closed to timeOfDay when forgotten topics are unreadable', async () => {
    const { res, getStatus, getJson } = mockRes();
    const deps: HomeRouteDeps = {
      recentCrisis: vi.fn().mockResolvedValue(false),
      pickOpener: vi.fn().mockResolvedValue({ status: 'unreadable', live: 2 }),
      hasPriorHistory: vi.fn().mockResolvedValue(true),
    };
    await handleHomeRoute(mockReq(), res, '/api/home', {
      env: { API_HOME: 'on' },
      authenticate: firebaseAuth,
      deps: async () => deps,
    });
    expect(getStatus()).toBe(200);
    expect(getJson()).toEqual({ greeting: { kind: 'timeOfDay' } });
  });

  it('returns firstVisit when the caller has no prior calls and no live follow-ups', async () => {
    const { res, getStatus, getJson } = mockRes();
    const deps: HomeRouteDeps = {
      recentCrisis: vi.fn().mockResolvedValue(false),
      pickOpener: vi.fn().mockResolvedValue({ status: 'ok', live: 0, picked: null }),
      hasPriorHistory: vi.fn().mockResolvedValue(false),
    };
    await handleHomeRoute(mockReq(), res, '/api/home', {
      env: { API_HOME: 'on' },
      authenticate: firebaseAuth,
      deps: async () => deps,
    });
    expect(getStatus()).toBe(200);
    expect(getJson()).toEqual({ greeting: { kind: 'firstVisit' } });
  });

  it('answers 503 when a backing store fails', async () => {
    const { res, getStatus } = mockRes();
    const deps: HomeRouteDeps = {
      recentCrisis: vi.fn().mockRejectedValue(new Error('firestore timeout')),
      pickOpener: vi.fn().mockResolvedValue({ status: 'ok', live: 0, picked: null }),
      hasPriorHistory: vi.fn().mockResolvedValue(true),
    };
    const handled = await handleHomeRoute(mockReq(), res, '/api/home', {
      env: { API_HOME: 'on' },
      authenticate: firebaseAuth,
      deps: async () => deps,
    });
    expect(handled).toBe(true);
    expect(getStatus()).toBe(503);
  });
});
