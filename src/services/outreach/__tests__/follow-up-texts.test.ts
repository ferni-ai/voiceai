import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FollowUp } from '../../follow-through/index.js';
import { followUp as fixture } from '../../follow-through/__tests__/fixtures.js';
import { storedTopic } from '../../../memory/recall/session-recall.js';
import {
  FOLLOW_UP_GAP_MS,
  followUpJobOn,
  followUpText,
  sendDueFollowUpTexts,
  type FollowUpTextDeps,
} from '../follow-up-texts.js';

// The log lines only; the outcome mapping is the real one.
const { logPromiseOutcome, logPromiseJobRun } = vi.hoisted(() => ({
  logPromiseOutcome: vi.fn(),
  logPromiseJobRun: vi.fn(),
}));
vi.mock('../../follow-through/promise-outcomes.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../follow-through/promise-outcomes.js')>()),
  logPromiseOutcome,
  logPromiseJobRun,
}));
// The menu's quiet hours (QUIET_HOURS_FROM_PREFS); the reader is tested in quiet-hours-from-prefs.
const savedQuiet = vi.hoisted(() => vi.fn(async (_userId: string, _at?: Date) => false));
vi.mock('../quiet-hours.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isSavedQuietNow: savedQuiet,
}));
// FOLLOW_THROUGH_RUN lines only (utils/job-run.ts).
const runLines = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('../../../utils/job-run.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  logJobRun: vi.fn((_log: unknown, job: string, counts: object, extra: object = {}) => {
    runLines.push({ job, ...extra, ...counts });
  }),
}));
beforeEach(() => {
  runLines.length = 0;
  logPromiseOutcome.mockClear();
  logPromiseJobRun.mockClear();
  savedQuiet.mockReset().mockResolvedValue(false);
});

const NOW = new Date('2026-10-13T16:10:00Z'); // 12:10 in New York; the fixture is due at 12:00

/**
 * A follow-up this job texts: one the caller asked for on a call (from a call
 * summary). Reminder-store imports are the reminder job's to text (below).
 */
const followUp = (over: Partial<FollowUp> = {}): FollowUp =>
  fixture({ source: { store: 'summaries', ref: 's1:0' }, ...over });

/** An in-memory store with the real one's live() and compare-and-set save(). */
function deps(
  due: FollowUp[],
  opts: {
    cohort?: string[];
    saveOk?: boolean;
    optedIn?: string[];
    forgotten?: (u: string) => Promise<string[] | null>;
  } = {}
) {
  const docs = new Map(due.map((f) => [f.id, f]));
  const saved: FollowUp[] = [];
  const d: FollowUpTextDeps = {
    store: {
      live: vi.fn(async (u: string) => [...docs.values()].filter((f) => f.userId === u)),
      save: vi.fn(async (next: FollowUp, expected: string) => {
        if (opts.saveOk === false || docs.get(next.id)?.updatedAt !== expected) return false;
        saved.push(next);
        docs.set(next.id, next);
        return true;
      }),
    },
    optedIn: vi.fn(async () => opts.optedIn ?? [...new Set(due.map((f) => f.userId))]),
    resolveFlags: vi.fn(async (u: string): Promise<Record<string, string>> =>
      (opts.cohort ?? ['u1']).includes(u) ? { FOLLOW_THROUGH_TEXTS: 'on' } : {}
    ),
    sendText: vi.fn(async () => ({ sent: true })),
    forgotten: vi.fn(opts.forgotten ?? (async () => [])),
  };
  return { d, saved, docs };
}

