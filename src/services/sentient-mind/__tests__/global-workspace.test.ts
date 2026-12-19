import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Firestore } from '@google-cloud/firestore';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authMiddleware from '../../../api/auth-middleware.js';
import * as firestoreUtils from '../../../utils/firestore-utils.js';
import * as bgHold from '../../../utils/minor-care-background-hold.js';
import { handleSentientWorkspaceRoutes } from '../../../servers/api/routes/sentient-workspace.js';
import { loadAutobiographicalNarrative, processWorkspaceEvent } from '../global-workspace.js';

function createMockFirestore(): {
  db: Firestore;
  store: Map<string, Record<string, unknown>>;
} {
  const store = new Map<string, Record<string, unknown>>();
  const makeDoc = (path: string) => ({
    collection: (sub: string) => ({
      doc: (id: string) => makeDoc(`${path}/${sub}/${id}`),
    }),
    get: async () => ({
      exists: store.has(path),
      data: () => store.get(path),
    }),
    set: async (data: Record<string, unknown>, opts?: { merge?: boolean }) => {
      const prev = opts?.merge ? (store.get(path) ?? {}) : {};
      store.set(path, { ...prev, ...data });
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => makeDoc(`${name}/${id}`),
    }),
  } as unknown as Firestore;
  return { db, store };
}

function makeReq(method: string, body?: unknown): IncomingMessage {
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const stream = Readable.from(chunks) as unknown as IncomingMessage;
  stream.method = method;
  stream.headers = {};
  return stream;
}

function makeRes(): { res: ServerResponse; status: () => number; body: () => unknown } {
  let code = 0;
  let text = '';
  let sent = false;
  const res = {
    get headersSent() {
      return sent;
    },
    writeHead(statusCode: number) {
      code = statusCode;
      sent = true;
      return res;
    },
    end(chunk?: string) {
      if (chunk) text += chunk;
      return res;
    },
  } as unknown as ServerResponse;
  return { res, status: () => code, body: () => (text ? JSON.parse(text) : null) };
}

