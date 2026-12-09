/**
 * Regression tests for #3995:
 * 1. forgetTopic closes matching open loops via the forget-open-loops port.
 * 2. getLoopsReadyForFollowUp deduplicates identical loop wordings.
 * 3. Logs never contain caller names, topic words, or loop text.
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as unknown[][]);
const storedLoops = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock('../../../../utils/safe-logger.js', () => ({
  createLogger: () => ({
    debug: (...a: unknown[]) => logCalls.push(a),
    info: (...a: unknown[]) => logCalls.push(a),
    warn: (...a: unknown[]) => logCalls.push(a),
    error: (...a: unknown[]) => logCalls.push(a),
  }),
  getLogger: () => ({
    debug: (...a: unknown[]) => logCalls.push(a),
    info: (...a: unknown[]) => logCalls.push(a),
    warn: (...a: unknown[]) => logCalls.push(a),
    error: (...a: unknown[]) => logCalls.push(a),
  }),
}));

vi.mock('../../firestore-utils.js', () => ({
  cleanForFirestore: <T>(x: T) => x,
  getFirestoreDb: () => ({
    collection: () => ({
      doc: (uid: string) => ({
        collection: () => ({
          where: () => ({
            orderBy: () => ({
              limit: () => ({
                get: async () => ({
                  docs: [...storedLoops.entries()]
                    .filter(([k, v]) => k.startsWith(`${uid}/`) && v.status === 'open')
                    .map(([, v]) => ({ data: () => v })),
                }),
              }),
            }),
          }),
          doc: (id: string) => ({
            set: async (data: Record<string, unknown>) => {
              storedLoops.set(`${uid}/${id}`, data);
            },
          }),
        }),
      }),
    }),
  }),
}));

vi.mock('../remembered-loops.js', () => ({
  rememberedLoops: async (_uid: string, loops: unknown[]) => loops,
}));

vi.mock('../insight-broker.js', () => ({
  createInsight: vi.fn(async () => undefined),
}));

vi.mock('../../../data-layer/hooks/coaching-hooks.js', () => ({
  onCoachingInsightChange: vi.fn(),
}));

import { forgetTopic, type ForgetStore } from '../../../../memory/recall/forget.js';
import { setForgetOpenLoopsPort } from '../../../../memory/recall/forget-open-loops.js';
import { installForgetOpenLoopsPort } from '../forget-open-loops-adapter.js';
import { getLoopsReadyForFollowUp } from '../open-loops.js';

let seq = 0;
const nextUser = () => `sam-rivera-loop-${++seq}`;

describe('open loops forget-close & deduplication (#3995)', () => {
  beforeEach(() => {
    logCalls.length = 0;
    storedLoops.clear();
    installForgetOpenLoopsPort();
  });

  afterEach(() => {
    setForgetOpenLoopsPort(undefined);
  });

  it('forgetTopic dismisses matching open loops and logs zero PII', async () => {
    const uid = nextUser();
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 86_400_000);
    storedLoops.set(`${uid}/loop-northwind`, {
      id: 'loop-northwind',
      userId: uid,
      type: 'life_event',
      content: 'Follow up on the Northwind interview',
      context: 'Sam Rivera has a Northwind interview with Mia on Friday',
      created: past,
      followUpAfter: past,
      followUpBefore: future,
      status: 'open',
      priority: 8,
      followUpCount: 0,
      relatedTopic: 'Northwind',
    });
    storedLoops.set(`${uid}/loop-biscuit`, {
      id: 'loop-biscuit',
      userId: uid,
      type: 'intention',
      content: 'Take Biscuit to the vet',
      context: 'Biscuit needs an annual checkup',
      created: past,
      followUpAfter: past,
      followUpBefore: future,
      status: 'open',
      priority: 7,
      followUpCount: 0,
    });

    const fakeStore: ForgetStore = {
      facts: async () => [],
      markForgotten: async () => undefined,
      addTopic: async () => 1,
      topics: async () => ['northwind'],
    };

    const result = await forgetTopic(uid, 'Northwind', fakeStore);
    expect(result.kind).toBe('forgotten');
    expect(storedLoops.get(`${uid}/loop-northwind`)?.status).toBe('dismissed');
    expect(storedLoops.get(`${uid}/loop-biscuit`)?.status).toBe('open');

    const ready = await getLoopsReadyForFollowUp(uid);
    expect(ready.map((l) => l.id)).toEqual(['loop-biscuit']);

    const serializedLogs = JSON.stringify(logCalls);
    expect(serializedLogs).not.toContain('Northwind');
    expect(serializedLogs).not.toContain('Sam Rivera');
    expect(serializedLogs).not.toContain('Biscuit');
    expect(serializedLogs).not.toContain('Mia');
  });

  it('getLoopsReadyForFollowUp deduplicates stored duplicate loop wordings keeping highest priority', async () => {
    const uid = nextUser();
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 86_400_000);
    storedLoops.set(`${uid}/dup-low`, {
      id: 'dup-low',
      userId: uid,
      type: 'intention',
      content: 'Call Mia about the weekend plan',
      context: 'Call Mia about the weekend plan',
      created: past,
      followUpAfter: past,
      followUpBefore: future,
      status: 'open',
      priority: 5,
      followUpCount: 0,
      relatedPerson: 'Mia',
    });
    storedLoops.set(`${uid}/dup-high`, {
      id: 'dup-high',
      userId: uid,
      type: 'intention',
      content: 'call mia about the weekend plan!',
      context: 'Call Mia about the weekend plan',
      created: past,
      followUpAfter: past,
      followUpBefore: future,
      status: 'open',
      priority: 9,
      followUpCount: 0,
      relatedPerson: 'Mia',
    });

    const ready = await getLoopsReadyForFollowUp(uid);
    expect(ready).toHaveLength(1);
    expect(ready[0]?.id).toBe('dup-high');
  });
});