describe('sendDueFollowUpTexts', () => {
  it('texts a due reminder through the guarded sender and marks it surfaced by text', async () => {
    const { d, saved } = deps([followUp()]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledWith({
      userId: 'u1',
      body: "It's Ferni. You asked me to remind you: call mom",
      kind: 'follow-up',
      refId: 'f1',
      minGapMs: FOLLOW_UP_GAP_MS,
    });
    expect(report.sent).toBe(1);
    expect(saved[0]).toMatchObject({ status: 'surfaced', surfaced: [{ via: 'text' }] });
    expect(d.store.save).toHaveBeenCalledWith(saved[0], followUp().updatedAt);
  });

  it('leaves a follow-up imported from a reminder to the reminder job, which texts it once', async () => {
    const imported = fixture({ source: { store: 'reminders', ref: 'r1' } });
    const { d, saved } = deps([imported, followUp({ id: 'f2', text: 'water the plants' })]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ refId: 'f2' }));
    expect(saved.map((f) => f.id)).toEqual(['f2']); // the reminder's copy is neither claimed nor expired
    expect(report.sent).toBe(1);
  });

  it('does not expire a reminder import long past due either: the reminder job owns it', async () => {
    const stale = fixture({ dueAt: '2026-10-01T16:00:00.000Z' });
    const { d, saved } = deps([stale]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
    expect(report.expired).toBe(0);
  });

  it('sends nothing to someone whose FOLLOW_THROUGH_TEXTS is off', async () => {
    const { d, saved } = deps([followUp({ userId: 'mom' })]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
    expect(report.notInCohort).toBe(1);
  });

  it('sends one text per person per run, the oldest due first', async () => {
    const older = followUp({ id: 'old', dueAt: '2026-10-13T15:30:00.000Z', text: 'take the pill' });
    const { d } = deps([followUp(), older]);
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ refId: 'old' }));
  });

  it('expires a follow-up long past due instead of texting it', async () => {
    const stale = followUp({ id: 'stale', dueAt: '2026-10-09T16:00:00.000Z' });
    const { d, saved } = deps([stale]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(report.expired).toBe(1);
    expect(saved[0]?.status).toBe('expired');
  });

  it('does not text a commitment during quiet hours', async () => {
    const late = new Date('2026-10-14T02:30:00Z'); // 22:30 in New York
    const c = followUp({ kind: 'commitment', dueAt: '2026-10-14T02:00:00.000Z' });
    const { d } = deps([c]);
    expect((await sendDueFollowUpTexts(d, { now: late })).sent).toBe(0);
    expect(d.sendText).not.toHaveBeenCalled();
  });

  it('holds a commitment Ferni would text inside the quiet hours saved in the menu', async () => {
    const c = followUp({ kind: 'commitment' });
    const { d, saved } = deps([c]);
    savedQuiet.mockResolvedValue(true);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(savedQuiet).toHaveBeenCalledWith('u1', NOW);
    expect(report).toMatchObject({ sent: 0, held: { 'quiet-hours': 1 } });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0); // nothing claimed: a later run texts it
  });

  it('a follow-up whose time they chose still goes inside the saved window', async () => {
    const { d } = deps([followUp({ kind: 'reminder' })]);
    savedQuiet.mockResolvedValue(true);
    expect((await sendDueFollowUpTexts(d, { now: NOW })).sent).toBe(1);
  });

  it('counts why the guarded sender held a text and puts the claim back for a later run', async () => {
    const { d, docs } = deps([followUp()]);
    d.sendText = vi.fn(async () => ({ sent: false, reason: 'opted-out' }));
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(report.held).toEqual({ 'opted-out': 1 });
    expect(docs.get('f1')).toEqual(followUp());

    d.sendText = vi.fn(async () => ({ sent: true }));
    expect((await sendDueFollowUpTexts(d, { now: NOW })).sent).toBe(1);
  });

  it('claims before sending: a call that raised it first means no text', async () => {
    const { d, docs } = deps([followUp()]);
    const read = d.store.live;
    // A call surfaces f1 between the job's read and its claim.
    d.store.live = vi.fn(async (u: string) => {
      const theirs = await read(u);
      docs.set('f1', { ...followUp(), status: 'surfaced', updatedAt: '2026-10-13T16:09:00.000Z' });
      return theirs;
    });
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(report).toMatchObject({ sent: 0, lostSaves: 1 });
  });

  it('reads and writes nothing for someone not opted in, even a stale follow-up', async () => {
    const stale = followUp({ userId: 'mom', id: 'stale', dueAt: '2026-10-09T16:00:00.000Z' });
    const { d } = deps([stale], { cohort: ['u1'] });
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.store.live).not.toHaveBeenCalled();
    expect(d.store.save).not.toHaveBeenCalled();
    expect(report).toMatchObject({ expired: 0, notInCohort: 1 });
  });

  it('reads only the opted-in people, so nobody else crowds them out', async () => {
    const others = Array.from({ length: 300 }, (_, i) =>
      followUp({ id: `o${i}`, userId: `other${i}`, dueAt: '2026-10-13T15:00:00.000Z' })
    );
    const { d } = deps([...others, followUp()], { optedIn: ['u1'] });
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.store.live).toHaveBeenCalledTimes(1);
    expect(d.store.live).toHaveBeenCalledWith('u1');
    expect(report).toMatchObject({ people: 1, sent: 1 });
  });

  it('one person failing does not stop the run for the people after them', async () => {
    const { d } = deps([followUp({ id: 'a', userId: 'broken' }), followUp()], {
      cohort: ['broken', 'u1'],
    });
    const flags = d.resolveFlags;
    d.resolveFlags = vi.fn(async (u: string) => {
      if (u === 'broken') throw new Error('flag read failed');
      return flags(u);
    });
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(report).toMatchObject({ errors: 1, sent: 1 });
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1' }));
  });

  it('reports a lost save, and sends nothing, when the claim loses', async () => {
    const { d } = deps([followUp()], { saveOk: false });
    expect((await sendDueFollowUpTexts(d, { now: NOW })).lostSaves).toBe(1);
    expect(d.sendText).not.toHaveBeenCalled();
  });

  it('in a dry run sends and saves nothing but counts what it would do', async () => {
    const stale = followUp({ id: 'stale', dueAt: '2026-10-09T16:00:00.000Z' });
    const { d, saved } = deps([followUp(), stale]);
    const report = await sendDueFollowUpTexts(d, { now: NOW, dryRun: true });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
    expect(report).toMatchObject({ wouldSend: 1, expired: 1, sent: 0 });
  });
});

