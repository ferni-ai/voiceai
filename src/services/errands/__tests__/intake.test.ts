import { describe, expect, it, vi } from 'vitest';
import { applySignal, memoryStore } from './memory-store.js';
import {
  answerErrand,
  cancelErrand,
  openQuestion,
  questionWords,
  startErrand,
  type Errand,
  type ErrandStore,
  type NewCandidate,
  type NewErrand,
} from '../index.js';
import type { IntakeDeps, OpenQuestion } from '../intake.js';

const NOW = new Date('2026-10-20T14:00:00.000Z'); // Tuesday 10:00 in New York

const place = (n: number, name: string): NewCandidate => ({
  placeId: `place_${n}`,
  name,
  phone: `+1555010${String(n).padStart(4, '0')}`,
  why: 'close by',
});

const INPUT: NewErrand = {
  userId: 'user_1',
  kind: 'appointment',
  goal: 'Book a dental cleaning next week',
  zone: 'America/New_York',
  constraints: { prefs: [] },
  env: 'test',
};

const depsFor = (store: ErrandStore): IntakeDeps => ({ store, now: () => NOW });

/** Starts an errand with two places; the first is a landline, so it asks to call that one. */
async function askingToCall(store: ReturnType<typeof memoryStore>): Promise<Errand> {
  const deps = depsFor(store);
  const started = await startErrand(deps, INPUT, [
    place(1, 'Bright Smiles'),
    place(2, 'Main Street Dental'),
  ]);
  if (started.type !== 'saved') throw new Error(started.type);
  const { id } = started.errand;
  await applySignal(
    store,
    id,
    { type: 'line_type_found', placeId: 'place_1', lineType: 'landline' },
    NOW
  );
  const e = store.rows.get(id);
  if (!e?.pending) throw new Error('no question');
  return e;
}

describe('startErrand', () => {
  it('creates the errand, adds the places and queues a line lookup for each', async () => {
    const store = memoryStore();
    const out = await startErrand(depsFor(store), INPUT, [place(1, 'Bright Smiles')]);

    expect(out.type).toBe('saved');
    const saved = store.rows.get('err_1');
    expect(saved?.candidates.map((c) => [c.placeId, c.status])).toEqual([['place_1', 'lookup']]);
    expect(saved?.revision).toBe(1);
    expect(store.queued.map((f) => f.kind)).toEqual(['lookup_line_type']);
  });

  it('closes an errand whose search found nothing as failed and tells the owner', async () => {
    const store = memoryStore();
    const out = await startErrand(depsFor(store), INPUT, []);

    expect(out.type).toBe('saved');
    expect(store.rows.get('err_1')?.state).toBe('failed');
    expect(store.queued).toEqual([
      expect.objectContaining({ kind: 'notify_owner', about: 'failed' }),
    ]);
  });
});

/** The open question, or a failed test. */
async function asked(store: ErrandStore): Promise<OpenQuestion> {
  const open = await openQuestion(store, 'user_1');
  if (!open) throw new Error('no question');
  return open;
}

describe('putting a signal into an errand', () => {
  it('reads again and saves when another writer saved first', async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await asked(store);
    store.lose = 1;

    const out = await answerErrand(depsFor(store), open, 'yes', true);

    expect(out.type).toBe('saved');
    expect(store.rows.get('err_1')?.approvals).toHaveLength(1);
  });

  it('gives up with nothing written after losing both tries', async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await asked(store);
    store.lose = 2;
    const queuedBefore = store.queued.length;

    const out = await answerErrand(depsFor(store), open, 'yes', true);

    expect(out.type).toBe('conflict');
    expect(store.rows.get('err_1')?.approvals).toEqual([]);
    expect(store.queued.length).toBe(queuedBefore);
  });

  it('writes nothing for an answer to a question no longer open, and says why', async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await asked(store);
    const stale = { ...open, question: { ...open.question, id: 'err_1:ask:call:place_1:0' } };
    const save = vi.spyOn(store, 'save');

    const out = await answerErrand(depsFor(store), stale, 'yes', true);

    expect(out).toMatchObject({
      type: 'ignored',
      why: 'no open question err_1:ask:call:place_1:0',
    });
    expect(save).not.toHaveBeenCalled();
  });

  it('says missing for an errand that is gone', async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await asked(store);
    store.rows.clear();

    expect((await answerErrand(depsFor(store), open, 'yes', true)).type).toBe('missing');
  });
});

