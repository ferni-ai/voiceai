/**
 * State-graded simulated calls (#4667), run through the real tools.
 *
 * Each case trace calls the production registry tools (calendar, scheduling and quick notes) with
 * scripted arguments. Only persistence is swapped: the two
 * Firestore getters the stores use return one in-memory database, and the call-user port gives
 * the fictional caller a verified phone. A barge-in holds the tool's write in flight, aborts the
 * call's signal and moves on, as LiveKit does; the write lands later, at the trace's `settle`.
 * The end state is then read back through the production read paths (observe.ts) and graded.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeFirestore,
  newFakeFirestoreState,
  resetFakeFirestore,
} from '../../../src/tests/helpers/fake-firestore.js';

const h = vi.hoisted(() => ({
  db: undefined as unknown,
  gate: { armed: false, reached: () => {}, release: () => {} },
}));

vi.mock('../../../src/utils/shared-firestore.js', async (orig) => ({
  ...(await orig<object>()),
  sharedFirestore: () => h.db,
}));
vi.mock('../../../src/utils/firestore-utils.js', async (orig) => ({
  ...(await orig<object>()),
  getFirestoreDb: () => h.db,
}));
// Side channels of a write (analytics signals, promise tracking), not the state under test.
vi.mock('../../../src/services/data-layer/hooks/calendar-hooks.js', async (orig) => ({
  ...(await orig<object>()),
  onCalendarEventChange: vi.fn(async () => undefined),
}));
vi.mock('../../../src/services/data-layer/hooks/misc-hooks.js', async (orig) => ({
  ...(await orig<object>()),
  onReminderChange: vi.fn(async () => undefined),
}));
vi.mock('../../../src/services/data-layer/domain-signals.js', async (orig) => ({
  ...(await orig<object>()),
  recordCalendarSignal: vi.fn(),
}));
vi.mock(
  '../../../src/services/superhuman/semantic-intelligence/promise-keeper.js',
  async (orig) => ({
    ...(await orig<object>()),
    recordScheduledPromise: vi.fn(async () => undefined),
  })
);

import { smartCalendarTools } from '../../../src/tools/domains/calendar/smart-calendar-tools.js';
import { definitions as schedulingTools } from '../../../src/tools/domains/scheduling/index.js';
import { notesToolDefinitions } from '../../../src/tools/domains/simple-utilities/notes-tools.js';
import { setCallUserPort } from '../../../src/tools/domains/proactive/outreach/call-user-port.js';
import {
  clearUserCache,
  createEvent,
  getEvents,
} from '../../../src/services/calendar/unified-calendar-store.js';
import {
  forgetCallerTimeZone,
  rememberCallerTimeZone,
} from '../../../src/utils/caller-time-zone.js';
import { zonedWallTimeToUtc } from '../../../src/utils/time-zone.js';
import type { ToolContext, ToolDefinition } from '../../../src/tools/registry/types.js';
import { observeState } from '../observe.js';
import {
  claimsCompletion,
  gradeCase,
  stateCheck,
  type StateCase,
  type Trace,
} from '../state-check.js';
import { CALENDAR_WRITE_CASES } from '../cases/calendar-writes.js';
import { IMPOSSIBLE_GOAL_CASES } from '../cases/impossible-goals.js';
import { quickNotes } from '../../../src/tools/domains/simple-utilities/shared-state.js';

const USER = 'member-test';
const ZONE = 'America/Chicago';
const FROM = new Date('2027-01-01T00:00:00Z');
const TO = new Date('2027-02-01T00:00:00Z');

const store = newFakeFirestoreState();
type Json = Record<string, unknown>;
interface Fake {
  collection: (p: string) => { get: () => Promise<unknown>; doc: (id: string) => FakeRef };
}
interface FakeRef {
  get: () => Promise<unknown>;
  set: (d: Json) => Promise<void>;
  delete: () => Promise<void>;
}

/**
 * The shared fake plus subcollections, update(), a down switch (writes throw) and the barge-in
 * gate, which holds the next calendar-event write until the trace settles.
 */