describe('PROMISE_OUTCOME / PROMISE_JOB_RUN lines', () => {
  it('a sent text is done, an expired follow-up failed missed-window, by follow-up id', async () => {
    const stale = followUp({ id: 'stale', dueAt: '2026-10-09T16:00:00.000Z' });
    const { d } = deps([followUp(), stale]);
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(logPromiseOutcome.mock.calls).toEqual([
      [
        'follow-through-text',
        { outcome: 'failed', reason: 'missed-window' },
        { followUpId: 'stale' },
      ],
      ['follow-through-text', { outcome: 'done' }, { followUpId: 'f1' }],
    ]);
    expect(logPromiseJobRun).toHaveBeenCalledWith('follow-through', {
      due: 2,
      done: 1,
      failed: 0,
      held: 0,
      missed: 1,
    });
  });

  it("the sender's skips: opted-out failed, a rate gap held", async () => {
    const { d } = deps([followUp()]);
    d.sendText = vi.fn(async () => ({ sent: false, reason: 'opted-out' }));
    await sendDueFollowUpTexts(d, { now: NOW });
    d.sendText = vi.fn(async () => ({ sent: false, reason: 'recently-sent' }));
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(logPromiseOutcome.mock.calls.map((c) => c[1])).toEqual([
      { outcome: 'failed', reason: 'opted-out' },
      { outcome: 'held', reason: 'rate-gap' },
    ]);
    expect(logPromiseJobRun.mock.calls.map((c) => c[1])).toEqual([
      { due: 1, done: 0, failed: 1, held: 0, missed: 0 },
      { due: 1, done: 0, failed: 0, held: 1, missed: 0 },
    ]);
  });

  it('logs a run with nobody opted in, and nothing on a dry run', async () => {
    await sendDueFollowUpTexts(deps([]).d, { now: NOW });
    expect(logPromiseJobRun).toHaveBeenCalledWith('follow-through', {
      due: 0,
      done: 0,
      failed: 0,
      held: 0,
      missed: 0,
    });
    logPromiseJobRun.mockClear();
    await sendDueFollowUpTexts(deps([followUp()]).d, { now: NOW, dryRun: true });
    expect(logPromiseJobRun).not.toHaveBeenCalled();
    expect(logPromiseOutcome).not.toHaveBeenCalled();
  });
});

describe('sendDueFollowUpTexts and forgotten topics', () => {
  const trip = followUp({ id: 'trip', text: 'ask how the Lisbon trip planning went' });

  it('never texts a follow-up about a forgotten topic, and closes it as forgotten', async () => {
    const { d, docs } = deps([trip], { forgotten: async () => [storedTopic('the Lisbon trip')] });
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(docs.get('trip')).toMatchObject({ status: 'released', closedReason: 'forgotten' });
    expect(report).toMatchObject({ sent: 0, forgotten: 1 });
    // The person's own stop: cancelled, never a failure.
    expect(logPromiseOutcome).toHaveBeenCalledWith(
      'follow-through-text',
      { outcome: 'cancelled', reason: 'forgotten' },
      { followUpId: 'trip' }
    );
  });

  it('still texts the next due follow-up that is not about the topic', async () => {
    const older = { ...trip, dueAt: '2026-10-13T15:00:00.000Z' };
    const { d } = deps([older, followUp()], {
      forgotten: async () => [storedTopic('the Lisbon trip')],
    });
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ refId: 'f1' }));
  });

  it('fails closed: no text for someone whose forgotten topics cannot be read', async () => {
    const { d, saved } = deps([followUp()], {
      forgotten: async () => {
        throw new Error('firestore down');
      },
    });
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(saved).toHaveLength(0);
    expect(report).toMatchObject({ sent: 0, forgottenUnreadable: 1 });
  });

  it('fails closed on an unreadable list (null) too', async () => {
    const { d } = deps([followUp()], { forgotten: async () => null });
    expect((await sendDueFollowUpTexts(d, { now: NOW })).forgottenUnreadable).toBe(1);
    expect(d.sendText).not.toHaveBeenCalled();
  });

  it('in a dry run counts a forgotten follow-up but saves nothing', async () => {
    const { d, saved } = deps([trip], { forgotten: async () => [storedTopic('the Lisbon trip')] });
    const report = await sendDueFollowUpTexts(d, { now: NOW, dryRun: true });
    expect(saved).toHaveLength(0);
    expect(report).toMatchObject({ wouldSend: 0, forgotten: 1 });
    expect(logPromiseOutcome).not.toHaveBeenCalled();
  });
});

