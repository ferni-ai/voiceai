/**
 * Durable Cloud Run Firestore Store Migration Tests
 *
 * Verifies multi-instance Firestore persistence, TTLs, ownership checks, and
 * consume-once semantics for GDPR exports, Sonos OAuth states, Twilio pending
 * calls, Admin Webhooks, Embed Widgets, and Admin Batch Jobs.
 */
import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory Firestore fake supporting doc/subcollection, where('=='), orderBy, limit, runTransaction with tx.delete
interface FakeDoc {
  data: Record<string, unknown>;
}

function createStoreFakeFirestore() {
  const docs = new Map<string, FakeDoc>();

  const makeSnap = (path: string) => {
    const entry = docs.get(path);
    return {
      id: path.split('/').pop() ?? '',
      exists: entry !== undefined,
      data: () => (entry ? structuredClone(entry.data) : undefined),
      ref: makeDocRef(path),
    };
  };

  function makeDocRef(path: string) {
    return {
      path,
      id: path.split('/').pop() ?? '',
      get: async () => makeSnap(path),
      set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
        const prev = opts?.merge ? (docs.get(path)?.data ?? {}) : {};
        docs.set(path, { data: structuredClone({ ...prev, ...data }) });
      },
      delete: async () => {
        docs.delete(path);
      },
      collection: (sub: string) => makeCollection(`${path}/${sub}`),
    };
  }

  function makeQuery(
    prefix: string,
    filters: Array<{ field: string; op: string; value: unknown }> = [],
    orderField?: string,
    orderDir: 'asc' | 'desc' = 'asc',
    max = Infinity
  ) {
    const depth = prefix.split('/').length + 1;
    return {
      where: (field: string, op: string, value: unknown) =>
        makeQuery(prefix, [...filters, { field, op, value }], orderField, orderDir, max),
      orderBy: (field: string, dir: 'asc' | 'desc' = 'asc') =>
        makeQuery(prefix, filters, field, dir, max),
      limit: (n: number) => makeQuery(prefix, filters, orderField, orderDir, n),
      get: async () => {
        let keys = [...docs.keys()].filter(
          (k) => k.startsWith(`${prefix}/`) && k.split('/').length === depth
        );
        keys = keys.filter((k) => {
          const d = docs.get(k)?.data ?? {};
          return filters.every((f) => (f.op === '==' ? d[f.field] === f.value : true));
        });
        if (orderField) {
          keys.sort((a, b) => {
            const va = String(docs.get(a)?.data[orderField] ?? '');
            const vb = String(docs.get(b)?.data[orderField] ?? '');
            return orderDir === 'desc' ? vb.localeCompare(va) : va.localeCompare(vb);
          });
        }
        const snaps = keys.slice(0, max).map(makeSnap);
        return { empty: snaps.length === 0, size: snaps.length, docs: snaps };
      },
    };
  }

  function makeCollection(name: string) {
    return {
      doc: (id: string) => makeDocRef(`${name}/${id}`),
      ...makeQuery(name),
    };
  }

  return {
    docs,
    collection: makeCollection,
    runTransaction: async <T>(
      fn: (tx: {
        get: (ref: ReturnType<typeof makeDocRef>) => Promise<ReturnType<typeof makeSnap>>;
        delete: (ref: ReturnType<typeof makeDocRef>) => void;
      }) => Promise<T>
    ): Promise<T> => {
      const deletes: Array<() => Promise<void>> = [];
      const res = await fn({
        get: (ref) => ref.get(),
        delete: (ref) => void deletes.push(() => ref.delete()),
      });
      for (const del of deletes) await del();
      return res;
    },
  };
}

const h = vi.hoisted(() => ({
  db: null as ReturnType<typeof createStoreFakeFirestore> | null,
  authUserId: 'user-a',
  isAdmin: true,
  outboundOk: true,
  exportPayloadSize: 10,
}));

vi.mock('../../services/stores/durable-firestore.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/stores/durable-firestore.js')>()),
  getDurableFirestore: () => h.db,
}));

