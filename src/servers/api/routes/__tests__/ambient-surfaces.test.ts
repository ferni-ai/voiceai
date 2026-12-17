import { createHmac } from 'node:crypto';
import type { Firestore } from '@google-cloud/firestore';
import { Readable } from 'stream';
import type { IncomingMessage, ServerResponse } from 'http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import {
  createPendingAction,
  decidePendingAction,
} from '../../../../services/approvals/pending-actions.js';
import { computeMessagingActionHash } from '../../../../services/messaging/unified-bus.js';
import {
  verifyServerMessagingApproval,
  verifyServerWorkplaceApproval,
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

function createMockResponse(): { res: ServerResponse; status: () => number; body: () => unknown } {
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
  };
}

describe('Ambient Surfaces HTTP routes (flag-off parity and zero-PII logging)', () => {
  beforeEach(() => {
    capturedLogs.length = 0;
    delete process.env.IOS_SENSOR_PACK;
    delete process.env.LIVEKIT_VISION_TRACK;
    delete process.env.MESSAGING_WHATSAPP_RCS;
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

  it('logs >= 1 hit on ambient-surfaces-routes with zero PII during an approved dispatch', async () => {
    process.env.MESSAGING_WHATSAPP_RCS = '1';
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
        verifyMessagingApproval: async (uid, actionId, expected) =>
          uid === 'uid-sam-rivera' && actionId === 'act-route-1' && expected === payloadHash
            ? {
                actionId,
                payloadHash: expected,
                approved: true,
                approvedByUserId: uid,
                expiresAtIso: '2027-01-01T00:00:00.000Z',
              }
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
        approvalProof: {
          actionId: 'act-forged-1',
          payloadHash,
          approved: true,
          approvedByUserId: 'uid-attacker',
          expiresAtIso: '2027-01-01T00:00:00.000Z',
        },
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
    delete process.env.WHATSAPP_APP_SECRET;
  });

  it('creates, approves, and consumes messaging & workplace approvals once via pending-actions and rejects replay', async () => {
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
    const fakeDb = {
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

    const uid = 'uid-pending-1';
    const now = Date.now();

    // 1. Guarded messaging approval: create -> approve -> consume succeeds once, second use rejected
    const payloadHash = 'sha256_expected_msg_hash';
    const msgCreated = await createPendingAction(uid, 'send_message', { payloadHash }, now, fakeDb);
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

    const proof = await verifyServerMessagingApproval(uid, msgCreated.id, payloadHash, fakeDb);
    expect(proof).toMatchObject({
      actionId: msgCreated.id,
      payloadHash,
      approved: true,
      approvedByUserId: uid,
    });
    // Replay must fail closed (doc is now marked status='used')
    expect(await verifyServerMessagingApproval(uid, msgCreated.id, payloadHash, fakeDb)).toBeNull();

    // 2. Workplace action approval: create -> approve -> mismatched target rejected -> exact target succeeds once -> replay rejected
    const wpCreated = await createPendingAction(
      uid,
      'workplace_action',
      { provider: 'slack', target: '#eng' },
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
        { provider: 'slack', target: '#wrong' },
        fakeDb
      )
    ).toBe(false);
    expect(
      await verifyServerWorkplaceApproval(
        uid,
        wpCreated.id,
        { provider: 'slack', target: '#eng' },
        fakeDb
      )
    ).toBe(true);
    // Replay must be rejected
    expect(
      await verifyServerWorkplaceApproval(
        uid,
        wpCreated.id,
        { provider: 'slack', target: '#eng' },
        fakeDb
      )
    ).toBe(false);
  });
});