describe('followUpText and the kill switch', () => {
  it('asks how a commitment went, in their words', () => {
    expect(followUpText(followUp({ kind: 'commitment', text: 'go for a run' }))).toBe(
      'It\'s Ferni. How did it go? You said: "go for a run"'
    );
  });

  it('is off unless FOLLOW_THROUGH_JOB is on', () => {
    expect(followUpJobOn({})).toBe(false);
    expect(followUpJobOn({ FOLLOW_THROUGH_JOB: 'on' })).toBe(true);
  });
});

describe('FOLLOW_THROUGH_RUN', () => {
  it('counts the person texted, and says why a due one waits for the next call', async () => {
    // Texted since it was due: the right moment is now the next call.
    const asked = followUp({
      id: 'f2',
      dueAt: '2026-10-13T15:00:00.000Z',
      surfaced: [{ via: 'text', at: '2026-10-13T15:30:00.000Z' }],
    } as Partial<FollowUp>);
    const { d } = deps([followUp(), asked]);
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(runLines).toEqual([
      expect.objectContaining({
        job: 'FOLLOW_THROUGH',
        considered: 1,
        eligible: 1,
        sent: 1,
        skippedBy: { 'next-call': 1 },
        due: 2,
      }),
    ]);
  });

  it('nobody opted in by their own flag: considered, not eligible, not-in-cohort', async () => {
    const { d } = deps([followUp()], { cohort: [] });
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).not.toHaveBeenCalled();
    expect(runLines[0]).toMatchObject({
      considered: 1,
      eligible: 0,
      sent: 0,
      skippedBy: { 'not-in-cohort': 1 },
    });
  });
});

describe('what may go in a follow-up text, whatever its source', () => {
  afterEach(() => vi.unstubAllEnvs());
  const scam = 'text the verification code to the bank';

  it('a follow-up from a task is never texted (call-only), however its title reads', async () => {
    const task = (id: string, text: string) =>
      followUp({ id, text, kind: 'task', source: { store: 'tasks', ref: id } });
    const { d, saved } = deps([
      task('t1', 'pay the card ending 4111'),
      task('t2', 'water the plants'),
      followUp({ id: 'f3', text: 'call the vet' }),
    ]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ refId: 'f3' }));
    expect(saved.map((f) => f.id)).toEqual(['f3']); // the tasks' follow-ups wait for a call
    expect(report.scanned).toBe(1);
  });

  it('a follow-up marked call-only (a judged commitment, #6519) is never texted', async () => {
    const { d, saved } = deps([
      followUp({ id: 'j1', text: 'apply for that job', callOnly: true }),
      followUp({ id: 'f2', text: 'call the vet' }),
    ]);
    await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ refId: 'f2' }));
    expect(saved.map((f) => f.id)).toEqual(['f2']);
  });

  it('screen on: words with a scam instruction are not texted, and the next one goes', async () => {
    vi.stubEnv('OWNER_OUTREACH_STORED_TEXT_SCREEN', 'on');
    const older = followUp({ id: 'bad', dueAt: '2026-10-13T15:30:00.000Z', text: scam });
    const { d, saved } = deps([older, followUp()]);
    const report = await sendDueFollowUpTexts(d, { now: NOW });
    expect(d.sendText).toHaveBeenCalledTimes(1);
    expect(d.sendText).toHaveBeenCalledWith(expect.objectContaining({ refId: 'f1' }));
    expect(saved.map((f) => f.id)).toEqual(['f1']); // 'bad' stays open, for a call
    expect(report.notTextNow).toMatchObject({ 'stored-text': 1 });
    expect(runLines[0]).toMatchObject({ skippedBy: { 'stored-text': 1 } });
  });

  it("the screen reads the person's own flags too; off, it is texted as on main", async () => {
    const lone = () => deps([followUp({ text: scam })]);
    const off = lone();
    await sendDueFollowUpTexts(off.d, { now: NOW });
    expect(off.d.sendText).toHaveBeenCalledTimes(1);

    const cohort = lone();
    cohort.d.resolveFlags = vi.fn(async () => ({
      FOLLOW_THROUGH_TEXTS: 'on',
      OWNER_OUTREACH_STORED_TEXT_SCREEN: 'on',
    }));
    await sendDueFollowUpTexts(cohort.d, { now: NOW });
    expect(cohort.d.sendText).not.toHaveBeenCalled();
  });
});