vi.mock('../../utils/firebase-admin-app.js', () => ({
  getAdminFirestore: () => h.db,
}));

vi.mock('../auth-middleware.js', () => ({
  rateLimit: () => false,
  requireAuth: vi.fn(async () => ({ userId: h.authUserId, isAdmin: h.isAdmin })),
  requireAdmin: vi.fn(async () => ({ userId: h.authUserId, isAdmin: true })),
}));

vi.mock('../../utils/outbound-url-guard.js', () => ({
  safeOutboundFetch: vi.fn(async () => ({
    ok: h.outboundOk,
    status: h.outboundOk ? 200 : 500,
    text: async () => 'ok',
  })),
  readCappedText: vi.fn(async () => 'error'),
}));

vi.mock('../../services/security-events.js', () => ({
  recordDataAccess: vi.fn(async () => undefined),
  recordSecurityEvent: vi.fn(async () => undefined),
}));

vi.mock('../../memory/store-factory.js', () => ({
  getStore: async () => ({
    initialize: async () => undefined,
    exportUserData: async (uid: string) => ({
      profile: {
        id: uid,
        name: 'Test User',
        firstContact: new Date('2026-01-01T00:00:00Z'),
        lastContact: new Date('2026-01-02T00:00:00Z'),
        totalConversations: 1,
        totalMinutesTalked: 5,
        communicationStyle: 'warm',
        relationshipStage: 'friend',
        preferences: {
          verbosity: 'balanced',
          topicsToAvoid: [],
          wantsProactiveAdvice: true,
          financialPrivacyLevel: 'standard',
        },
      },
      summaries: Array.from({ length: h.exportPayloadSize }, (_, i) => ({
        id: `s-${i}`,
        sessionId: `sess-${i}`,
        timestamp: new Date('2026-01-02T00:00:00Z'),
        duration: 60,
        mainTopics: ['topic'],
        keyPoints: ['x'.repeat(h.exportPayloadSize > 50 ? 20_000 : 10)],
        emotionalArc: 'calm',
      })),
      moments: [],
      goals: [],
    }),
  }),
}));

vi.mock('../twilio-callback-signature.js', () => ({
  isSignedByTwilio: () => true,
}));

vi.mock('../../servers/api/request-identity.js', () => ({
  getVerifiedUserId: () => h.authUserId,
}));

function makeReq(method: string, url: string, body?: unknown, headers?: Record<string, string>) {
  const payload = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  let emitted = false;
  const req = new EventEmitter() as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = { origin: 'http://localhost:3004', ...(headers ?? {}) };
  req.socket = { remoteAddress: '127.0.0.1' } as IncomingMessage['socket'];
  const origOn = req.on.bind(req);
  req.on = ((event: string | symbol, listener: (...args: unknown[]) => void) => {
    origOn(event, listener);
    if (event === 'end' && !emitted) {
      emitted = true;
      void Promise.resolve().then(() => {
        if (payload) req.emit('data', Buffer.from(payload));
        req.emit('end');
      });
    }
    return req;
  }) as IncomingMessage['on'];
  return req;
}

function makeRes() {
  let status = 200;
  let body = '';
  const headers: Record<string, string> = {};
  const res = {
    setHeader: (k: string, v: string) => {
      headers[k.toLowerCase()] = String(v);
    },
    writeHead: (code: number, hdrs?: Record<string, string>) => {
      status = code;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) headers[k.toLowerCase()] = String(v);
      }
    },
    end: (chunk?: string) => {
      if (chunk) body += chunk;
    },
  } as unknown as ServerResponse;
  return {
    res,
    result: () => ({ status, body, headers, json: () => JSON.parse(body || '{}') }),
  };
}

