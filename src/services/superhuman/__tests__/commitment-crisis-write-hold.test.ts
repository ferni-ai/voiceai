/**
 * A crisis-held call keeps nothing the caller says as a plan, pattern, journal entry or gratitude:
 * the commitment document, the semantic index, calendar blocks and sync, and the follow-up
 * outreach all stay untouched, whether the model calls the tool or the semantic router runs it.
 * The hold is session-keyed (crisis-memory-hold.ts), so each writer asks write-hold.ts with the
 * call's session; a write that names none is held while one of the owner's calls is crisis-held.
 * A save made while the call's crisis read is still running waits for it (bounded): it lands when
 * the read settles clean, keeps nothing when the read holds the call or never settles.
 * Only Firestore and the side-effect modules are faked; the same calls write on a call that is
 * not held. Every id below is invented.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolContext, ToolDefinition } from '../../../tools/registry/types.js';

const writes = vi.hoisted(() => [] as string[]);
const fx = vi.hoisted(() => ({
  indexed: [] as string[],
  outreach: [] as string[],
  calendar: [] as string[],
  patterns: [] as string[],
  journal: [] as string[],
}));
const routed = vi.hoisted(() => new Map<string, unknown>());

const doc = {
  set: async () => void writes.push('set'),
  update: async () => void writes.push('update'),
};
const db = { collection: () => ({ doc: () => ({ collection: () => ({ doc: () => doc }) }) }) };
vi.mock('../firestore-utils.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getFirestoreDb: () => db,
}));
vi.mock('../../data-layer/hooks/superhuman-hooks.js', () => ({
  onCommitmentKeeperChange: async (_u: string, id: string) => void fx.indexed.push(id),
}));
vi.mock('../../outreach/superhuman-outreach-bridge.js', () => ({
  onCommitmentMade: async (_u: string, c: { id: string }) => void fx.outreach.push(c.id),
  onCommitmentAtRisk: async () => undefined,
}));
vi.mock('../commitment-calendar-integration.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  validateCommitmentFeasibility: async () => {
    fx.calendar.push('feasibility');
    return { feasible: true, score: 1, conflicts: [], suggestedSlots: [{ start: new Date() }] };
  },
  createCalendarBlocksForCommitment: async () => {
    fx.calendar.push('blocks');
    return { eventIds: ['event-1'] };
  },
}));
vi.mock('../../calendar/calendar-bridge.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  syncCommitmentToCalendar: async () => void fx.calendar.push('sync'),
}));
vi.mock('../commitment-single-writer.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  requestedFieldsFor: async () => ({}),
}));
vi.mock('../predictive-coaching.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  recordObservation: async (u: string) => void fx.patterns.push(u),
}));
vi.mock('../../../tools/domains/ceo-coaching/storage.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  logGratitude: async (u: string) => void fx.journal.push(`gratitude:${u}`),
  saveJournalEntry: async (u: string) => void fx.journal.push(`journal:${u}`),
}));
vi.mock('../../../tools/registry/index.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getTool: (id: string) => routed.get(id),
}));

import { saveCommitment, type Commitment } from '../commitment-keeper.js';
import { trackCommitmentDef, recordPatternDef } from '../../../tools/domains/proactive/index.js';
import { commitmentTools } from '../../../tools/domains/productivity/commitments.js';
import {
  logGratitudeDef,
  quickJournalDef,
} from '../../../tools/domains/ceo-coaching/tracking-tools.js';
import { executeDomainTool } from '../../../tools/semantic-router/domain-bridge/executor.js';
import { usePersonFlagLookup } from '../../../config/person-flag.js';
import {
  bindSessionUser,
  MINOR_CARE_NOT_SAVED,
  resetMinorCare,
} from '../../../utils/minor-care.js';
import {
  beginCrisisRead,
  CRISIS_READ_WAIT,
  crisisMemoryHeld,
  holdForCrisis,
  resetCrisisMemoryHold,
} from '../../../utils/crisis-memory-hold.js';
import { CONTENT_NOT_SAVED_NOW } from '../../../utils/write-hold.js';

type Exec = (args: Record<string, unknown>, opts: unknown) => Promise<unknown>;
type Case = 'held' | 'open';

const recordCommitmentDef = commitmentTools.find((t) => t.id === 'recordCommitment');
const OPTS = { ctx: { userData: {} }, toolCallId: 'call-1' };
const PLAN = "I'll call my sister Dana on Saturday morning";
const TRACK = { summary: PLAN, type: 'promise', targetDate: '2027-01-09' };
const RECORD = { statement: PLAN, summary: 'call Dana on Saturday morning' };

let n = 0;
/** A call of a member: crisis-held or not, its owner bound (as session-init does) unless told. */
function call(c: Case, bound = true): { userId: string; sessionId: string } {
  n++;
  const sessionId = `session-AJ_crisiswrite${n}-1792867440000`;
  const userId = `Hc4Rk9TqW2mZx7Lp3Nv8Bd6Fy${String(n).padStart(3, '0')}`;
  if (bound) bindSessionUser(sessionId, userId);
  if (c === 'held') holdForCrisis(sessionId);
  expect(crisisMemoryHeld(sessionId)).toBe(c === 'held'); // the precondition each row rests on
  return { userId, sessionId };
}

