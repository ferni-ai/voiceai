import { llm } from '@livekit/agents';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { helloBackFor } from '../hello-back.js';
import { styleFor } from '../turn-request-style.js';
import { supportHeld } from '../turn-candor.js';

const OPENER = "Hey Jess, good afternoon. How's your day going so far?";

/** The hold's own words: the question is still theirs, and he must not answer it himself. */
const HOLD_WORDS = 'they have only said hello';
const HOLD =
  /^THIS REPLY: they have only said hello\b[^\n]*\bNever answer it yourself\b[^\n]*as if you were them\.$/;

/** Ferni's opener, then the caller's first words (a return call from the dev nightly, #4965). */
function call(said: string, opener = OPENER): llm.ChatContext {
  const c = llm.ChatContext.empty();
  c.addMessage({ role: 'assistant', content: opener });
  c.addMessage({ role: 'user', content: said });
  return c;
}

/** The hold line on its own, as a plain hello gets it (HELLO_BACK_HOLD=on). */
function holdLine(): string {
  const { text } = styleFor(call('Hi.'), {}, true);
  expect(text).toMatch(HOLD);
  return text;
}

beforeEach(() => {
  resetCrisisCallRisk();
  vi.stubEnv('TURN_SHAPE', 'model');
  vi.stubEnv('SCRIPT_FREE_REMINDER', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('HELLO_BACK_HOLD', () => {
  it('on: a hello after his question is an acknowledgement, and the question stays open', () => {
    vi.stubEnv('HELLO_BACK_HOLD', 'on');
    for (const said of ["Hey Ferni, it's me again.", "Hey Ferni, it's me.", 'Hi.']) {
      const { text, turn } = styleFor(call(said), {}, true);
      expect(text, said).toMatch(HOLD);
      expect(turn?.move, said).toBe('ack');
    }
  });

  it('on, a call with crisis risk: the shape keeps its care lines, the hold goes after them', () => {
    vi.stubEnv('HELLO_BACK_HOLD', 'on');
    noteCrisisRisk('risk-call');
    const session = { userData: { services: { sessionId: 'risk-call' } } };
    const { text } = styleFor(call("Hey Ferni, it's me again."), session, true);
    const hold = holdLine();
    expect(text).not.toBe(hold);
    expect(text.endsWith(` ${hold}`)).toBe(true);
  });

  it('on, hard news in the last few turns: the care lines stay, the hold goes after them', () => {
    vi.stubEnv('HELLO_BACK_HOLD', 'on');
    vi.stubEnv('TROUBLES_TALK', '');
    const c = llm.ChatContext.empty();
    c.addMessage({ role: 'user', content: 'My dad died last week.' });
    c.addMessage({ role: 'assistant', content: "I'm so sorry, Jess. How are you holding up?" });
    c.addMessage({ role: 'user', content: "Hey Ferni, it's me again." });
    const { text } = styleFor(c, {}, true);
    const hold = holdLine();
    expect(text).not.toBe(hold);
    expect(text.endsWith(` ${hold}`)).toBe(true);
  });

  it('on, a trouble still held on the call: the care lines stay, the hold goes after them', () => {
    vi.stubEnv('HELLO_BACK_HOLD', 'on');
    vi.stubEnv('TROUBLES_TALK', 'on');
    const session = {};
    supportHeld(session, 'My mom is in the hospital.', false); // an earlier turn's hard news
    const { text } = styleFor(call("Hey Ferni, it's me again."), session, true);
    const hold = holdLine();
    expect(text).not.toBe(hold);
    expect(text.endsWith(` ${hold}`)).toBe(true);
  });

  it('off: the same hello is shaped as before, with no line', () => {
    const { text, turn } = styleFor(call("Hey Ferni, it's me again."), {}, true);
    expect(text).not.toContain(HOLD_WORDS);
    expect(turn?.move).toBe('share');
  });

  it('on: an answer, or a hello after a line with no question, is left alone', () => {
    vi.stubEnv('HELLO_BACK_HOLD', 'on');
    for (const said of [
      'Good, thanks!',
      'Not much going on. Just got home.',
      'Hey Ferni, pretty good.',
    ])
      expect(styleFor(call(said), {}, true).text, said).not.toContain(HOLD_WORDS);
    const told = call("Hey Ferni, it's me again.", 'Hey Jess, good to hear from you.');
    expect(styleFor(told, {}, true).text).not.toContain(HOLD_WORDS);
  });

  it('reads the latest Ferni line, mid-call too', () => {
    vi.stubEnv('HELLO_BACK_HOLD', 'on');
    const c = call('Not much, just got home.');
    c.addMessage({ role: 'assistant', content: 'Feet up then. How was the drive?' });
    expect(helloBackFor(c.items, 'Hey, hi.', undefined).signals?.move).toBe('ack');
    expect(helloBackFor(c.items, 'Long, honestly.', undefined).signals).toBeUndefined();
  });
});