describe('openQuestion and questionWords', () => {
  it('names the place the open question covers', async () => {
    const store = memoryStore();
    await askingToCall(store);

    const open = await openQuestion(store, 'user_1');

    expect(open?.errand.id).toBe('err_1');
    expect(open?.words).toBe('call Bright Smiles');
    if (!open) return;
    const both = { ...open.question.action, placeIds: ['place_1', 'place_2'] };
    expect(questionWords(open.errand, { id: 'q', action: both })).toBe(
      'call Bright Smiles and Main Street Dental'
    );
  });

  it('lists three places with commas and gives the reason', async () => {
    const store = memoryStore();
    const e = await askingToCall(store);
    const q = { id: 'q', action: { verb: 'text' as const, placeIds: ['place_1', 'place_2', 'x'] } };

    expect(questionWords(e, { ...q, reason: 'their line is a mobile' })).toBe(
      'text Bright Smiles, Main Street Dental and that place, because their line is a mobile'
    );
  });

  it('is null when nothing waits on the owner, and for another errand id', async () => {
    const store = memoryStore();
    await startErrand(depsFor(store), INPUT, [place(1, 'Bright Smiles')]);
    expect(await openQuestion(store, 'user_1')).toBeNull();
    await askingToCall(store);
    expect(await openQuestion(store, 'user_1', 'err_9')).toBeNull();
    expect((await openQuestion(store, 'user_1', 'err_2'))?.errand.id).toBe('err_2');
  });

  it("picks the owner's most recently updated errand when no id is given", async () => {
    const store = memoryStore();
    await askingToCall(store);
    await askingToCall(store);
    const touch = (id: string, at: string): void => {
      const e = store.rows.get(id);
      if (e) store.rows.set(id, { ...e, updatedAt: at });
    };
    touch('err_1', '2026-10-20T15:00:00.000Z');
    touch('err_2', '2026-10-20T14:30:00.000Z');
    expect((await openQuestion(store, 'user_1'))?.errand.id).toBe('err_1');
    touch('err_2', '2026-10-20T16:00:00.000Z');
    expect((await openQuestion(store, 'user_1'))?.errand.id).toBe('err_2');
  });
});

describe('answerErrand', () => {
  it("keeps a verified speaker's yes as a spoken yes and queues the call", async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await openQuestion(store, 'user_1');
    if (!open) throw new Error('no question');

    const out = await answerErrand(depsFor(store), open, 'yes', true);

    expect(out.type).toBe('saved');
    const saved = store.rows.get('err_1');
    expect(saved?.approvals[0]?.confirmedBy).toMatchObject({
      questionId: open.question.id,
      method: 'spoken_yes',
    });
    const calls = store.queued.filter((f) => f.kind === 'call');
    expect(calls.map((f) => (f.kind === 'call' ? f.placeId : ''))).toEqual(['place_1']);
  });

  it('records a yes from a speaker it could not verify without a spoken yes', async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await openQuestion(store, 'user_1');
    if (!open) throw new Error('no question');

    await answerErrand(depsFor(store), open, 'yes', false);

    expect(store.rows.get('err_1')?.approvals[0]?.confirmedBy).toBeUndefined();
  });

  it('moves to the next place on a no', async () => {
    const store = memoryStore();
    await askingToCall(store);
    const open = await openQuestion(store, 'user_1');
    if (!open) throw new Error('no question');

    await answerErrand(depsFor(store), open, 'no', true);
    expect(store.rows.get('err_1')?.candidates.map((c) => c.status)).toEqual([
      'declined',
      'lookup',
    ]);
    expect(store.queued.some((f) => f.kind === 'call')).toBe(false);
  });
});

describe('cancelErrand', () => {
  it('stops the newest open errand, even one not waiting on the owner', async () => {
    const store = memoryStore();
    await startErrand(depsFor(store), INPUT, [place(1, 'Bright Smiles')]);
    expect(store.rows.get('err_1')?.pending).toBeNull();

    const out = await cancelErrand(depsFor(store), 'user_1');

    expect(out?.type).toBe('saved');
    expect(store.rows.get('err_1')?.state).toBe('cancelled');
    expect(store.queued.at(-1)).toMatchObject({ kind: 'notify_owner', about: 'cancelled' });
  });

  it('is null when nothing is open, and for an errand id that is not theirs', async () => {
    const store = memoryStore();
    expect(await cancelErrand(depsFor(store), 'user_1')).toBeNull();
    await startErrand(depsFor(store), INPUT, [place(1, 'Bright Smiles')]);
    expect(await cancelErrand(depsFor(store), 'user_1', 'err_9')).toBeNull();
    expect(store.rows.get('err_1')?.state).not.toBe('cancelled');
  });
});
