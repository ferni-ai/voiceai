/**
 * The outreach content gates after a crisis (#4922): the promise check-in and the pondered
 * note go out only when the crisis history is known to be clear. Each answer is main's from
 * before the read moved into safety (this file passes unchanged on both): a crisis, a
 * quiet-only record, a minor-care quiet, this process's quiet, or a crisis read that fails
 * while every other read works all send nothing; no database sends nothing. Fictional caller.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from './path-firestore.js';
import {
  holdQuietHere,
  QUIET_ONLY_SOURCE,
  releaseQuietHere,
} from '../../../human-transfer/crisis-signals.js';

const h = vi.hoisted(() => ({ db: null as unknown }));

vi.mock('../../../superhuman/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => h.db,
}));
vi.mock('../../../../memory/recall/forget.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forgottenTopicsOrNull: async () => [],
}));
vi.mock('../../../platform/cohort-flags.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  flagForUser: async () => undefined,
}));

const { collectTriggers } = await import('../triggers.js');
const { ponderedTriggers } = await import('../pondered-triggers.js');

const USER = 'member-quiet-gate';
const U = `bogle_users/${USER}`;
const HOUR = 3_600_000;
const NOW = new Date('2026-11-10T19:00:00Z');
const START = Date.parse('2026-11-08T20:00:00Z');
const CRISIS = { severity: 9, suicidalIdeation: true };

type State = 'crisis' | 'none' | 'quietOnly' | 'minorHold' | 'heldHere' | 'error' | 'noDb';
const STATES: State[] = ['crisis', 'none', 'quietOnly', 'minorHold', 'heldHere', 'error', 'noDb'];

/** Every read works except a collection named `name`, which throws. */
function failingOn(db: object, name: string): object {
  const wrap = (node: object): object =>
    new Proxy(node, {
      get(target, prop) {
        const value = Reflect.get(target, prop) as unknown;
        if (prop === 'collection') {
          return (n: string) => {
            if (n === name) throw new Error('crisis read failed');
            return wrap((target as { collection: (n: string) => object }).collection(n));
          };
        }
        if (prop === 'doc') {
          return (id: string) => wrap((target as { doc: (id: string) => object }).doc(id));
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  return wrap(db);
}

function seed(state: State): void {
  if (state === 'noDb') {
    h.db = null;
    return;
  }
  const docs = new Map<string, Record<string, unknown>>();
  const madeAt = new Date(NOW.getTime() - 48 * HOUR).toISOString();
  docs.set(`${U}/ferni_commitments/p1`, { type: 'check_in', outcome: 'open', commitment: 'check in', madeAt, relatedTopic: 'the Denver move' }); // prettier-ignore
  docs.set(`${U}/predictive_intelligence/pondering`, {
    followUps: [{ text: 'How did signing the Denver lease go?', when: '2026-11-10', basis: 's1' }],
    thinkingOf: [],
  });
  docs.set(`${U}/summaries/s1`, { sessionId: `session-x-${START}`, timestamp: new Date(START + 900_000).toISOString() }); // prettier-ignore
  const conv = `${U}/conversations/conv_${START + 900}_ab`;
  docs.set(conv, { turnCount: 1 });
  docs.set(`${conv}/turns/t0`, { role: 'user', content: 'I sign the Denver lease on Tuesday' });
  const signal = `${U}/crisis_signals/s1`;
  const at = new Date(NOW.getTime() - 2 * 86_400_000).toISOString();
  if (state === 'crisis') docs.set(signal, { timestamp: at, signals: CRISIS });
  if (state === 'quietOnly') {
    docs.set(signal, { timestamp: at, signals: CRISIS, source: QUIET_ONLY_SOURCE });
  }
  if (state === 'minorHold') {
    docs.set(`minor_care_holds/${USER}`, { quietUntil: NOW.getTime() + 86_400_000 });
  }
  if (state === 'heldHere') holdQuietHere(USER, NOW.getTime() + 60_000);
  const db = pathFirestore(docs);
  h.db = state === 'error' ? failingOn(db, 'crisis_signals') : db;
}

beforeEach(() => vi.stubEnv('OUTREACH_PONDERED_NOTES', 'on'));
afterEach(() => {
  releaseQuietHere(USER);
  vi.unstubAllEnvs();
});

describe('outreach goes out only when the crisis history is known to be clear', () => {
  it.each(STATES)('promise check-in, %s', async (state) => {
    seed(state);
    const sent = (await collectTriggers(USER, { now: NOW, localHour: 15 })).filter(
      (t) => t.kind === 'promise'
    );
    expect(sent.length).toBe(state === 'none' ? 1 : 0);
  });

  it.each(STATES)('pondered note, %s', async (state) => {
    seed(state);
    const sent = await ponderedTriggers(USER, { name: 'Robin' }, NOW, 'Etc/UTC');
    expect(sent.length).toBe(state === 'none' ? 1 : 0);
  });
});
