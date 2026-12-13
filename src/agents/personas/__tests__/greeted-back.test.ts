/**
 * GREETED_BACK_NOTE (#4535): Ferni asks how their afternoon is going, the caller only
 * says "Hey Ferni.", and the reply must not answer his own question. The rows run the
 * real request path (styleFor -> turn-shape.ts) over many calls, since the shape's
 * draws differ per call: on main some calls got SECOND_STORY ("share a small piece of
 * your own life") on that turn. A real ask about him, or a real answer, is unchanged.
 */
import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { greetsBack } from '../greeted-back.js';
import { styleFor } from '../turn-request-style.js';
import {
  ABOUT_YOU,
  GREETED_BACK,
  SECOND_STORY,
  callerMove,
  rngFor,
  turnShapeFor,
} from '../turn-shape.js';
import { regexSignals } from '../turn-extras.js';

const OPENER = "Hey Sam! How's your afternoon going?";
const CALLS = 200;

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A call: the lines in order, alternating from `first`, ending on the caller's words. */
function call(lines: string[], first: 'user' | 'assistant' = 'assistant'): llm.ChatContext {
  const c = llm.ChatContext.empty();
  lines.forEach((content, i) => {
    const role = (i % 2 === 0) === (first === 'assistant') ? 'assistant' : 'user';
    c.items.push(llm.ChatMessage.create({ role, content }));
  });
  return c;
}

/** The reminder on each of `n` calls (each a new session, so its own draws). */
function reminders(ctx: llm.ChatContext, n = CALLS): string[] {
  return Array.from({ length: n }, () => styleFor(ctx, {}, true).text);
}

const items = (ctx: llm.ChatContext) => ctx.items as Parameters<typeof greetsBack>[0];

describe('greetsBack', () => {
  it('a hello after his question is one, with or without his name, mid-call too', () => {
    for (const said of ['Hey Ferni.', 'hi Fernie', 'Hey, good afternoon.', 'Hello?'])
      expect(greetsBack(items(call([OPENER, said])), said), said).toBe(true);
    const later = call(
      ['Can I talk to Ferni?', "Hi, Ferni here. How's your afternoon going?", 'Hey Ferni.'],
      'user'
    );
    expect(greetsBack(items(later), 'Hey Ferni.')).toBe(true);
  });

  it('an ask about him, an answer, or "good" on its own is not one', () => {
    for (const said of [
      'Hey Ferni, how are you?',
      'Hey Ferni. Good, and you?',
      'Hey Ferni, pretty good.',
      'Hey Ferni. Good.',
      'Fine.',
    ])
      expect(greetsBack(items(call([OPENER, said])), said), said).toBe(false);
  });

  it('only after a question, and not when he asked who it is', () => {
    expect(
      greetsBack(items(call(['Hey Sam, good to hear you.', 'Hey Ferni.'])), 'Hey Ferni.')
    ).toBe(false);
    expect(greetsBack(items(call(["Hey, who's this?", "Hey, it's Sam."])), "Hey, it's Sam.")).toBe(
      false
    );
  });

  it('off with GREETED_BACK_NOTE=off', () => {
    expect(
      greetsBack(items(call([OPENER, 'Hey Ferni.'])), 'Hey Ferni.', { GREETED_BACK_NOTE: 'off' })
    ).toBe(false);
  });
});

describe.each(['model', 'dice'])('a hello back to his question, TURN_SHAPE=%s', (mode) => {
  it(`R1 (${mode}): every call says they only said hello, never a story of his own or "they asked about you"`, () => {
    vi.stubEnv('TURN_SHAPE', mode);
    for (const text of reminders(call([OPENER, 'Hey Ferni.']))) {
      expect(text).toContain(GREETED_BACK);
      expect(text).not.toContain(SECOND_STORY);
      expect(text).not.toContain(ABOUT_YOU);
    }
  });

  it(`R7 (${mode}): after a handoff, mid-call`, () => {
    vi.stubEnv('TURN_SHAPE', mode);
    const ctx = call(
      ['Can I talk to Ferni?', "Hi, Ferni here. How's your afternoon going?", 'Hey Ferni.'],
      'user'
    );
    for (const text of reminders(ctx)) {
      expect(text).toContain(GREETED_BACK);
      expect(text).not.toContain(SECOND_STORY);
    }
  });

  it(`R2, R3 (${mode}): a real ask about him is still answered about him`, () => {
    vi.stubEnv('TURN_SHAPE', mode);
    for (const said of ['Hey Ferni, how are you?', 'Hey Ferni. Good, and you?'])
      for (const text of reminders(call([OPENER, said]), 20)) {
        expect(text, said).toContain(ABOUT_YOU);
        expect(text, said).not.toContain(GREETED_BACK);
      }
  });

  it(`R4, R5, R6 (${mode}): an answer, no question asked, or "who is this" answered: no hello line`, () => {
    vi.stubEnv('TURN_SHAPE', mode);
    const cases = [
      call([OPENER, 'Hey Ferni, pretty good.']),
      call([OPENER, 'Hey Ferni. Good.']),
      call(['Hey Sam, good to hear you.', 'Hey Ferni.']),
      call(["Hey, who's this?", "Hey, it's Sam."]),
    ];
    for (const ctx of cases)
      for (const text of reminders(ctx, 50)) expect(text).not.toContain(GREETED_BACK);
  });

  it(`R8 (${mode}): GREETED_BACK_NOTE=off, the turn is shaped as before: no hello line, and a story of his own on some calls`, () => {
    vi.stubEnv('TURN_SHAPE', mode);
    vi.stubEnv('GREETED_BACK_NOTE', 'off');
    const texts = reminders(call([OPENER, 'Hey Ferni.']));
    for (const text of texts) expect(text).not.toContain(GREETED_BACK);
    // About 30% of calls draw it (fewer on dice, never on a react shape): none in 200 is ~1e-19.
    expect(texts.some((text) => text.includes(SECOND_STORY))).toBe(true);
  });

  it(`R9 (${mode}): on a call with crisis risk the turn is shaped as before, hello or not`, () => {
    const said = 'Hey Ferni.';
    const risk = { ...regexSignals(said, callerMove(said)), crisisRisk: true };
    const shape = (greetedBack: boolean) =>
      turnShapeFor(said, rngFor('r9'), mode as 'model' | 'dice', { ...risk, greetedBack }).reminder;
    expect(shape(true)).toBe(shape(false));
    expect(shape(true)).not.toContain(GREETED_BACK);
  });
});
