/**
 * The content gates that hold back after a crisis, pinned caller by caller (#4922): the call
 * sheet, the pondered opener, the greeting date and the remembered-call card. Each answer is the one main gave
 * before the shared read moved into safety (this file passes unchanged on both), for a crisis,
 * none, a quiet-only record, a minor-care quiet, this process's quiet, an unreadable history,
 * and no database. The sentient turn directive and the nightly calibration gate joined main
 * reading hadCrisisWithin; their rows pin the same answers through readRecentCrisis.
 */
import type { IncomingMessage, ServerResponse } from 'http';
import type { AuthContext } from '../../../api/auth-middleware.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pathFirestore } from '../../outreach/proactive-channels/__tests__/path-firestore.js';
import {
  holdQuietHere,
  QUIET_ONLY_SOURCE,
  releaseQuietHere,
} from '../../human-transfer/crisis-signals.js';

const h = vi.hoisted(() => ({ db: null as unknown, listed: 0 }));

vi.mock('../../../utils/firestore-utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getFirestoreDb: () => h.db,
}));
vi.mock('../../../intelligence/pondering/pondering-reader.js', () => ({
  readPonderingForGreeting: async () => ({ followUp: { text: 'How was the trip?', basis: 's1' } }),
}));
vi.mock('../../../memory/recall/forget.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  forgottenTopicsOrNull: async () => [],
}));
vi.mock('../../../memory/recall/memory-control.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listRemembered: async () => {
    h.listed += 1;
    return [];
  },
}));

const { callSheetPorts } = await import('../../../agents/multi-agent/call-sheet/wiring.js');
const { ponderingForOpener } = await import('../../../intelligence/pondering/pondering-opener.js');
const { handleCallRememberedRoute } = await import('../../../api/routes/call-remembered.js');
const { dateFor } = await import('../../../agents/multi-agent/greeting-date.js');
const { buildSentientTurnDirective } =
  await import('../../sentient-loop/closed-loop-orchestrator.js');
const { checkCalibrationEligibility } =
  await import('../../sentient-calibration/calibration-store.js');

const UID = 'u-gates';
const NOW = new Date('2026-11-20T15:00:00Z');
const at = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
const CRISIS = { severity: 9, suicidalIdeation: true };

type State = 'crisis' | 'none' | 'quietOnly' | 'minorHold' | 'heldHere' | 'error' | 'noDb';
const STATES: State[] = ['crisis', 'none', 'quietOnly', 'minorHold', 'heldHere', 'error', 'noDb'];