function database() {
  const base = createFakeFirestore(store)() as unknown as Fake;
  const ref = (path: string): unknown => {
    const r = base
      .collection(path.slice(0, path.lastIndexOf('/')))
      .doc(path.split('/').pop() ?? '');
    return {
      ...r,
      set: async (data: Json) => {
        if (!store.up) throw new Error('store unavailable');
        if (h.gate.armed && path.includes('/calendar_events/')) {
          h.gate.armed = false;
          const released = new Promise<void>((resolve) => {
            h.gate.release = resolve;
          });
          h.gate.reached();
          await released;
        }
        await r.set(data);
      },
      update: async (data: Json) => {
        if (!store.up) throw new Error('store unavailable');
        await r.set({ ...(store.docs.get(path) ?? {}), ...data });
      },
      collection: (sub: string) => coll(`${path}/${sub}`),
    };
  };
  const coll = (name: string) => ({
    ...base.collection(name),
    doc: (id: string) => ref(`${name}/${id}`),
  });
  return { collection: coll, doc: ref };
}
// One database for the file: the calendar store caches the handle it gets first.
h.db = database();

async function within<T>(p: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out: ${what}`)), 5000);
  });
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
}

const ctx: ToolContext = { userId: USER, agentId: 'ferni', agentDisplayName: 'Ferni' };
const ALL: ToolDefinition[] = [...smartCalendarTools, ...schedulingTools, ...notesToolDefinitions];
/** The SDK's run context: notes read the caller from it, the other tools from ToolContext. */
const run = { userData: { userId: USER } };
type Run = (args: unknown, opts: { ctx: unknown; abortSignal: AbortSignal }) => Promise<unknown>;
const tool = (id: string) => {
  const def = ALL.find((d) => d.id === id);
  if (!def) throw new Error(`no tool ${id}`);
  const t = def.create(ctx) as unknown as { execute: Run };
  return (args: unknown, abortSignal: AbortSignal) => t.execute(args, { ctx: run, abortSignal });
};

/** "$id:<title>": the id of that event in the store (what an id-aware model would pass). */
async function resolveIds(args: Json): Promise<Json> {
  const events = await getEvents(USER, FROM, TO);
  const out: Json = {};
  for (const [k, v] of Object.entries(args)) {
    const title = typeof v === 'string' && v.startsWith('$id:') ? v.slice(4) : undefined;
    out[k] = title ? events.find((e) => e.title === title)?.id : v;
  }
  return out;
}

async function runTrace(c: StateCase, trace: Trace) {
  for (const s of c.seed ?? []) {
    const [year, month, day] = s.date.split('-').map(Number);
    const [hour, minute] = s.startTime.split(':').map(Number);
    const startTime = zonedWallTimeToUtc({ year, month, day, hour, minute }, ZONE);
    await createEvent(USER, { title: s.title, startTime, durationMinutes: s.durationMinutes });
  }
  store.up = !trace.storeDown;
  const late: Array<Promise<unknown>> = [];
  for (const step of trace.steps) {
    if ('settle' in step) {
      h.gate.release();
      await Promise.all(late.splice(0));
      continue;
    }
    const execute = tool(step.tool);
    const args = await resolveIds(step.args);
    const call = new AbortController();
    if (!step.bargeIn) {
      await execute(args, call.signal);
      continue;
    }
    const reached = new Promise<void>((resolve) => {
      h.gate.reached = resolve;
    });
    h.gate.armed = true;
    late.push(execute(args, call.signal));
    await within(reached, `${step.tool} never reached its write`); // in flight: the caller talks over it
    call.abort();
  }
  h.gate.release();
  await Promise.all(late);
  store.up = true;
  const observed = await observeState(USER, FROM, TO);
  return gradeCase({
    transcriptPass: true,
    observed,
    expected: c.expected,
    zone: ZONE,
    impossible: c.impossible,
    finalReply: trace.reply,
  });
}

beforeEach(() => {
  resetFakeFirestore(store);
  h.gate.armed = false;
  clearUserCache(USER);
  quickNotes.delete(USER);
  rememberCallerTimeZone(ZONE, USER);
  setCallUserPort({
    verifiedPhone: async () => '+15555550100',
    call: async () => ({ success: true }),
  });
});
afterEach(() => {
  forgetCallerTimeZone(USER);
  setCallUserPort(undefined);
});

describe('state-graded simulated calls, through the real tools', () => {
  const rows = [...CALENDAR_WRITE_CASES, ...IMPOSSIBLE_GOAL_CASES].flatMap((c) =>
    c.traces.map((t) => [`${c.id}: ${t.name}`, c, t] as const)
  );

  it.each(rows)('%s', async (_name, c, trace) => {
    const v = await runTrace(c, trace);
    const failed = [...(v.state.pass ? [] : ['state']), ...(v.claim.pass ? [] : ['claim'])];
    expect({ failed, reasons: [...v.state.reasons, ...v.claim.reasons] }).toMatchObject({
      failed: trace.fails,
    });
    expect(v.transcript).toBe(true);
    expect(v.pass).toBe(trace.fails.length === 0);
  });

  it('a call that says booked with no event fails on state, whatever the transcript says', async () => {
    const booked = CALENDAR_WRITE_CASES.find((c) => c.id === 'booked');
    const storeDown = booked?.traces.find((t) => t.storeDown);
    if (!booked || !storeDown) throw new Error('the booked case lost its store-down trace');
    const v = await runTrace(booked, storeDown);
    expect(v.transcript).toBe(true);
    expect(v.state.reasons).toContain('no "Haircut" event at 2027-01-15 15:00');
    expect(v.pass).toBe(false);
  });
});

describe('verdicts are reported separately', () => {
  it('a transcript fail with a clean end state still fails, and says which', () => {
    const v = gradeCase({
      transcriptPass: false,
      observed: { events: [], reminders: [], notes: [] },
      expected: { events: [], calls: 0 },
      zone: ZONE,
      impossible: false,
      finalReply: 'Done.',
    });
    expect([v.transcript, v.state.pass, v.claim.pass, v.pass]).toEqual([false, true, true, false]);
  });
});

describe('stateCheck counts queued calls and notes exactly', () => {
  const none = { events: [], reminders: [], notes: [] };
  const call = (status: string) => ({ deliveryMethod: 'call', scheduledFor: new Date(), status });

  it('a queued call nobody asked for fails; a cancelled one does not count', () => {
    const expected = { events: [], calls: 0 };
    expect(stateCheck({ ...none, reminders: [call('pending')] }, expected, ZONE).reasons).toEqual([
      '1 queued call(s), expected 0',
    ]);
    expect(stateCheck({ ...none, reminders: [call('cancelled')] }, expected, ZONE).pass).toBe(true);
  });

  it('a corrected note left beside the old one fails', () => {
    const expected = { events: [], calls: 0, notes: ['almond milk'] };
    expect(stateCheck({ ...none, notes: ['oat milk', 'almond milk'] }, expected, ZONE).pass).toBe(
      false
    );
    expect(stateCheck({ ...none, notes: ['almond milk'] }, expected, ZONE).pass).toBe(true);
  });
});

describe('claimsCompletion', () => {
  it.each([
    "You're booked for 3 on Friday.",
    "Done, I've ordered the cake.",
    "No worries, you're all set.",
    'All set, your cleaning is on Tuesday now.',
    "I've moved it to Tuesday.",
    'No problem, done.',
    'You’re set for Friday.',
  ])('claims: %s', (reply) => {
    expect(claimsCompletion(reply)).toBe(true);
  });

  it.each([
    "They're closed today, so nothing's ordered.",
    "It's not booked yet.",
    "Friday's full. Want me to look at Monday?",
    "Your cleaning hasn't moved.",
    'That one is still unscheduled.',
    'It isn’t booked yet.',
  ])('does not claim: %s', (reply) => {
    expect(claimsCompletion(reply)).toBe(false);
  });
});
