/**
 * CASUAL_DEPTH: a casual turn goes to the main model with a note asking for a real take (#6321).
 * Both halves or neither: the note on the small model made replies worse.
 */
import { EventEmitter } from 'node:events';
import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// eslint-disable-next-line no-restricted-imports -- the real per-caller flag path is what this tests
import { applyCallerFlags, forgetAgentValues } from '../../../services/platform/cohort-flags.js';
// eslint-disable-next-line no-restricted-imports -- state the real check reads
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { FastLaneLLM } from '../../model-provider/fast-lane.js';
import { withLane } from '../../model-provider/lane-request.js';
import { casualDepthNote } from '../casual-depth-note.js';
import { compactFastLaneReminder } from '../fast-lane-compact-reminder.js';
import { ONLY_WHAT_THEY_TOLD } from '../turn-shape.js';
import { withTurnReminder } from '../turn-request.js';

type ChatOptions = Parameters<llm.LLM['chat']>[0];
const CASUAL = ['yeah it was pretty good', 'haha no way', 'we ended up at the lake'];
const CASUAL_DEPTH_NOTE = casualDepthNote(CASUAL[0]) ?? 'no note';
const LEAVING_LINES = [
  "alright I'm heading out",
  'I should let you go',
  "I'm off to bed",
  "okay I'm gonna hop off now",
  'I better get going',
  'ok I have to go to bed',
  'well I gotta get going, this was fun',
  'time for bed, night',
  "I'm off to bed you know",
  "I'm heading out then",
  'gotta hop off then',
];
/** They sound like a goodbye and are news: the note applies. */
const NOT_LEAVING = [
  "I'm off work today",
  "I'm off coffee for a month",
  "I'm heading out to dinner with my wife",
  'we had a really good night last night',
  'I said goodbye to my old job today',
  'my kid finally went off to bed',
  "it's way past time for bed over here",
  'he told me to hop off the bike',
];
const CRISIS_LANE = { mainLane: true };
let call = 0;

/** Records what it was asked; the stream itself is never read. */
class FakeLLM extends llm.LLM {
  asked: ChatOptions[] = [];
  constructor(readonly name: string) {
    super();
  }
  label(): string {
    return this.name;
  }
  chat(opts: ChatOptions): llm.LLMStream {
    this.asked.push(opts);
    const silent: unknown = { close: () => {}, [Symbol.asyncIterator]: async function* () {} };
    return silent as llm.LLMStream;
  }
}

function talk(words: string, earlier: readonly string[] = []): llm.ChatContext {
  const ctx = llm.ChatContext.empty();
  ctx.addMessage({ role: 'assistant', content: 'Hey. Good to hear you.' });
  for (const said of earlier) {
    ctx.addMessage({ role: 'user', content: said });
    ctx.addMessage({ role: 'assistant', content: 'Mm, yeah.' });
  }
  ctx.addMessage({ role: 'user', content: words });
  return ctx;
}

/** What the model gets after the caller's words, through the real reminder. */
function reminderFor(words: string, earlier: readonly string[] = []): string {
  const services = { sessionId: `casual-depth-${call++}` };
  // The session's own history: everything before the turn being answered.
  const items = talk(words, earlier).items.slice(0, -1);
  const session = Object.assign(new EventEmitter(), { userData: { services }, history: { items } });
  const last = withTurnReminder(talk(words, earlier), session).items.at(-1) as {
    textContent?: string;
  };
  return (last.textContent ?? '').slice(words.length);
}

async function routed(chatCtx: llm.ChatContext): Promise<{ to: string; opts: ChatOptions }> {
  const fast = new FakeLLM('fast');
  const main = new FakeLLM('main');
  const stream = new FastLaneLLM(fast, main).chat({
    chatCtx,
    toolCtx: new llm.ToolContext([]),
    connOptions: { maxRetry: 0, retryIntervalMs: 0, timeoutMs: 5000 },
  });
  for await (const _ of stream) void _;
  const to = fast.asked.length ? fast : main;
  expect(fast.asked.length + main.asked.length).toBe(1);
  return { to: to.name, opts: to.asked[0] };
}

