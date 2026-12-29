/**
 * RECALL_NOTE_REPLACE (#6349): recall's general note replaces the one before it,
 * carrying forward what is still needed, instead of piling up for the whole call.
 * Driven through sendRecall (turn-packet.ts), the live path's entry, on a real
 * SDK chat context.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { sendRecall } from '../../personas/context-packet/turn-packet.js';
import { RECALL_RULE } from '../../../memory/recall/session-recall.js';
import { WITHOUT_RECALLED_MEMORY } from '../../processors/turn-processor/crisis-memory-recall.js';
import { GENERAL_NOTE_ID_PREFIX, replaceGeneralNote } from '../recall-note-replace.js';
import { RECALL_NOTE_ID_PREFIX } from '../turn-context-header.js';
import type { RecallAgent } from '../recall-note.js';

/** An agent holding a real chat context, updated the way the SDK's updateChatCtx does. */
function liveAgent(system = 'You are Ferni.') {
  let ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'system', content: system });
  const agent = {
    get chatCtx() {
      return ctx;
    },
    updateChatCtx: async (next: unknown) => {
      ctx = next as llm.ChatContext;
    },
  };
  const say = (role: 'user' | 'assistant', content: string) => {
    const next = ctx.copy();
    next.addMessage({ role, content });
    ctx = next;
  };
  const notes = () =>
    ctx.items.filter((i) => i.id.startsWith(RECALL_NOTE_ID_PREFIX)) as llm.ChatMessage[];
  return { agent: agent as unknown as RecallAgent, say, notes, items: () => ctx.items };
}

/** The carried block's header and budget (recall-note-replace.ts), pinned here. */
const CARRIED_HEADER = 'Still on the table from earlier in this call:';
const MAX_CARRIED_CHARS = 1200;

const noSelf = { takeSelfNote: () => ({ note: null, crisis: false }), lastPick: () => null };
const session = {};

/** A recall note as formatRecall writes one: header, facts, the rule. */
const recallNote = (...facts: string[]) =>
  ['[WHAT YOU REMEMBER ABOUT SAM]', ...facts.map((f) => `- ${f}`), RECALL_RULE].join('\n');

const send = (agent: RecallAgent, note: string, said = 'hi') =>
  sendRecall(agent, session, noSelf as never, note, said);

afterEach(() => vi.unstubAllEnvs());

describe('RECALL_NOTE_REPLACE off', () => {
  it('adds one more note per recall, word for word, as before', () => {
    const live = liveAgent();
    send(live.agent, recallNote('Sam: dog = Biscuit'));
    send(live.agent, recallNote('Sam: job = baker'));
    const notes = live.notes();
    expect(notes.map((n) => n.textContent)).toEqual([
      recallNote('Sam: dog = Biscuit'),
      recallNote('Sam: job = baker'),
    ]);
    expect(notes.every((n) => /^recall_\d+$/.test(n.id))).toBe(true);
  });
});

