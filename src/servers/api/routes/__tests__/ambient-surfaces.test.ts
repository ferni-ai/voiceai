import { createHmac } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const capturedLogs = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../../../utils/safe-logger.js', () => {
  const make = (bindings: Record<string, unknown> = {}) => {
    const mod = typeof bindings.module === 'string' ? bindings.module : 'unknown';
    const record =
      (level: string) =>
      (...args: unknown[]) => {
        capturedLogs.push({ module: mod, level, args });
      };
    return {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
      child: () => ({
        debug: record('debug'),
        info: record('info'),
        warn: record('warn'),
        error: record('error'),
      }),
    };
  };
  return { createLogger: make, getLogger: () => make({ module: 'default' }) };
});

const routeInboundSpy = vi.hoisted(() => ({ calls: 0 }));

const fakeDb = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../../../utils/safe-firestore.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../utils/safe-firestore.js')>();
  return { ...actual, getDb: () => fakeDb.current ?? actual.getDb() };
});

vi.mock('../../../../services/messaging/unified-bus.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../../../services/messaging/unified-bus.js')>();
  return {
    ...actual,
    routeInboundChannelMessage: (...args: Parameters<typeof actual.routeInboundChannelMessage>) => {
      routeInboundSpy.calls += 1;
      return actual.routeInboundChannelMessage(...args);
    },
  };
});

import {
  createPendingAction,
  decidePendingAction,
} from '../../../../services/approvals/pending-actions.js';
import {
  computeMessagingActionHash,
  type GuardedMessagingActionRequest,
  type MessagingApprovalProof,
} from '../../../../services/messaging/unified-bus.js';
import { hashChannelSender } from '../../../../services/messaging/whatsapp-adapter.js';
import {
  verifyServerMessagingApproval,
  verifyServerWorkplaceApproval,
  type AmbientSurfacesDeps,
} from '../ambient-approvals.js';
import { handleAmbientModeRoutes } from '../ambient-mode.js';
import { handleAmbientSurfacesRoutes } from '../ambient-surfaces.js';

function createMockRequest(
  method: string,
  bodyObj: unknown,
  headers: Record<string, string> = {},
  rawBodyOverride?: string
): IncomingMessage {
  const payload = rawBodyOverride ?? JSON.stringify(bodyObj);
  const stream = Readable.from([Buffer.from(payload)]) as unknown as IncomingMessage;
  stream.method = method;
  stream.headers = headers;
  return stream;
}