function run(def: ToolDefinition | undefined, ctx: { userId: string; sessionId: string }) {
  const tool = def?.create({ ...ctx, agentId: 'ferni' } as ToolContext) as unknown as {
    execute: Exec;
  };
  return (args: Record<string, unknown>) => tool.execute(args, OPTS);
}

function draft(userId: string): Omit<Commitment, 'id'> {
  const now = Date.now();
  return {
    userId,
    statement: PLAN,
    summary: PLAN,
    text: PLAN,
    type: 'promise',
    emotionalWeight: 0.6,
    targetDate: now + 2 * 24 * 60 * 60 * 1000,
    createdAt: now,
    lastMentioned: now,
    followUpAfter: now,
    status: 'active',
    followUpCount: 0,
  };
}

/** Everything a stored commitment touches: the document, the index, calendar, outreach. */
const commitmentEffects = () => ({
  writes: [...writes],
  indexed: fx.indexed.length,
  calendar: [...fx.calendar],
  outreach: fx.outreach.length,
});
const NOTHING = { writes: [], indexed: 0, calendar: [], outreach: 0 };

beforeAll(() => {
  routed.set('trackCommitment', trackCommitmentDef);
});
beforeEach(() => {
  writes.length = 0;
  for (const list of Object.values(fx)) list.length = 0;
  usePersonFlagLookup(async () => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  resetMinorCare();
  resetCrisisMemoryHold();
  vi.unstubAllEnvs();
});

describe('a crisis-held call stores no commitment', () => {
  it.each(['held', 'open'] as Case[])('trackCommitment from the model (%s)', async (c) => {
    const reply = await run(trackCommitmentDef, call(c))(TRACK);
    if (c === 'held') {
      expect(commitmentEffects()).toEqual(NOTHING);
      expect(reply).toBe(MINOR_CARE_NOT_SAVED); // no "I'll remember this" either
    } else {
      expect(writes).toContain('set');
      expect(fx.indexed).toHaveLength(1);
      expect(fx.calendar).toEqual(expect.arrayContaining(['feasibility', 'blocks', 'sync']));
      expect(fx.outreach).toHaveLength(1);
      expect(reply).not.toBe(MINOR_CARE_NOT_SAVED);
    }
  });

  it.each(['held', 'open'] as Case[])('recordCommitment from the model (%s)', async (c) => {
    const reply = await run(recordCommitmentDef, call(c))(RECORD);
    if (c === 'held') {
      expect(commitmentEffects()).toEqual(NOTHING);
      expect(reply).toBe(MINOR_CARE_NOT_SAVED);
    } else {
      expect(writes).toContain('set');
      expect(fx.indexed).toHaveLength(1);
      expect(fx.outreach).toHaveLength(1);
    }
  });

  it.each(['held', 'open'] as Case[])('trackCommitment run by the router (%s)', async (c) => {
    const { userId, sessionId } = call(c);
    const context = {
      userId,
      sessionId,
      personaId: 'ferni',
      conversationHistory: [],
      services: null,
    };
    const mappings = { commitment_track: { domainToolId: 'trackCommitment' } };
    const result = await executeDomainTool('commitment_track', TRACK, context, mappings);
    expect(result.success).toBe(true);
    if (c === 'held') expect(commitmentEffects()).toEqual(NOTHING);
    else expect(writes).toContain('set');
  });

  it("holds on the call's own session even before its owner is bound (model and router)", async () => {
    const model = call('held', false);
    const tracked = await run(trackCommitmentDef, model)(TRACK);
    const recorded = await run(recordCommitmentDef, model)(RECORD);
    const viaRouter = call('held', false);
    const context = { ...viaRouter, personaId: 'ferni', conversationHistory: [], services: null };
    const result = await executeDomainTool('commitment_track', TRACK, context, {
      commitment_track: { domainToolId: 'trackCommitment' },
    });
    expect(commitmentEffects()).toEqual(NOTHING);
    // No "I'll remember this" either: the reply asks the same session-keyed hold as the save.
    expect([tracked, recorded, result.naturalResponse]).toEqual([
      MINOR_CARE_NOT_SAVED,
      MINOR_CARE_NOT_SAVED,
      MINOR_CARE_NOT_SAVED,
    ]);
  });

  it.each(['held', 'open'] as Case[])(
    "a save naming no session is held while the owner's call is crisis-held (%s)",
    async (c) => {
      const { userId } = call(c);
      await saveCommitment(draft(userId), { validateCalendar: false });
      expect(writes).toEqual(c === 'held' ? [] : expect.arrayContaining(['set']));
    }
  );

  const LINE = 'An invented line the caller said.';
  const routedSave = (ctx: { userId: string; sessionId: string }) =>
    executeDomainTool(
      'commitment_track',
      TRACK,
      { ...ctx, personaId: 'ferni', conversationHistory: [], services: null },
      { commitment_track: { domainToolId: 'trackCommitment' } }
    );
  const tick = () =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });

  it('a crisis read in flight, then clean: the save waits for it and lands (model and router)', async () => {
    const ctx = call('open');
    const read = beginCrisisRead(ctx.sessionId, LINE);
    const reply = run(trackCommitmentDef, ctx)(TRACK);
    const viaRouter = routedSave(ctx);
    await tick();
    expect(writes).toEqual([]); // waiting on the read, not dropped
    read.end();
    expect(await reply).not.toMatch(/^Not saved/);
    expect((await viaRouter).success).toBe(true);
    expect(writes.filter((w) => w === 'set')).toHaveLength(2);
    expect(fx.outreach).toHaveLength(2);
  });

  it('a crisis read in flight, then held: nothing is kept anywhere', async () => {
    const ctx = call('open');
    const read = beginCrisisRead(ctx.sessionId, LINE);
    const reply = run(trackCommitmentDef, ctx)(TRACK);
    const viaRouter = routedSave(ctx);
    await tick();
    holdForCrisis(ctx.sessionId); // the read found risk
    read.end();
    expect(await reply).toBe(MINOR_CARE_NOT_SAVED);
    expect((await viaRouter).naturalResponse).toBe(MINOR_CARE_NOT_SAVED);
    expect(commitmentEffects()).toEqual(NOTHING);
  });

  it('a crisis read that never settles in time: nothing kept, and the model hears it was a miss', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ctx = call('open');
    const read = beginCrisisRead(ctx.sessionId, LINE);
    const reply = run(trackCommitmentDef, ctx)(TRACK);
    await vi.advanceTimersByTimeAsync(1);
    expect(writes).toEqual([]);
    await vi.advanceTimersByTimeAsync(CRISIS_READ_WAIT.settleMs);
    expect(await reply).toBe(CONTENT_NOT_SAVED_NOW); // not "nothing from this call is kept"
    expect(commitmentEffects()).toEqual(NOTHING);
    expect(crisisMemoryHeld(ctx.sessionId)).toBe(true); // an unsettled read counts as risk
    read.end();
  });

  it("a save naming no session does not wait: the owner's read in flight holds it, as before", async () => {
    const { userId, sessionId } = call('open');
    const read = beginCrisisRead(sessionId, LINE);
    const saved = await saveCommitment(draft(userId), { validateCalendar: false });
    expect(saved.notSaved).toBe('held');
    expect(writes).toEqual([]);
    read.end();
  });
});

describe('a crisis-held call records no pattern, journal entry or gratitude', () => {
  it.each(['held', 'open'] as Case[])('recordPattern (%s)', async (c) => {
    const reply = await run(
      recordPatternDef,
      call(c)
    )({
      type: 'emotional',
      trigger: 'Sunday evenings',
      outcome: 'dread about the week',
    });
    expect(fx.patterns).toHaveLength(c === 'held' ? 0 : 1);
    if (c === 'held') expect(reply).toBe(MINOR_CARE_NOT_SAVED);
  });

  it.each(['held', 'open'] as Case[])('quickJournal and logGratitude (%s)', async (c) => {
    const ctx = call(c);
    const journal = await run(quickJournalDef, ctx)({ text: 'A long day; the walk helped.' });
    const gratitude = await run(logGratitudeDef, ctx)({ text: 'My neighbor checked on me.' });
    expect(fx.journal).toHaveLength(c === 'held' ? 0 : 2);
    if (c === 'held')
      expect([journal, gratitude]).toEqual([MINOR_CARE_NOT_SAVED, MINOR_CARE_NOT_SAVED]);
  });
});