describe('RECALL_NOTE_REPLACE on', () => {
  it('replaces the earlier note: one general note, last in the context', () => {
    vi.stubEnv('RECALL_NOTE_REPLACE', 'on');
    const live = liveAgent();
    send(live.agent, recallNote('Sam: dog = Biscuit'));
    live.say('assistant', 'How is the pup?');
    send(live.agent, recallNote('Sam: job = baker'));
    const notes = live.notes();
    expect(notes).toHaveLength(1);
    expect(notes[0].id.startsWith(GENERAL_NOTE_ID_PREFIX)).toBe(true);
    expect(live.items().at(-1)).toBe(notes[0]);
    expect(notes[0].textContent).toContain('- Sam: job = baker');
  });

  it('never grows without bound: fifty recalls, one note within its budget', () => {
    vi.stubEnv('RECALL_NOTE_REPLACE', 'on');
    const live = liveAgent();
    for (let i = 0; i < 50; i++) {
      send(live.agent, recallNote(`Sam: fact number ${i} = something they said about week ${i}`));
      live.say('user', `turn ${i}`);
    }
    const notes = live.notes();
    expect(notes).toHaveLength(1);
    const fresh = recallNote('Sam: fact number 49 = something they said about week 49');
    const text = notes[0].textContent ?? '';
    expect(text.length).toBeLessThanOrEqual(
      fresh.length + CARRIED_HEADER.length + MAX_CARRIED_CHARS + 2
    );
  });

  it('carries forward a fact still being talked about, ahead of newer ones', () => {
    vi.stubEnv('RECALL_NOTE_REPLACE', 'on');
    const live = liveAgent();
    // Every line the same length, so only the order decides what fits the budget.
    const fill = (head: string) =>
      `${head} = ${'a remembered detail '.repeat(5)}`.slice(0, 110).trim();
    const biscuit = fill('Biscuit: breed');
    send(live.agent, recallNote(biscuit));
    live.say('user', 'Biscuit chewed my shoe again');
    // Twelve newer lines: more than the carried budget holds.
    for (let i = 10; i < 22; i++) send(live.agent, recallNote(fill(`Sam: filler ${i}`)));
    send(live.agent, recallNote('Sam: job = baker'));
    const text = live.notes()[0].textContent ?? '';
    expect(text).toContain(`- ${biscuit}`);
    expect(text).toContain('- Sam: job = baker');
    expect(text).not.toContain('Sam: filler 10'); // the oldest untouched line made room
    // The carried lines sit under the rule that covers them.
    expect(text.endsWith(RECALL_RULE)).toBe(true);
    expect(text.indexOf(CARRIED_HEADER)).toBeLessThan(text.indexOf(RECALL_RULE));
  });

  it('does not repeat a line the new note already says', () => {
    vi.stubEnv('RECALL_NOTE_REPLACE', 'on');
    const live = liveAgent();
    send(live.agent, recallNote('Sam: dog = Biscuit'));
    send(live.agent, recallNote('Sam: dog = Biscuit', 'Sam: job = baker'));
    const text = live.notes()[0].textContent ?? '';
    expect(text.match(/Sam: dog = Biscuit/g)).toHaveLength(1);
    expect(text).not.toContain(CARRIED_HEADER);
  });

  it('leaves other notes alone (growth, self, other recall_N notes)', () => {
    vi.stubEnv('RECALL_NOTE_REPLACE', 'on');
    const items = [
      { id: 'recall_growth', textContent: 'growth' },
      { id: 'recall_self_3', textContent: 'self' },
      { id: 'recall_7', textContent: 'mind note' },
      { id: `${GENERAL_NOTE_ID_PREFIX}1`, textContent: '- old fact' },
    ];
    const out = replaceGeneralNote(items, { note: 'new', id: `${GENERAL_NOTE_ID_PREFIX}2` });
    expect(out.items.map((i) => i.id)).toEqual(['recall_growth', 'recall_self_3', 'recall_7']);
    expect(out.replaced).toBe(1);
  });

  it('lines carried from a note marked as recalled memory stay out of a crisis-guided reply', () => {
    const marked = {
      id: `${GENERAL_NOTE_ID_PREFIX}1`,
      textContent: '- Sam: sister = in hospital',
      extra: { [WITHOUT_RECALLED_MEMORY]: '' },
    };
    const out = replaceGeneralNote([marked], { note: 'OPENER', id: `${GENERAL_NOTE_ID_PREFIX}2` });
    expect(out.note.note).toContain('- Sam: sister = in hospital');
    expect(out.note.extra).toEqual({ [WITHOUT_RECALLED_MEMORY]: 'OPENER' });
  });
});

/**
 * Prompt size over a simulated 25-turn call: a ~6k-token system prompt, a short
 * caller turn and reply each turn, and a recall every other turn that picks new
 * facts (recall never picks a fact twice). Size is characters / 4.
 */
describe('prompt size, 25-turn call', () => {
  const SYSTEM = 'x'.repeat(24_000);
  const tokens = (items: readonly llm.ChatItem[]) =>
    Math.round(
      items.reduce((n, i) => n + ((i as llm.ChatMessage).textContent ?? '').length, 0) / 4
    );

  const factsOf = (turn: number) =>
    Array.from(
      { length: 6 },
      (_, k) =>
        `Sam: detail ${turn}-${k} = a remembered thing from an earlier call [said 9 days ago]`
    );

  function simulate(recallEvery: number): Record<number, number> {
    const live = liveAgent(SYSTEM);
    const at: Record<number, number> = {};
    for (let turn = 1; turn <= 25; turn++) {
      const said = `Turn ${turn}: here is what happened at work and with the kids this week.`;
      live.say('user', said);
      if (recallEvery > 0 && (turn - 1) % recallEvery === 0)
        send(live.agent, recallNote(...factsOf(turn)), said);
      live.say(
        'assistant',
        'That sounds like a lot. How did the conversation with your manager go?'
      );
      at[turn] = tokens(live.items());
    }
    return at;
  }

  it('stays nearly flat with the flag on; grows with every recall off', () => {
    const turnsOnly = simulate(0); // no recall at all: the call's own growth
    const off = simulate(2);
    vi.stubEnv('RECALL_NOTE_REPLACE', 'on');
    const on = simulate(2);
    const row = (t: number) => `turn ${t}: off ${off[t]} tokens, on ${on[t]} tokens`;
    console.info(['prompt size (chars/4)', row(1), row(10), row(25)].join('\n'));
    const note = recallNote(...factsOf(25)).length / 4;
    expect(on[1]).toBe(off[1]);
    // Off: all 13 notes are still in the prompt at turn 25.
    const allNotes = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25].reduce(
      (n, t) => n + recallNote(...factsOf(t)).length / 4,
      0
    );
    expect(off[25] - turnsOnly[25]).toBeGreaterThanOrEqual(Math.floor(allNotes) - 13);
    // On: one note and at most the carried budget, however many recalls there were.
    expect(on[25] - turnsOnly[25]).toBeLessThanOrEqual(
      Math.ceil(note + (CARRIED_HEADER.length + MAX_CARRIED_CHARS + 2) / 4)
    );
  });
});