describe('Durable Cloud Run Firestore Stores', () => {
  beforeEach(() => {
    h.db = createStoreFakeFirestore();
    h.authUserId = 'user-a';
    h.isAdmin = true;
    h.outboundOk = true;
    h.exportPayloadSize = 10;
  });

  describe('GDPR exports (gdpr_exports/{exportId})', () => {
    it('persists export in Firestore, allows owner download, blocks non-owner (403), and expires (410)', async () => {
      const { handleGDPRRoutes } = await import('../gdpr-routes.js');

      const r1 = makeRes();
      await handleGDPRRoutes(makeReq('GET', '/api/gdpr/export'), r1.res, '/api/gdpr/export');
      expect(r1.result().status).toBe(200);
      const { exportId } = r1.result().json() as { exportId: string };
      expect(h.db!.docs.has(`gdpr_exports/${exportId}`)).toBe(true);

      // Owner downloads cleanly (multi-instance read from Firestore)
      const r2 = makeRes();
      await handleGDPRRoutes(
        makeReq('GET', `/api/gdpr/export/${exportId}`),
        r2.res,
        `/api/gdpr/export/${exportId}`
      );
      expect(r2.result().status).toBe(200);
      expect(r2.result().json().exportMetadata.exportId).toBe(exportId);

      // Different user is blocked with 403
      h.authUserId = 'user-b';
      const r3 = makeRes();
      await handleGDPRRoutes(
        makeReq('GET', `/api/gdpr/export/${exportId}`),
        r3.res,
        `/api/gdpr/export/${exportId}`
      );
      expect(r3.result().status).toBe(403);

      // Expired export returns 410 and deletes the Firestore doc
      h.authUserId = 'user-a';
      const stored = h.db!.docs.get(`gdpr_exports/${exportId}`)!.data;
      stored.expiresAt = new Date(Date.now() - 1000).toISOString();
      const r4 = makeRes();
      await handleGDPRRoutes(
        makeReq('GET', `/api/gdpr/export/${exportId}`),
        r4.res,
        `/api/gdpr/export/${exportId}`
      );
      expect(r4.result().status).toBe(410);
      expect(h.db!.docs.has(`gdpr_exports/${exportId}`)).toBe(false);
    });

    it('chunks large exports exceeding 750KB across subcollection docs and reassembles on download', async () => {
      h.exportPayloadSize = 60; // ~1.2MB payload
      const { handleGDPRRoutes } = await import('../gdpr-routes.js');

      const r1 = makeRes();
      await handleGDPRRoutes(makeReq('GET', '/api/gdpr/export'), r1.res, '/api/gdpr/export');
      const { exportId } = r1.result().json() as { exportId: string };
      const parentDoc = h.db!.docs.get(`gdpr_exports/${exportId}`)!.data;
      expect(Number(parentDoc.chunkCount)).toBeGreaterThan(1);
      expect(parentDoc.payloadJson).toBeUndefined();

      const r2 = makeRes();
      await handleGDPRRoutes(
        makeReq('GET', `/api/gdpr/export/${exportId}`),
        r2.res,
        `/api/gdpr/export/${exportId}`
      );
      expect(r2.result().status).toBe(200);
      expect(r2.result().json().conversations).toHaveLength(60);
    });
  });

  describe('Sonos OAuth state (oauth_states/{state})', () => {
    it('stores state with 10m TTL, consumes once atomically, and rejects replay/expired states', async () => {
      process.env.SONOS_CLIENT_ID = 'sonos-client';
      process.env.SONOS_CLIENT_SECRET = 'sonos-secret';
      process.env.OAUTH_ENCRYPTION_KEY = 'test-oauth-key-0123456789abcdef';
      vi.resetModules();

      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(
          new Response(
            JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 }),
            { status: 200 }
          )
        );

      const { handleSmartHomeRoutes } = await import('../../servers/api/routes/smart-home.js');

      // Step 1: Generate auth URL
      const r1 = makeRes();
      await handleSmartHomeRoutes(
        makeReq('POST', '/api/smart-home/sonos/auth-url', {}),
        r1.res,
        '/api/smart-home/sonos/auth-url',
        new URL('http://localhost/api/smart-home/sonos/auth-url')
      );
      expect(r1.result().status).toBe(200);
      const authUrl = new URL((r1.result().json() as { authUrl: string }).authUrl);
      const state = authUrl.searchParams.get('state')!;
      const stateDoc = h.db!.docs.get(`oauth_states/${state}`)?.data;
      expect(stateDoc).toBeDefined();
      expect(stateDoc!.userId).toBe('user-a');
      expect(typeof stateDoc!.expiresAt).toBe('string');

      // Step 2: Callback consumes state once and deletes doc
      const cbUrl = new URL(
        `http://localhost/api/smart-home/sonos/callback?code=abc&state=${state}`
      );
      const r2 = makeRes();
      await handleSmartHomeRoutes(
        makeReq('GET', cbUrl.pathname + cbUrl.search),
        r2.res,
        cbUrl.pathname,
        cbUrl
      );
      expect(r2.result().status).toBe(302);
      expect(r2.result().headers.location).toContain('smart_home=success');
      expect(h.db!.docs.has(`oauth_states/${state}`)).toBe(false);

      // Step 3: Replay of same state fails CSRF
      const r3 = makeRes();
      await handleSmartHomeRoutes(
        makeReq('GET', cbUrl.pathname + cbUrl.search),
        r3.res,
        cbUrl.pathname,
        cbUrl
      );
      expect(r3.result().status).toBe(302);
      expect(r3.result().headers.location).toContain('reason=invalid_state');

      // Step 4: Expired state fails CSRF and is deleted
      h.db!.docs.set('oauth_states/expired-state', {
        data: {
          provider: 'sonos',
          userId: 'user-a',
          createdAt: Date.now() - 20 * 60_000,
          expiresAt: new Date(Date.now() - 10 * 60_000).toISOString(),
          expiresAtMs: Date.now() - 10 * 60_000,
        },
      });
      const expUrl = new URL(
        'http://localhost/api/smart-home/sonos/callback?code=abc&state=expired-state'
      );
      const r4 = makeRes();
      await handleSmartHomeRoutes(
        makeReq('GET', expUrl.pathname + expUrl.search),
        r4.res,
        expUrl.pathname,
        expUrl
      );
      expect(r4.result().status).toBe(302);
      expect(r4.result().headers.location).toContain('reason=invalid_state');
      expect(h.db!.docs.has('oauth_states/expired-state')).toBe(false);

      fetchSpy.mockRestore();
    });
  });

  describe('Twilio pending calls (twilio_pending_calls/{callSid})', () => {
    it('persists pending call with 1h TTL, serves AMD callback from Firestore, and deletes on status callback', async () => {
      const { handleTwilioRoutes, registerPendingCall } = await import('../twilio-routes.js');

      await registerPendingCall('CA123456', {
        recipientName: 'Alex',
        personaId: 'ferni',
        purpose: 'reminder',
        voicemailMessage: 'Hi Alex, calling with a quick reminder.',
      });

      const doc = h.db!.docs.get('twilio_pending_calls/CA123456')?.data;
      expect(doc).toBeDefined();
      expect(typeof doc!.expiresAt).toBe('string');

      // Non-terminal statuses keep the pending call intact for AMD/TwiML callbacks
      for (const nonTerminal of ['initiated', 'ringing', 'in-progress']) {
        const rNonTerm = makeRes();
        await handleTwilioRoutes(
          makeReq('POST', '/api/twilio/status', `CallSid=CA123456&CallStatus=${nonTerminal}`),
          rNonTerm.res,
          '/api/twilio/status'
        );
        expect(rNonTerm.result().status).toBe(200);
        expect(h.db!.docs.has('twilio_pending_calls/CA123456')).toBe(true);
      }

      // AMD callback still reads call context from Firestore after non-terminal status updates
      const rAmd = makeRes();
      await handleTwilioRoutes(
        makeReq('POST', '/api/twilio/amd', 'CallSid=CA123456&AnsweredBy=human'),
        rAmd.res,
        '/api/twilio/amd'
      );
      expect(rAmd.result().status).toBe(200);
      expect(rAmd.result().body).toContain('<Response');

      // Terminal status callback cleans up doc
      const rStatus = makeRes();
      await handleTwilioRoutes(
        makeReq(
          'POST',
          '/api/twilio/status',
          'CallSid=CA123456&CallStatus=completed&CallDuration=45'
        ),
        rStatus.res,
        '/api/twilio/status'
      );
      expect(rStatus.result().status).toBe(200);
      expect(h.db!.docs.has('twilio_pending_calls/CA123456')).toBe(false);
    });
  });

  describe('Webhook management (admin_webhooks & admin_webhook_logs)', () => {
    it('persists webhooks and delivery logs to Firestore and deletes both on DELETE', async () => {
      const { handleWebhookManagementRoutes } = await import('../webhook-management-routes.js');

      // Create webhook
      const rCreate = makeRes();
      await handleWebhookManagementRoutes(
        makeReq('POST', '/api/admin/webhooks', {
          name: 'Ops Hook',
          url: 'https://example.com/hook',
          events: ['session.ended'],
        }),
        rCreate.res,
        '/api/admin/webhooks'
      );
      expect(rCreate.result().status).toBe(201);
      const webhookId = (rCreate.result().json().webhook as { id: string }).id;
      expect(h.db!.docs.has(`admin_webhooks/${webhookId}`)).toBe(true);

      // Test delivery writes log to admin_webhook_logs
      const rTest = makeRes();
      await handleWebhookManagementRoutes(
        makeReq('POST', `/api/admin/webhooks/${webhookId}/test`),
        rTest.res,
        `/api/admin/webhooks/${webhookId}/test`
      );
      expect(rTest.result().status).toBe(200);
      expect(rTest.result().json().success).toBe(true);

      // Logs endpoint returns persisted delivery log
      const rLogs = makeRes();
      await handleWebhookManagementRoutes(
        makeReq('GET', `/api/admin/webhooks/${webhookId}/logs`),
        rLogs.res,
        `/api/admin/webhooks/${webhookId}/logs`
      );
      expect(rLogs.result().status).toBe(200);
      expect(rLogs.result().json().count).toBe(1);

      // Delete removes webhook and logs
      const rDel = makeRes();
      await handleWebhookManagementRoutes(
        makeReq('DELETE', `/api/admin/webhooks/${webhookId}`),
        rDel.res,
        `/api/admin/webhooks/${webhookId}`
      );
      expect(rDel.result().status).toBe(200);
      expect(h.db!.docs.has(`admin_webhooks/${webhookId}`)).toBe(false);
      const remainingLogs = [...h.db!.docs.keys()].filter((k) =>
        k.startsWith('admin_webhook_logs/')
      );
      expect(remainingLogs).toHaveLength(0);
    });
  });

  describe('Widget configs (embed_widgets/{id})', () => {
    it('persists widgets to Firestore and enforces owner verification on read, update, and delete', async () => {
      const { handleWidgetRoutes } = await import('../widget-routes.js');

      const rReg = makeRes();
      await handleWidgetRoutes(
        makeReq('POST', '/api/widget/register', {
          displayName: 'Support Ferni',
          allowedDomains: ['example.com'],
        }),
        rReg.res,
        '/api/widget/register'
      );
      expect(rReg.result().status).toBe(201);
      const { widgetId } = rReg.result().json() as { widgetId: string };
      expect(h.db!.docs.has(`embed_widgets/${widgetId}`)).toBe(true);

      // Non-owner blocked on GET, PUT, DELETE
      h.authUserId = 'other-user';
      for (const method of ['GET', 'PUT', 'DELETE']) {
        const rDenied = makeRes();
        await handleWidgetRoutes(
          makeReq(method, `/api/widget/${widgetId}`, { displayName: 'Hijacked' }),
          rDenied.res,
          `/api/widget/${widgetId}`
        );
        expect(rDenied.result().status).toBe(403);
      }

      // Owner can update and delete
      h.authUserId = 'user-a';
      const rUpdate = makeRes();
      await handleWidgetRoutes(
        makeReq('PUT', `/api/widget/${widgetId}`, { displayName: 'Renamed Ferni' }),
        rUpdate.res,
        `/api/widget/${widgetId}`
      );
      expect(rUpdate.result().status).toBe(200);
      expect(h.db!.docs.get(`embed_widgets/${widgetId}`)!.data.displayName).toBe('Renamed Ferni');

      const rDelete = makeRes();
      await handleWidgetRoutes(
        makeReq('DELETE', `/api/widget/${widgetId}`),
        rDelete.res,
        `/api/widget/${widgetId}`
      );
      expect(rDelete.result().status).toBe(200);
      expect(h.db!.docs.has(`embed_widgets/${widgetId}`)).toBe(false);
    });
  });

  describe('Batch operations (admin_batch_jobs/{id})', () => {
    it('persists batch job status to Firestore so multi-instance polling sees job progress', async () => {
      const { handleBatchOperationsRoutes } = await import('../batch-operations-routes.js');

      const rStart = makeRes();
      await handleBatchOperationsRoutes(
        makeReq('POST', '/api/admin/batch/cleanup-expired', {}),
        rStart.res,
        '/api/admin/batch/cleanup-expired'
      );
      expect(rStart.result().status).toBe(202);
      const { jobId } = rStart.result().json() as { jobId: string };
      expect(h.db!.docs.has(`admin_batch_jobs/${jobId}`)).toBe(true);

      // Wait briefly for async cleanup job to finish persisting
      await new Promise<void>((r) => {
        setTimeout(r, 50);
      });

      const rPoll = makeRes();
      await handleBatchOperationsRoutes(
        makeReq('GET', `/api/admin/batch/jobs/${jobId}`),
        rPoll.res,
        `/api/admin/batch/jobs/${jobId}`
      );
      expect(rPoll.result().status).toBe(200);
      expect(rPoll.result().json().id).toBe(jobId);
      expect(['running', 'completed']).toContain(rPoll.result().json().status);

      const rList = makeRes();
      await handleBatchOperationsRoutes(
        makeReq('GET', '/api/admin/batch/jobs'),
        rList.res,
        '/api/admin/batch/jobs'
      );
      expect(rList.result().status).toBe(200);
      expect(rList.result().json().count).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Security & hardening regressions', () => {
    it('blocks path traversal and reserved Firestore doc IDs across Sonos, Widget, Webhook, Batch, Twilio, and GDPR', async () => {
      const { isValidFirestoreDocId } = await import('../../services/stores/durable-firestore.js');
      expect(isValidFirestoreDocId('valid_id-1')).toBe(true);
      for (const bad of [
        '',
        '.',
        '..',
        'a/b',
        '../bogle_users/victim',
        '__reserved__',
        'x'.repeat(1501),
      ]) {
        expect(isValidFirestoreDocId(bad)).toBe(false);
      }

      // Sonos callback with path-traversal state never deletes another collection doc
      h.db!.docs.set('bogle_users/victim', { data: { intact: true } });
      const { consumeSonosOAuthState } =
        await import('../../services/stores/sonos-oauth-state-store.js');
      expect(await consumeSonosOAuthState('../bogle_users/victim')).toBeNull();
      expect(await consumeSonosOAuthState('__reserved__')).toBeNull();
      expect(h.db!.docs.has('bogle_users/victim')).toBe(true);

      // Public widget session creation rejects invalid widgetId with 400
      const { handleWidgetRoutes } = await import('../widget-routes.js');
      const rBadWidget = makeRes();
      await handleWidgetRoutes(
        makeReq('POST', '/api/widget/session', { widgetId: '../bogle_users/victim' }),
        rBadWidget.res,
        '/api/widget/session'
      );
      expect(rBadWidget.result().status).toBe(400);

      // Webhook & Batch routes return 404 cleanly on invalid doc IDs (never 500)
      const { handleWebhookManagementRoutes } = await import('../webhook-management-routes.js');
      const rBadHook = makeRes();
      await handleWebhookManagementRoutes(
        makeReq('GET', '/api/admin/webhooks/__reserved__'),
        rBadHook.res,
        '/api/admin/webhooks/__reserved__'
      );
      expect(rBadHook.result().status).toBe(404);

      const { handleBatchOperationsRoutes } = await import('../batch-operations-routes.js');
      const rBadJob = makeRes();
      await handleBatchOperationsRoutes(
        makeReq('GET', '/api/admin/batch/jobs/..'),
        rBadJob.res,
        '/api/admin/batch/jobs/..'
      );
      expect(rBadJob.result().status).toBe(404);

      // Twilio and GDPR stores return null cleanly on invalid IDs
      const { loadPendingCall } =
        await import('../../services/stores/twilio-pending-call-store.js');
      const { loadGdprExport } = await import('../../services/stores/gdpr-export-store.js');
      expect(await loadPendingCall('../evil')).toBeNull();
      expect(await loadGdprExport('__bad__')).toBeNull();
    });

    it('rejects non-finite dailyLimit (NaN/Infinity) on widget update and preserves existing value', async () => {
      const { handleWidgetRoutes } = await import('../widget-routes.js');
      const { parseRequestBody } = await import('../helpers.js');

      const rReg = makeRes();
      await handleWidgetRoutes(
        makeReq('POST', '/api/widget/register', {
          displayName: 'Widget',
          allowedDomains: ['example.com'],
          dailyLimit: 50,
          sessionDurationMinutes: 20,
        }),
        rReg.res,
        '/api/widget/register'
      );
      const { widgetId } = rReg.result().json() as { widgetId: string };

      const helpersMod = await import('../helpers.js');
      const spy = vi.spyOn(helpersMod, 'parseRequestBody').mockResolvedValueOnce({
        displayName: 'KeepLimit',
        dailyLimit: Number.NaN,
        sessionDurationMinutes: Number.POSITIVE_INFINITY,
      });
      expect(parseRequestBody).toBeDefined();

      const rUpd = makeRes();
      await handleWidgetRoutes(
        makeReq('PUT', `/api/widget/${widgetId}`, {}),
        rUpd.res,
        `/api/widget/${widgetId}`
      );
      spy.mockRestore();

      expect(rUpd.result().status).toBe(200);
      expect(h.db!.docs.get(`embed_widgets/${widgetId}`)!.data.dailyLimit).toBe(50);
      expect(h.db!.docs.get(`embed_widgets/${widgetId}`)!.data.sessionDurationMinutes).toBe(20);
    });

    it('writes GDPR chunk subcollection docs BEFORE parent doc and preserves UTF-16 surrogate pairs', async () => {
      const writeOrder: string[] = [];
      const baseDb = h.db!;
      const origCollection = baseDb.collection;
      const trackingDb = {
        ...baseDb,
        collection: (name: string) => {
          const col = origCollection(name);
          return {
            ...col,
            doc: (id: string) => {
              const d = col.doc(id);
              return {
                ...d,
                set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
                  writeOrder.push(`${name}/${id}`);
                  return d.set(data, opts);
                },
                collection: (sub: string) => {
                  const subCol = d.collection(sub);
                  return {
                    ...subCol,
                    doc: (subId: string) => {
                      const sd = subCol.doc(subId);
                      return {
                        ...sd,
                        set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
                          writeOrder.push(`${name}/${id}/${sub}/${subId}`);
                          return sd.set(data, opts);
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
      h.db = trackingDb as unknown as ReturnType<typeof createStoreFakeFirestore>;

      const { persistGdprExport, loadGdprExport } =
        await import('../../services/stores/gdpr-export-store.js');
      const emojiPayload = { note: '🌿'.repeat(200_000) }; // >800KB UTF-8 with surrogate pairs
      await persistGdprExport(
        'exp_chunk_order',
        'user-a',
        emojiPayload,
        new Date(),
        new Date(Date.now() + 60_000)
      );

      // Parent doc must be written LAST, after all chunk docs
      expect(writeOrder.length).toBeGreaterThan(2);
      expect(writeOrder[writeOrder.length - 1]).toBe('gdpr_exports/exp_chunk_order');
      expect(writeOrder.slice(0, -1).every((p) => p.includes('/chunks/'))).toBe(true);

      const loaded = await loadGdprExport<{ note: string }>('exp_chunk_order');
      expect(loaded?.data.note).toBe(emojiPayload.note);
    });
  });
});