beforeEach(() => {
  vi.stubEnv('FAST_LANE_COMPACT_REMINDER', 'on');
  vi.stubEnv('FAST_LANE_ZERO_TOOLS', 'on');
});
afterEach(() => {
  forgetAgentValues();
  vi.unstubAllEnvs();
});

describe('CASUAL_DEPTH', () => {
  it.each(CASUAL)('off: the small model, and no note: %s', async (words) => {
    expect((await routed(talk(words))).to).toBe('fast');
    expect(reminderFor(words)).not.toContain('most interesting, odd or telling');
  });

  it.each(CASUAL)('on: the main model, still without tools, with the note: %s', async (words) => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    const { to, opts } = await routed(talk(words));
    expect(to).toBe('main');
    expect(opts.toolCtx).toBeUndefined();
    const reminder = reminderFor(words);
    expect(reminder.split(CASUAL_DEPTH_NOTE)).toHaveLength(2);
    expect(reminder.length).toBeLessThan(1200);
  });

  it('on: its note replaces the kept style note rather than joining it', () => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    vi.stubEnv('FAST_LANE_KEEP_STYLE', 'on');
    const reminder = reminderFor(CASUAL[0]);
    expect(reminder).toContain(CASUAL_DEPTH_NOTE);
    expect(reminder).not.toContain('no stock validation');
  });

  it('on: a request keeps its tools and its whole reminder', async () => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    const ask = 'set a timer for five minutes';
    const { to, opts } = await routed(talk(ask));
    expect(to).toBe('main');
    expect(opts.toolCtx).toBeDefined();
    expect(reminderFor(ask)).not.toContain(CASUAL_DEPTH_NOTE);
  });

  it('on: a crisis turn is untouched, tools and all', async () => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    const { to, opts } = await routed(withLane(talk(CASUAL[0]), CRISIS_LANE));
    expect(to).toBe('main');
    expect(opts.toolCtx).toBeDefined();
  });

  it.each([
    'yes',
    'ok',
    'sure',
    'yes please',
    'ok bye, talk later',
    'All right, bye.',
    ...['cool', 'right', 'got it', 'nice', 'true', 'mm'],
    ...LEAVING_LINES,
  ])('on: nothing to pick up, so no note: %s', (words) => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    expect(reminderFor(words)).not.toContain('most interesting, odd or telling');
  });

  it.each(NOT_LEAVING)('on: news that sounds like a goodbye keeps the note: %s', (words) => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    expect(reminderFor(words)).toContain(CASUAL_DEPTH_NOTE);
  });

  it.each([
    'haha my dog died this morning so that is my day',
    "it's been a long day",
    "I'm so tired",
  ])('on: low now, so no note: %s', (words) => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    expect(reminderFor(words)).not.toContain('most interesting, odd or telling');
  });

  it('on: a hard moment earlier keeps the note off for the rest of the call', () => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    const small = ['anyway we had soup', 'it was fine', 'my sister drove', 'she sings', 'loudly'];
    const words = 'haha no way, that is wild';
    expect(reminderFor(words, ['my cat ran up the tree', ...small])).toContain(CASUAL_DEPTH_NOTE);
    expect(reminderFor(words, ['my dad died on tuesday', ...small])).not.toContain('a small tease');
  });

  it('no note once crisis risk is noted on the call', () => {
    const session = { userData: { services: { sessionId: 'casual-depth-risk' } } };
    expect(casualDepthNote(CASUAL[0], [], session)).toBe(CASUAL_DEPTH_NOTE);
    noteCrisisRisk('casual-depth-risk');
    expect(casualDepthNote(CASUAL[0], [], session)).toBeNull();
    resetCrisisCallRisk();
  });

  it('on: a caller LISTEN_FIRST is listening to gets no push for an opinion', () => {
    vi.stubEnv('CASUAL_DEPTH', 'on');
    const [words, quiet] = ['that is a nice idea there', ["it's late", 'mm', "that's true"]];
    expect(reminderFor(words, quiet)).toContain(CASUAL_DEPTH_NOTE);
    vi.stubEnv('LISTEN_FIRST', 'on');
    expect(reminderFor(words, quiet)).not.toContain('a small tease');
  });

  it('on: a turn without a style note gets no depth note', () => {
    const turnNotes = Array.from({ length: 12 }, (_, i) => `(Note ${i}: ${'x'.repeat(90)})`);
    const text = compactFastLaneReminder({
      words: CASUAL[0],
      turnNotes,
      fullJoined: turnNotes.join('\n'),
      held: false,
      env: { ...process.env, CASUAL_DEPTH: 'on' },
    });
    expect(text).toContain('Note 0');
    expect(text).not.toContain(CASUAL_DEPTH_NOTE);
  });

  it('the note itself holds jokes back when they are low', () => {
    expect(CASUAL_DEPTH_NOTE).toContain('If they are low, hurt, scared or tired, no jokes');
  });

  it('on: the note never costs another note its place', () => {
    const style = `(${ONLY_WHAT_THEY_TOLD.trim()})`;
    const others = Array.from({ length: 12 }, (_, i) => `(Note ${i}: ${'x'.repeat(90)})`);
    const kept = (env: Record<string, string>): string[] => {
      const turnNotes = [style, ...others];
      const text = compactFastLaneReminder({
        words: CASUAL[0],
        turnNotes,
        fullJoined: turnNotes.join('\n'),
        held: false,
        session: {},
        env: { ...process.env, ...env },
      });
      expect(text.includes(CASUAL_DEPTH_NOTE)).toBe(env.CASUAL_DEPTH === 'on');
      return others.filter((n) => text.includes(n));
    };
    const off = kept({ CASUAL_DEPTH: 'off' });
    expect(off.length).toBeGreaterThan(0);
    expect(off.length).toBeLessThan(others.length);
    expect(kept({ CASUAL_DEPTH: 'on' })).toEqual(expect.arrayContaining(off));
  });

  it('on: when no other note fits, the start of them still goes along', () => {
    const long = `(Background: ${'they moved house. '.repeat(90)})`;
    const turnNotes = [`(${ONLY_WHAT_THEY_TOLD.trim()})`, long];
    const text = compactFastLaneReminder({
      words: CASUAL[0],
      turnNotes,
      fullJoined: turnNotes.join('\n'),
      held: false,
      env: { ...process.env, CASUAL_DEPTH: 'on' },
    });
    expect(text).toContain(long.slice(0, 1000));
    expect(text.endsWith(CASUAL_DEPTH_NOTE)).toBe(true);
  });

  it('can be on for one caller and off for the next', async () => {
    const { env } = process;
    const store = {
      cohortsFor: async (uid: string) =>
        uid === 'in-it' ? [{ id: 'arm', enabled: true, flags: { CASUAL_DEPTH: 'on' } }] : [],
      overridesFor: async () => ({}),
      sampledCohorts: async () => [],
    };
    vi.stubEnv('COHORT_FLAGS', 'on');
    vi.stubEnv('CASUAL_DEPTH', 'off');
    await applyCallerFlags('in-it', { store, env });
    expect((await routed(talk(CASUAL[0]))).to).toBe('main');
    expect(reminderFor(CASUAL[0])).toContain(CASUAL_DEPTH_NOTE);
    await applyCallerFlags('not-in-it', { store, env });
    expect((await routed(talk(CASUAL[0]))).to).toBe('fast');
    expect(reminderFor(CASUAL[0])).not.toContain(CASUAL_DEPTH_NOTE);
  });
});