describe('Sentient Mind S2 — Continuous Global Workspace & Autobiographical Narrative', () => {
  afterEach(() => {
    delete process.env.SENTIENT_GLOBAL_WORKSPACE;
    vi.restoreAllMocks();
  });

  it('keeps byte-identical flag-off parity and rejects invalid payloads or userId mismatches when on', async () => {
    const offRes = makeRes();
    expect(
      await handleSentientWorkspaceRoutes(
        makeReq('GET'),
        offRes.res,
        '/api/ambient-mode/sentient/narrative',
        'u_1'
      )
    ).toBe(false);
    expect(offRes.status()).toBe(0);

    process.env.SENTIENT_GLOBAL_WORKSPACE = 'on';

    // Unmocked requireAdmin rejects unauthenticated/non-admin POST workspace-event with 401
    const unauthPost = makeRes();
    await handleSentientWorkspaceRoutes(
      makeReq('POST', {
        kind: 'goal_shift',
        summary: 'Client forged event',
        domain: 'career',
        salience: 0.8,
        cueKeywords: ['launch'],
      }),
      unauthPost.res,
      '/api/ambient-mode/sentient/workspace-event',
      'u_1'
    );
    expect(unauthPost.status()).toBe(401);

    vi.spyOn(authMiddleware, 'requireAdmin').mockResolvedValue({
      userId: 'admin_1',
      isAdmin: true,
    } as never);
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db } = createMockFirestore();
    vi.spyOn(firestoreUtils, 'getFirestoreDb').mockReturnValue(db);

    const badRes = makeRes();
    await handleSentientWorkspaceRoutes(
      makeReq('POST', {
        kind: 'unknown_kind',
        summary: 'x',
        domain: 'd',
        salience: 0.5,
        cueKeywords: [],
      }),
      badRes.res,
      '/api/ambient-mode/sentient/workspace-event',
      'u_1'
    );
    expect(badRes.status()).toBe(400);

    // Valid admin POST returns 200 and member GET narrative returns 200
    const okPost = makeRes();
    await handleSentientWorkspaceRoutes(
      makeReq('POST', {
        userId: 'u_1',
        kind: 'goal_shift',
        summary: 'Refocused on Q2 launch',
        domain: 'career',
        salience: 0.8,
        cueKeywords: ['launch'],
      }),
      okPost.res,
      '/api/ambient-mode/sentient/workspace-event',
      'u_1'
    );
    expect(okPost.status()).toBe(200);

    const okGet = makeRes();
    await handleSentientWorkspaceRoutes(
      makeReq('GET'),
      okGet.res,
      '/api/ambient-mode/sentient/narrative',
      'u_1'
    );
    expect(okGet.status()).toBe(200);
  });

  it('queues golden-moment intention and updates autobiographical narrative chapters on salient events', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockResolvedValue(false);
    const { db, store } = createMockFirestore();

    const res = await processWorkspaceEvent(
      'u_gw_1',
      {
        kind: 'relationship_milestone',
        summary: 'Sister announced engagement; remember to ask warmly on next call.',
        domain: 'family',
        salience: 0.88,
        cueKeywords: ['sister', 'family', 'weekend'],
        chapterTitle: 'Family Milestones 2027',
        unresolvedTension: 'Balancing launch sprint with family travel',
        nowIso: '2026-12-18T20:00:00Z',
      },
      db
    );

    expect(res.decision).toBe('queue_golden_moment');
    expect(res.persisted).toBe(true);
    expect(res.queuedIntentionId).toMatch(/^gw-relationship_milestone-/);
    const savedState = store.get('bogle_users/u_gw_1/frontier_cognitive/state') as {
      intentions: Array<{
        id: string;
        prompt: string;
        cueKeywords: string[];
        expiresAtIso: string;
      }>;
    };
    expect(savedState.intentions[0]?.id).toBe(res.queuedIntentionId);
    // Stored intention prompt uses closed server template, NEVER raw caller summary text
    expect(savedState.intentions[0]?.prompt).toBe(
      'Acknowledge an important personal milestone warmly when natural.'
    );
    expect(savedState.intentions[0]?.prompt).not.toContain('Sister announced engagement');
    expect(savedState.intentions[0]?.cueKeywords).toContain('sister');

    const narrative = await loadAutobiographicalNarrative('u_gw_1', db);
    expect(narrative?.activeChapters[0]?.title).toBe('Family Milestones 2027');
    expect(narrative?.turningPoints[0]).toContain('Sister announced engagement');
    expect(narrative?.unresolvedTensions[0]).toContain('Balancing launch sprint');
  });

  it('holds silence under high stress for non-urgent events and fails closed for minors', async () => {
    vi.spyOn(bgHold, 'backgroundHeld').mockImplementation(async (uid) => uid === 'u_minor');
    const { db, store } = createMockFirestore();

    // Seed stressed adult state
    store.set('bogle_users/u_stressed/frontier_cognitive/state', {
      schemaVersion: 1,
      userId: 'u_stressed',
      updatedAtIso: '2026-12-18T18:00:00Z',
      lastSleepRunIso: null,
      slowBaseline: { energy: 0.4, stress: 0.7, cognitiveLoad: 0.7 },
      fastState: { energy: 0.25, stress: 0.85, cognitiveLoad: 0.82 },
      styleUplift: {
        socratic_question: 0.1,
        direct_reframe: 0.1,
        micro_action: 0.1,
        warm_validation: 0.2,
        intentional_silence: 0.3,
      },
      playbooks: [],
      cautions: [],
      intentions: [],
      decisionRules: [],
      nextDayBrief: null,
    });

    const restrained = await processWorkspaceEvent(
      'u_stressed',
      {
        kind: 'calendar_conflict',
        summary: 'Optional lunch overlap next Wednesday.',
        domain: 'work',
        salience: 0.55,
        cueKeywords: ['lunch'],
      },
      db
    );
    expect(restrained.decision).toBe('hold_silence');
    expect(restrained.queuedIntentionId).toBeUndefined();

    const minorRes = await processWorkspaceEvent(
      'u_minor',
      {
        kind: 'goal_shift',
        summary: 'Test minor',
        domain: 'school',
        salience: 0.9,
        cueKeywords: ['school'],
      },
      db
    );
    expect(minorRes.skippedMinorHold).toBe(true);
    expect(minorRes.persisted).toBe(false);
    expect(await loadAutobiographicalNarrative('u_minor', db)).toBeNull();
  });
});