function dbFor(state: State): unknown {
  if (state === 'noDb') return null;
  if (state === 'error') {
    return {
      collection: () => {
        throw new Error('firestore down');
      },
    };
  }
  const docs = new Map<string, Record<string, unknown>>();
  const signal = `bogle_users/${UID}/crisis_signals/s1`;
  if (state === 'crisis') docs.set(signal, { timestamp: at(2), signals: CRISIS });
  if (state === 'quietOnly') {
    docs.set(signal, { timestamp: at(2), signals: CRISIS, source: QUIET_ONLY_SOURCE });
  }
  if (state === 'minorHold') {
    docs.set(`minor_care_holds/${UID}`, { quietUntil: NOW.getTime() + 86_400_000 });
  }
  return pathFirestore(docs);
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.stubEnv('MEMORY_VIEW', 'on');
  h.listed = 0;
});
afterEach(() => {
  releaseQuietHere(UID);
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function setUp(state: State): void {
  h.db = dbFor(state);
  if (state === 'heldHere') holdQuietHere(UID, NOW.getTime() + 60_000);
}

// main's answers, per state. Only `none` lets content through, except the card with no database.
// prettier-ignore
const SHEET_HOLDS: Record<State, boolean> = {
  crisis: true, none: false, quietOnly: true, minorHold: true, heldHere: true, error: true, noDb: true,
};
// prettier-ignore
const CARD_READS: Record<State, number> = {
  crisis: 0, none: 1, quietOnly: 0, minorHold: 0, heldHere: 0, error: 0, noDb: 1,
};

/** A fictional date two days out, through dateFor's own crisis read (no recentCrisis dep). */
const dateDue = {
  id: 'wd_gate',
  subject: 'Priya',
  subjectKind: 'person',
  relation: 'sister',
  subjectKey: 'person:priya',
  attribute: 'event',
  value: 'visit', // prettier-ignore
  observedAt: '2026-11-01T18:00:00Z',
  validFrom: '2026-11-01T18:00:00Z',
  validTo: null,
  confidence: 0.9,
  source: { kind: 'summary', sessionId: 's0' }, // prettier-ignore
  kind: 'event',
  recurrence: 'once',
  needsConfirmation: false,
  eventDate: '2026-11-22',
};
const dateStore = {
  listOpen: async () => [dateDue],
  listRaisedSince: async () => [],
  apply: async () => undefined,
};

describe('the content gates answer as main did', () => {
  it.each(STATES)('call sheet, %s', async (state) => {
    setUp(state);
    expect(await callSheetPorts().recentCrisis(UID)).toBe(SHEET_HOLDS[state]);
  });

  it.each(STATES.filter((s) => s !== 'noDb'))('pondered opener, %s', async (state) => {
    setUp(state);
    const ask = await ponderingForOpener(h.db as never, UID, {
      now: NOW,
      env: { PONDERING: 'on' },
    });
    expect(ask?.text).toBe(state === 'none' ? 'How was the trip?' : undefined);
  });

  it.each(STATES)('greeting date, %s', async (state) => {
    setUp(state);
    vi.stubEnv('DATES_IN_HELLO', 'on');
    const picked = await dateFor(
      { userId: UID, sessionId: `gate-${state}`, zone: 'UTC' },
      { now: () => NOW, store: dateStore as never, mark: async () => undefined, forgotten: async () => [] } // prettier-ignore
    );
    expect(picked?.factId).toBe(state === 'none' ? 'wd_gate' : undefined);
  });

  it.each(STATES)('remembered-call card, %s', async (state) => {
    setUp(state);
    let body = '';
    const res = {
      writeHead: () => res,
      end: (b: string) => void (body = b),
    } as unknown as ServerResponse;
    const url = new URL(`http://x/api/memories/from-call?since=${NOW.getTime() - 3_600_000}`);
    await handleCallRememberedRoute({ method: 'GET' } as IncomingMessage, res, url.pathname, url, {
      authenticate: async (): Promise<AuthContext> => ({
        userId: UID,
        authMethod: 'firebase',
        isAdmin: false,
        isDevMode: false,
      }),
      now: () => NOW,
    });
    expect(JSON.parse(body)).toEqual({ items: [] });
    expect(h.listed).toBe(CARD_READS[state]);
  });

  it.each(STATES)('sentient turn directive, %s', async (state) => {
    setUp(state);
    const result = await buildSentientTurnDirective({
      safetyHold: false,
      userId: UID,
      db: h.db as never,
      backgroundHoldReader: async () => false,
      now: NOW,
      env: { SENTIENT_CLOSED_LOOP_ENGINE: 'on' },
    });
    expect(result?.suppressed === true && result.reason === 'crisis_or_minor_hold').toBe(
      SHEET_HOLDS[state]
    );
  });

  it.each(STATES)('nightly calibration gate, %s', async (state) => {
    setUp(state);
    const gate = await checkCalibrationEligibility(h.db as never, UID, {
      held: async () => false,
      now: NOW,
    });
    const reason = gate.ok ? 'ok' : gate.reason;
    // `none` gets past the crisis read to the next gate: the fake has no life-outcomes doc.
    const expected = state === 'none' ? 'erased' : state === 'noDb' ? 'db_unavailable' : 'crisis_quiet_window'; // prettier-ignore
    expect(reason).toBe(expected);
  });
});