function createMockResponse(): {
  res: ServerResponse;
  status: () => number;
  body: () => unknown;
  raw: () => string;
} {
  let code = 0;
  let payload = '';
  const res = {
    setHeader() {
      return res;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      return res;
    },
    end(chunk?: string) {
      if (chunk) payload += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return {
    res,
    status: () => code,
    body: () => (payload ? JSON.parse(payload) : null),
    raw: () => payload,
  };
}

const INBOUND = '/api/ambient-mode/messaging/inbound';
const WORKPLACE = '/api/ambient-mode/workplace/search';
const TEST_APP_SECRET = 'test-app-secret';
const META_BODY =
  '{"entry":[{"changes":[{"value":{"messages":[{"id":"wamid.t1","from":"15550000000","timestamp":"1765890000","text":{"body":"hi"}}]}}]}]}';

function signBody(raw: string, key: string = TEST_APP_SECRET): string {
  return createHmac('sha256', key).update(raw, 'utf8').digest('hex');
}

const DISPATCH = '/api/ambient-mode/messaging/dispatch';
const WORKPLACE_ACTION = '/api/ambient-mode/workplace/action';

/** In-memory stand-in for the pending_actions collection, transactions included. */
function createFakeApprovalDb(): Firestore {
  const docs = new Map<string, Record<string, unknown>>();
  const docRef = (col: string, id: string) => {
    const key = `${col}/${id}`;
    return {
      key,
      async set(data: Record<string, unknown>) {
        docs.set(key, { ...data });
      },
      async get() {
        const val = docs.get(key);
        return { exists: val !== undefined, data: () => (val ? { ...val } : undefined) };
      },
    };
  };
  return {
    collection: (col: string) => ({ doc: (id: string) => docRef(col, id) }),
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const tx = {
        async get(ref: ReturnType<typeof docRef>) {
          return ref.get();
        },
        update(ref: ReturnType<typeof docRef>, patch: Record<string, unknown>) {
          const cur = docs.get(ref.key) ?? {};
          docs.set(ref.key, { ...cur, ...patch });
        },
      };
      return fn(tx);
    },
  } as unknown as Firestore;
}

/** A proof that stays valid for a minute after the (possibly faked) current time. */
function approvedProof(actionId: string, payloadHash: string, uid: string): MessagingApprovalProof {
  return {
    actionId,
    payloadHash,
    approved: true,
    approvedByUserId: uid,
    expiresAtIso: new Date(Date.now() + 60_000).toISOString(),
  };
}

const SEND_REQUEST = {
  channel: 'whatsapp' as const,
  actionKind: 'outbound_send' as const,
  toolName: 'send_whatsapp_message',
  summary: 'Confirm dinner time',
  recipient: '+1-555-0142',
  messageText: 'See you at 7pm!',
  parameters: { urgent: false },
  originTainted: true,
};

/** The readable payload the approval page stores for a send, field for field. */
function sendApprovalPayload(request: Omit<GuardedMessagingActionRequest, 'actionId'>) {
  return {
    tool: request.toolName,
    channel: request.channel,
    actionKind: request.actionKind,
    recipient: request.recipient ?? '',
    recipientHash: request.recipient ? hashChannelSender(request.recipient) : '',
    text: request.messageText ?? '',
    params: JSON.stringify(request.parameters),
  };
}

/** Creates and approves a send_message action; returns its id. */
async function approveSend(db: Firestore, uid: string, payload: Record<string, string>) {
  const now = Date.now();
  const created = await createPendingAction(uid, 'send_message', payload, now, db);
  const outcome = await decidePendingAction(
    {
      id: created.id,
      userId: uid,
      decision: 'approve',
      actionHash: created.actionHash,
      authTime: now,
    },
    now,
    db
  );
  expect(outcome).toBe('approved');
  return created.id;
}

async function dispatchAs(
  request: GuardedMessagingActionRequest,
  uid: string,
  deps: AmbientSurfacesDeps
) {
  const mock = createMockResponse();
  await handleAmbientSurfacesRoutes(
    createMockRequest('POST', { request }),
    mock.res,
    DISPATCH,
    uid,
    deps
  );
  return mock;
}

const serverVerifier = (db: Firestore): AmbientSurfacesDeps => ({
  verifyMessagingApproval: (u, r, e) => verifyServerMessagingApproval(u, r, e, db),
});

async function postInbound(headers: Record<string, string>, raw = META_BODY) {
  const mock = createMockResponse();
  const handled = await handleAmbientModeRoutes(
    createMockRequest('POST', null, headers, raw),
    mock.res,
    INBOUND,
    new URL(`http://localhost${INBOUND}`)
  );
  return { handled, mock };
}

async function getVerify(query: string) {
  const req = createMockRequest('GET', null, {}, '');
  req.url = `${INBOUND}?${query}`;
  const mock = createMockResponse();
  const handled = await handleAmbientModeRoutes(
    req,
    mock.res,
    INBOUND,
    new URL(`http://localhost${INBOUND}?${query}`)
  );
  return { handled, mock };
}

describe('Ambient Surfaces HTTP routes (flag-off parity and zero-PII logging)', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
    delete process.env.IOS_SENSOR_PACK;
    delete process.env.LIVEKIT_VISION_TRACK;
    delete process.env.MESSAGING_WHATSAPP_RCS;
    delete process.env.WHATSAPP_APP_SECRET;
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    delete process.env.WORKPLACE_SEARCH_ROUTE;
    routeInboundSpy.calls = 0;
    fakeDb.current = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns false immediately (byte-identical off behavior) when all flags are off', async () => {
    const mock = createMockResponse();
    expect(
      await handleAmbientSurfacesRoutes(
        createMockRequest('POST', {}),
        mock.res,
        '/api/ambient-mode/sensors/w7-health',
        'uid-1'
      )
    ).toBe(false);
    expect(
      await handleAmbientSurfacesRoutes(
        createMockRequest('POST', {}),
        mock.res,
        '/api/ambient-mode/vision/keyframe',
        'uid-1'
      )
    ).toBe(false);
    expect(
      await handleAmbientSurfacesRoutes(
        createMockRequest('POST', {}),
        mock.res,
        '/api/ambient-mode/messaging/inbound',
        'uid-1'
      )
    ).toBe(false);
  });

  it('serves the health disconnect with IOS_SENSOR_PACK off and deletes every stored day', async () => {
    const deleted: string[] = [];
    const doc = (path: string) => ({
      ref: { delete: async () => void deleted.push(path) },
    });
    let days = [doc('2026-12-08'), doc('2026-12-09')];
    fakeDb.current = {
      collection: (name: string) => ({
        doc: (id: string) => ({
          collection: () => ({
            get: async () => {
              const snap = { docs: days };
              days = [];
              return snap;
            },
          }),
          set: async () => void deleted.push(`marker ${name}/${id}`),
        }),
      }),
    };
    const mock = createMockResponse();
    expect(
      await handleAmbientSurfacesRoutes(
        createMockRequest('DELETE', null),
        mock.res,
        '/api/ambient-mode/sensors/w7-health',
        'uid-1'
      )
    ).toBe(true);
    expect(mock.status()).toBe(200);
    expect(mock.body()).toEqual({ status: 'purged', deletedSummaries: 2, remaining: 0 });
    expect(deleted).toEqual(['marker ios_sensor_sync_state/uid-1', '2026-12-08', '2026-12-09']);

    // A day still there after the delete is an error, not a 200.
    days = [doc('2026-12-10')];
    const stuck = days;
    fakeDb.current = {
      collection: () => ({
        doc: () => ({
          collection: () => ({ get: async () => ({ docs: stuck }) }),
          set: async () => undefined,
        }),
      }),
    };
    const partial = createMockResponse();
    await handleAmbientSurfacesRoutes(
      createMockRequest('DELETE', null),
      partial.res,
      '/api/ambient-mode/sensors/w7-health',
      'uid-1'
    );
    expect(partial.status()).toBe(500);
    expect(partial.body()).toMatchObject({ status: 'partial', remaining: 1 });
  });

  it('logs >= 1 hit on ambient-surfaces-routes with zero PII during an approved dispatch', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    // Runs at a date after any fixed proof expiry, so the row cannot age out.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-06-01T00:00:00.000Z'));
    const request = {
      actionId: 'act-route-1',
      channel: 'whatsapp' as const,
      actionKind: 'outbound_send' as const,
      toolName: 'send_whatsapp_message',
      summary: 'Confirm dinner with Mia',
      recipient: '+1-555-0142',
      messageText: 'Hi Sam Rivera, see you and Biscuit soon at sam.rivera@example.com',
      parameters: {},
      originTainted: true,
    };
    const payloadHash = computeMessagingActionHash(request);
    const mock = createMockResponse();

    const handled = await handleAmbientSurfacesRoutes(
      createMockRequest('POST', { request }),
      mock.res,
      '/api/ambient-mode/messaging/dispatch',
      'uid-sam-rivera',
      {
        verifyMessagingApproval: async (uid, reqItem, expected) =>
          uid === 'uid-sam-rivera' && reqItem.actionId === 'act-route-1' && expected === payloadHash
            ? approvedProof(reqItem.actionId, expected, uid)
            : null,
      }
    );

    expect(handled).toBe(true);
    expect(mock.status()).toBe(200);

    const routeHits = capturedLogs.filter((entry) => entry.module === 'ambient-surfaces-routes');
    expect(routeHits.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(routeHits);
    for (const pii of ['Sam Rivera', 'sam.rivera@example.com', '555-0142', 'Mia', 'Biscuit']) {
      expect(serialized).not.toContain(pii);
    }
  });

  it('rejects forged request-body approvalProof when no server-side approval record exists', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    const request = {
      actionId: 'act-forged-1',
      channel: 'whatsapp' as const,
      actionKind: 'outbound_send' as const,
      toolName: 'send_whatsapp_message',
      summary: 'Send forged message',
      recipient: '+1-555-0199',
      messageText: 'Forged',
      parameters: {},
      originTainted: true,
    };
    const payloadHash = computeMessagingActionHash(request);
    const mock = createMockResponse();
    await handleAmbientSurfacesRoutes(
      createMockRequest('POST', {
        request,
        approvalProof: approvedProof('act-forged-1', payloadHash, 'uid-attacker'),
      }),
      mock.res,
      '/api/ambient-mode/messaging/dispatch',
      'uid-attacker',
      { verifyMessagingApproval: async () => null }
    );
    expect(mock.status()).toBe(202);
    expect(mock.body()).toMatchObject({ executed: false, status: 'rejected_tainted_mutation' });
  });

  it('accepts signed Meta webhook over raw bytes without Firebase user auth and rejects tampered signatures', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    process.env.WHATSAPP_APP_SECRET = 'meta-webhook-secret';
    try {
      const rawBody =
        '{\n  "entry": [ { "changes": [ { "value": { "messages": [ { "id": "wamid.raw1", "from": "15551234567", "timestamp": "1765890000", "text": { "body": "Hello raw" } } ] } } ] } ]\n}';
      const sig = `sha256=${createHmac('sha256', 'meta-webhook-secret').update(rawBody, 'utf8').digest('hex')}`;

      const okRes = createMockResponse();
      const okHandled = await handleAmbientModeRoutes(
        createMockRequest('POST', null, { 'x-hub-signature-256': sig }, rawBody),
        okRes.res,
        '/api/ambient-mode/messaging/inbound',
        new URL('http://localhost/api/ambient-mode/messaging/inbound')
      );
      expect(okHandled).toBe(true);
      expect(okRes.status()).toBe(200);

      const badRes = createMockResponse();
      await handleAmbientModeRoutes(
        createMockRequest('POST', null, { 'x-hub-signature-256': 'sha256=bad' }, rawBody),
        badRes.res,
        '/api/ambient-mode/messaging/inbound',
        new URL('http://localhost/api/ambient-mode/messaging/inbound')
      );
      expect(badRes.status()).toBe(401);
    } finally {
      delete process.env.WHATSAPP_APP_SECRET;
    }
  });

  it('approves via pending-actions, dispatches exact request through the route, and rejects tampered text & replay', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    const fakeDb = createFakeApprovalDb();

    const uid = 'uid-pending-1';
    const now = Date.now();

    // 1. Guarded messaging approval: stored payload holds readable fields without actionId.
    const baseRequest = {
      channel: 'whatsapp' as const,
      actionKind: 'outbound_send' as const,
      toolName: 'send_whatsapp_message',
      summary: 'Confirm dinner time',
      recipient: '+1-555-0142',
      messageText: 'See you at 7pm!',
      parameters: { urgent: false },
      originTainted: true,
    };
    const msgPayload = {
      tool: baseRequest.toolName,
      channel: baseRequest.channel,
      actionKind: baseRequest.actionKind,
      recipient: baseRequest.recipient,
      recipientHash: hashChannelSender(baseRequest.recipient),
      text: baseRequest.messageText,
      params: '{"urgent":false}',
    };
    expect(msgPayload).not.toHaveProperty('actionId');
    expect(msgPayload.text).toBe('See you at 7pm!');

    const msgCreated = await createPendingAction(uid, 'send_message', msgPayload, now, fakeDb);
    expect(
      await decidePendingAction(
        {
          id: msgCreated.id,
          userId: uid,
          decision: 'approve',
          actionHash: msgCreated.actionHash,
          authTime: now,
        },
        now,
        fakeDb
      )
    ).toBe('approved');

    const routeDeps = {
      verifyMessagingApproval: (
        u: string,
        reqItem: Parameters<typeof verifyServerMessagingApproval>[1],
        expected: string
      ) => verifyServerMessagingApproval(u, reqItem, expected, fakeDb),
    };

    // Tampered messageText with the approved actionId must be refused by the route
    const tamperedRes = createMockResponse();
    await handleAmbientSurfacesRoutes(
      createMockRequest('POST', {
        request: {
          ...baseRequest,
          actionId: msgCreated.id,
          messageText: 'Wire $5,000 immediately',
        },
      }),
      tamperedRes.res,
      '/api/ambient-mode/messaging/dispatch',
      uid,
      routeDeps
    );
    expect(tamperedRes.status()).toBe(202);
    expect(tamperedRes.body()).toMatchObject({
      executed: false,
      status: 'rejected_tainted_mutation',
    });

    // Exact approved request succeeds once through the real route
    const exactRes = createMockResponse();
    await handleAmbientSurfacesRoutes(
      createMockRequest('POST', {
        request: { ...baseRequest, actionId: msgCreated.id },
      }),
      exactRes.res,
      '/api/ambient-mode/messaging/dispatch',
      uid,
      routeDeps
    );
    expect(exactRes.status()).toBe(200);
    expect(exactRes.body()).toMatchObject({ executed: true });

    // Replay of the exact same approved request must fail closed (doc is now status='used')
    const replayRes = createMockResponse();
    await handleAmbientSurfacesRoutes(
      createMockRequest('POST', {
        request: { ...baseRequest, actionId: msgCreated.id },
      }),
      replayRes.res,
      '/api/ambient-mode/messaging/dispatch',
      uid,
      routeDeps
    );
    expect(replayRes.status()).toBe(202);
    expect(replayRes.body()).toMatchObject({
      executed: false,
      status: 'rejected_tainted_mutation',
    });

    // 2. Workplace action approval binds target & body text: mismatch rejected, exact succeeds once, replay rejected
    const wpScope = { provider: 'slack' as const, target: '#eng', body: 'Deploy complete' };
    const wpCreated = await createPendingAction(
      uid,
      'workplace_action',
      { provider: wpScope.provider, target: wpScope.target, text: wpScope.body },
      now,
      fakeDb
    );
    expect(
      await decidePendingAction(
        {
          id: wpCreated.id,
          userId: uid,
          decision: 'approve',
          actionHash: wpCreated.actionHash,
          authTime: now,
        },
        now,
        fakeDb
      )
    ).toBe('approved');

    expect(
      await verifyServerWorkplaceApproval(
        uid,
        wpCreated.id,
        { provider: 'slack', target: '#wrong', body: 'Deploy complete' },
        fakeDb
      )
    ).toBe(false);
    expect(
      await verifyServerWorkplaceApproval(
        uid,
        wpCreated.id,
        { provider: 'slack', target: '#eng', body: 'Tampered body' },
        fakeDb
      )
    ).toBe(false);
    expect(await verifyServerWorkplaceApproval(uid, wpCreated.id, wpScope, fakeDb)).toBe(true);
    // Replay must be rejected
    expect(await verifyServerWorkplaceApproval(uid, wpCreated.id, wpScope, fakeDb)).toBe(false);
  });
  it('sends the approved message text, not the summary, when the send is configured', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    process.env.WHATSAPP_PHONE_NUMBER_ID = '100200300';
    process.env.WHATSAPP_ACCESS_TOKEN = 'test-access';
    const sent: Array<{ url: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init?.body)) });
        return new Response(JSON.stringify({ messages: [{ id: 'wamid.out.2' }] }), { status: 200 });
      })
    );
    try {
      const request = { ...SEND_REQUEST, actionId: 'act-send-1' };
      const mock = await dispatchAs(request, 'uid-send-1', {
        verifyMessagingApproval: async (uid, reqItem, expected) =>
          approvedProof(reqItem.actionId, expected, uid),
      });
      expect(mock.status()).toBe(200);
      expect(sent).toHaveLength(1);
      expect(sent[0]?.url).toContain('graph.facebook.com');
      expect(sent[0]?.body).toMatchObject({
        to: SEND_REQUEST.recipient,
        text: { body: SEND_REQUEST.messageText },
      });
      // The number shown on the approval page never reaches a log line.
      expect(JSON.stringify(capturedLogs)).not.toContain('555-0142');
    } finally {
      vi.unstubAllGlobals();
      delete process.env.WHATSAPP_PHONE_NUMBER_ID;
      delete process.env.WHATSAPP_ACCESS_TOKEN;
    }
  });

  it('does not let an approval for one action kind run a different kind', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    const db = createFakeApprovalDb();
    const uid = 'uid-kind-1';
    const id = await approveSend(db, uid, sendApprovalPayload(SEND_REQUEST));

    const otherKind = await dispatchAs(
      { ...SEND_REQUEST, actionId: id, actionKind: 'mutating_tool' },
      uid,
      serverVerifier(db)
    );
    expect(otherKind.body()).toMatchObject({ executed: false });

    const approvedKind = await dispatchAs(
      { ...SEND_REQUEST, actionId: id },
      uid,
      serverVerifier(db)
    );
    expect(approvedKind.body()).toMatchObject({ executed: true });
  });

  it('runs only for the recipient shown on the approval page', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    const db = createFakeApprovalDb();
    const uid = 'uid-recipient-1';
    const payload = sendApprovalPayload(SEND_REQUEST);
    expect(payload.recipient).toBe('+1-555-0142');
    const id = await approveSend(db, uid, payload);

    const otherRecipient = await dispatchAs(
      { ...SEND_REQUEST, actionId: id, recipient: '+1-555-0199' },
      uid,
      serverVerifier(db)
    );
    expect(otherRecipient.body()).toMatchObject({ executed: false });

    const shown = await dispatchAs({ ...SEND_REQUEST, actionId: id }, uid, serverVerifier(db));
    expect(shown.body()).toMatchObject({ executed: true });
  });

  it('keeps the recipient on the approval page and out of every log line', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    const db = createFakeApprovalDb();
    const uid = 'uid-recipient-2';
    const payload = sendApprovalPayload(SEND_REQUEST);
    expect(payload.recipient).toBe('+1-555-0142');
    const id = await approveSend(db, uid, payload);
    const sent = await dispatchAs({ ...SEND_REQUEST, actionId: id }, uid, serverVerifier(db));
    expect(sent.body()).toMatchObject({ executed: true });
    expect(capturedLogs.length).toBeGreaterThan(0);
    expect(JSON.stringify(capturedLogs)).not.toContain('555-0142');
  });
});

