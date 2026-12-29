/**
 * FOLLOW_THROUGH_REASONS at call start (issue #6479, frontier move 35): a follow-up that kept the
 * caller's own reason carries it into the opener's note, with how to use it; off, or once that
 * reason is forgotten, the note is word for word as on main. The real store over the Firestore
 * fake, the real opener and the real recall hook; only the in-call forget list is replaced.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeFirestore } from '../../../services/stores/__tests__/fake-firestore.js';

const h = vi.hoisted(() => ({ db: null as unknown, forgottenNow: [] as string[] }));
vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => h.db }));
vi.mock('../../../memory/index.js', async (orig) => ({
  ...(await orig<typeof import('../../../memory/index.js')>()),
  forgottenInProcess: () => h.forgottenNow,
}));

import type { FollowUp, FollowUpStore } from '../../../services/follow-through/index.js';
import { createFollowUpStore } from '../../../services/stores/follow-through-store.js';
import { createMemoryRecall } from '../memory-recall-hook.js';
import { clearRaisedFollowUps, createFollowThroughOpener } from '../follow-through-opener.js';
import { createReasonHold } from '../reason-hold.js';
import { llm } from '@livekit/agents';
import { sendRecall } from '../../personas/context-packet/turn-packet.js';
import { withoutTheirReasons, withTheirReason } from '../../../services/follow-through/index.js';

const NOW = new Date('2026-10-14T18:00:00.000Z');
const WHY = 'so I can keep up with my grandkids';
const recallStore = { forgotten: async () => [], facts: async () => [], summaries: async () => [] };

let store: FollowUpStore;
let docs: Map<string, Record<string, unknown>>;

beforeEach(() => {
  const f = fakeFirestore();
  h.db = f.db;
  h.forgottenNow = [];
  docs = f.docs;
  store = createFollowUpStore(f.db);
  clearRaisedFollowUps();
  vi.stubEnv('FOLLOW_THROUGH_OPENER', 'on');
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function seed(over: Partial<FollowUp> = {}): Promise<FollowUp> {
  return store.open(
    {
      userId: 'u1',
      kind: 'commitment',
      text: 'walk every morning',
      dueAt: '2026-10-13T16:00:00.000Z',
      zone: 'America/New_York',
      repeat: null,
      source: { store: 'commitments', ref: 'c1' },
      ...over,
    },
    new Date('2026-10-12T15:00:00.000Z')
  );
}

const flush = async (): Promise<void> => {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
};

async function openerNote(said = "Hey Ferni, it's me!", sessionId: string | null = 's1') {
  const ft = createFollowThroughOpener({ userId: 'u1', store, now: () => NOW });
  const recall = createMemoryRecall({
    userId: 'u1',
    sessionId: sessionId ?? undefined,
    store: recallStore,
    followThrough: ft,
  });
  await recall.ready;
  const note = recall.noteFor(said) ?? '';
  await flush();
  return note;
}

describe('the opener with the caller’s own reason', () => {
  it('on: the note carries their reason and when to give it back, and the follow-up is raised', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    const f = await seed({ why: WHY });
    const note = await openerNote();
    expect(note).toContain(
      `walk every morning (their own reason for it, in their words: "${WHY}".`
    );
    expect(note).toContain(
      'If it stalled, and only if they sound up for it, give that reason back'
    );
    expect(note).toContain('If they sound low or it went fine, leave it unsaid.');
    expect(docs.get(`bogle_users/u1/follow_through/${f.id}`)).toMatchObject({
      status: 'surfaced',
      surfaced: [{ via: 'opener' }],
    });
  });

  it('off: the same stored reason never reaches the note, and it is raised as on main', async () => {
    const f = await seed({ why: WHY });
    const note = await openerNote();
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('grandkids');
    expect(note).not.toContain('their own reason');
    expect(docs.get(`bogle_users/u1/follow_through/${f.id}`)).toMatchObject({ status: 'surfaced' });
  });

  it('a reason forgotten during the call is left out; the plan is still asked', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    h.forgottenNow = ['grandkids'];
    await seed({ why: WHY });
    const note = await openerNote();
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('grandkids');
  });

  it.each([
    ['hard news', 'My dad died on Saturday and I can barely think.'],
    ['a crisis signal', "Honestly I don't want to be alive anymore."],
  ])('%s on the call holds the reason back; the plan is still raised', async (_kind, said) => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    const f = await seed({ why: WHY });
    const note = await openerNote(said);
    expect(note).not.toContain('grandkids');
    expect(note).not.toContain('their own reason');
    if (note.includes('walk every morning'))
      expect(docs.get(`bogle_users/u1/follow_through/${f.id}`)).toMatchObject({
        status: 'surfaced',
      });
  });

  it('no call id holds the reason back, as the self note does', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    await seed({ why: WHY });
    const note = await openerNote("Hey Ferni, it's me!", null);
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('grandkids');
  });

  it('a follow-up with no reason reads as on main with the flag on', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    await seed();
    const note = await openerNote();
    expect(note).toContain('walk every morning');
    expect(note).not.toContain('their own reason');
  });
});

describe('the reason hold', () => {
  const line = withTheirReason('"walk every morning" (they said this yesterday)', WHY);

  it('takes every reason back out of a note, check-in lines included, and nothing else', () => {
    const note = `[THINGS THEY SAID THEY WOULD DO]\n- ${line}\n- "call mom"`;
    expect(withoutTheirReasons(note)).toBe(
      '[THINGS THEY SAID THEY WOULD DO]\n- "walk every morning" (they said this yesterday)\n- "call mom"'
    );
    expect(
      withoutTheirReasons(withTheirReason('a', 'x') + ' and ' + withTheirReason('b', 'y'))
    ).toBe('a and b');
  });

  it('holds from the first hard-news or crisis turn to the end of the call', () => {
    const hold = createReasonHold('s1');
    hold.heard('Long day at work, but fine.');
    expect(hold.shown(line)).toBe(line);
    hold.heard('They said it might be cancer.');
    hold.heard('Anyway, how are you?');
    expect(hold.held()).toBe(true);
    expect(hold.shown(line)).toBe('"walk every morning" (they said this yesterday)');
    expect(createReasonHold(undefined).held()).toBe(true);
  });
});

describe('a reason note already in the chat', () => {
  /** The agent's chat as LiveKit holds it: a real ChatContext, copied and replaced. */
  function agentChat() {
    let ctx = llm.ChatContext.empty();
    const agent = {
      get chatCtx() {
        return ctx;
      },
      updateChatCtx: async (next: llm.ChatContext) => {
        ctx = next;
      },
    };
    const text = () =>
      ctx.items.map((i) => (i instanceof llm.ChatMessage ? (i.textContent ?? '') : '')).join('\n');
    return { agent, text };
  }

  it('is rewritten without the reason once hard news comes, and the rest of the note stays', async () => {
    vi.stubEnv('FOLLOW_THROUGH_REASONS', 'on');
    await seed({ why: WHY });
    const ft = createFollowThroughOpener({ userId: 'u1', store, now: () => NOW });
    const recall = createMemoryRecall({
      userId: 'u1',
      sessionId: 's-reason-chat',
      store: recallStore,
      followThrough: ft,
    });
    await recall.ready;
    const c = agentChat();
    const hear = (said: string) => {
      sendRecall(c.agent as never, {}, recall, recall.noteFor(said, { final: true }), said, 'u1');
      recall.newTurn();
    };
    hear("Hey Ferni, it's me!");
    await flush();
    expect(c.text()).toContain(WHY);
    hear('My dad died on Saturday.');
    await flush();
    expect(c.text()).not.toContain('grandkids');
    expect(c.text()).toContain('walk every morning');
  });
});