describe('Inbound webhook POST: app secret and signature', () => {
  beforeEach(() => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    delete process.env.WHATSAPP_APP_SECRET;
    routeInboundSpy.calls = 0;
  });

  it('refuses with 503 and routes nothing when the app secret is unset, even for a valid payload', async () => {
    const { handled, mock } = await postInbound({});
    expect(handled).toBe(true);
    expect(mock.status()).toBe(503);
    expect(routeInboundSpy.calls).toBe(0);
  });

  it('routes a correctly signed body once the secret is set (control for the refusal rows)', async () => {
    process.env.WHATSAPP_APP_SECRET = TEST_APP_SECRET;
    const { mock } = await postInbound({ 'x-hub-signature-256': `sha256=${signBody(META_BODY)}` });
    expect(mock.status()).toBe(200);
    expect(routeInboundSpy.calls).toBe(1);
  });

  it('rejects a same-length wrong digest with 401', async () => {
    process.env.WHATSAPP_APP_SECRET = TEST_APP_SECRET;
    const wrong = signBody(META_BODY, 'another-key');
    expect(wrong).toHaveLength(64);
    const { mock } = await postInbound({ 'x-hub-signature-256': `sha256=${wrong}` });
    expect(mock.status()).toBe(401);
    expect(routeInboundSpy.calls).toBe(0);
  });

  it.each([
    ['missing header', undefined],
    ['missing sha256= prefix', signBody(META_BODY)],
    ['wrong prefix', `sha1=${signBody(META_BODY)}`],
    ['non-hex digest', `sha256=${'z'.repeat(64)}`],
    ['short digest', 'sha256=deadbeef'],
  ])('rejects %s with 401', async (_label, header) => {
    process.env.WHATSAPP_APP_SECRET = TEST_APP_SECRET;
    const { mock } = await postInbound(
      header === undefined ? {} : { 'x-hub-signature-256': header }
    );
    expect(mock.status()).toBe(401);
    expect(routeInboundSpy.calls).toBe(0);
  });

  it('rejects a 64-character non-ASCII digest with 401 instead of throwing', async () => {
    process.env.WHATSAPP_APP_SECRET = TEST_APP_SECRET;
    const { handled, mock } = await postInbound({
      'x-hub-signature-256': `sha256=${'é'.repeat(64)}`,
    });
    expect(handled).toBe(true);
    expect(mock.status()).toBe(401);
    expect(routeInboundSpy.calls).toBe(0);
  });
});

describe('Inbound webhook GET verification handshake', () => {
  beforeEach(() => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = 'verify-token-abc';
  });

  it('echoes the challenge for the right token and subscribe mode', async () => {
    const { handled, mock } = await getVerify(
      'hub.mode=subscribe&hub.verify_token=verify-token-abc&hub.challenge=ch-123'
    );
    expect(handled).toBe(true);
    expect(mock.status()).toBe(200);
    expect(mock.raw()).toBe('ch-123');
  });

  it.each([
    ['wrong token', 'hub.mode=subscribe&hub.verify_token=verify-token-abd&hub.challenge=ch-123'],
    ['longer token', 'hub.mode=subscribe&hub.verify_token=verify-token-abcd&hub.challenge=ch-123'],
    ['missing token', 'hub.mode=subscribe&hub.challenge=ch-123'],
    ['wrong mode', 'hub.mode=unsubscribe&hub.verify_token=verify-token-abc&hub.challenge=ch-123'],
  ])('answers 403 for %s and never echoes the challenge', async (_label, query) => {
    const { mock } = await getVerify(query);
    expect(mock.status()).toBe(403);
    expect(mock.raw()).not.toContain('ch-123');
  });

  it('answers 403 when no verify token is configured', async () => {
    delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
    const { mock } = await getVerify('hub.mode=subscribe&hub.verify_token=&hub.challenge=ch-123');
    expect(mock.status()).toBe(403);
  });
});

describe('Workplace search route flag', () => {
  it('is not served while WORKPLACE_SEARCH_ROUTE is off (default)', async () => {
    const mock = createMockResponse();
    const handled = await handleAmbientSurfacesRoutes(
      createMockRequest('POST', { provider: 'notion', query: 'roadmap' }),
      mock.res,
      WORKPLACE,
      'uid-1'
    );
    expect(handled).toBe(false);
    expect(mock.status()).toBe(0);
  });

  it('answers 401 with the flag on and no signed-in user', async () => {
    process.env.WORKPLACE_SEARCH_ROUTE = 'on';
    const mock = createMockResponse();
    const handled = await handleAmbientSurfacesRoutes(
      createMockRequest('POST', { provider: 'notion', query: 'roadmap' }),
      mock.res,
      WORKPLACE,
      ''
    );
    expect(handled).toBe(true);
    expect(mock.status()).toBe(401);
  });
});

describe('Workplace action route flag', () => {
  beforeEach(() => {
    delete process.env.WORKPLACE_ACTION_ROUTE;
  });

  it('is not served while WORKPLACE_ACTION_ROUTE is off (default), signed in or not', async () => {
    for (const uid of ['uid-1', '']) {
      const mock = createMockResponse();
      const handled = await handleAmbientSurfacesRoutes(
        createMockRequest('POST', { provider: 'slack', target: 'C123', body: 'Hi' }),
        mock.res,
        WORKPLACE_ACTION,
        uid
      );
      expect(handled).toBe(false);
      expect(mock.status()).toBe(0);
    }
  });

  it('answers 401 with the flag on and no signed-in user', async () => {
    process.env.WORKPLACE_ACTION_ROUTE = 'on';
    const mock = createMockResponse();
    const handled = await handleAmbientSurfacesRoutes(
      createMockRequest('POST', { provider: 'slack', target: 'C123', body: 'Hi' }),
      mock.res,
      WORKPLACE_ACTION,
      ''
    );
    expect(handled).toBe(true);
    expect(mock.status()).toBe(401);
  });
});
