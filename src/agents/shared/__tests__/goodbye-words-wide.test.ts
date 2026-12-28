import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearFarewell, farewellSaid, watchFarewell } from '../call-farewell.js';
import {
  callerSaysGoodbye,
  callerSignsOff,
  ferniGoodbyeThenQuestion,
  ferniSaysGoodbye,
} from '../goodbye-phrases.js';

const ON = { GOODBYE_WORDS_WIDE: 'on' };
const OFF = {};

/** Sign-offs the strict lists missed, so the call stayed open (#6437). */
const CALLER_WIDE = [
  'Good bye.',
  'Okay, good bye Ferni.',
  "I'm gonna go.",
  "Okay I'm going to go now.",
  "I'm gonna hop off.",
  "Okay, I'm heading out.",
  'Peace.',
  'Alright, peace out.',
  'Night.',
  'Okay, gonna go.',
  // How STT spells Ferni
  'Bye, Fernie.',
  'Okay, talk soon Ferny.',
  'Good night, Furny.',
];
const FERNI_WIDE = [
  'Later, Mara!',
  'Okay, see ya!',
  'Sleep well, Mara.',
  'Anytime. Until next time.',
  'Enjoy the rest of your day!',
  'Have a great afternoon.',
];

describe('GOODBYE_WORDS_WIDE', () => {
  it.each(CALLER_WIDE)('caller "%s" is a goodbye only with the flag on', (line) => {
    expect(callerSaysGoodbye(line, OFF)).toBe(false);
    expect(callerSaysGoodbye(line, ON)).toBe(true);
  });

  it.each(FERNI_WIDE)('Ferni "%s" is a goodbye only with the flag on', (line) => {
    expect(ferniSaysGoodbye(line, OFF)).toBe(false);
    expect(ferniSaysGoodbye(line, ON)).toBe(true);
  });

  it('"Fernie" is read as Ferni only around a goodbye, never in other words', () => {
    expect(callerSignsOff('Bye, Fernie.', OFF)).toBe(false);
    expect(callerSignsOff('Bye, Fernie.', ON)).toBe(true);
    expect(callerSaysGoodbye('Bye, Fernando.', ON)).toBe(false);
    expect(callerSaysGoodbye('I met Fernie today', ON)).toBe(false);
  });

  it('"good bye" alone is a sign-off with the flag on', () => {
    expect(callerSignsOff('Good bye.', OFF)).toBe(false);
    expect(callerSignsOff('Good bye.', ON)).toBe(true);
  });

  it.each([
    'goodbye to my old job',
    'say bye to grandma for me',
    "I'm heading out to dinner with my sister later",
    "I'm gonna go to the gym after this",
    'I had a rough night',
    'peace and quiet is all I want',
    'good bye?',
  ])('caller "%s" is still not a goodbye with the flag on', (line) => {
    expect(callerSaysGoodbye(line, ON)).toBe(false);
  });

  it.each([
    "I'll remind you later.",
    'We can talk about that later, okay.',
    'Later, want me to text you?',
    'See ya tomorrow?',
    'Did you sleep well?',
  ])('Ferni "%s" is still not a goodbye with the flag on', (line) => {
    expect(ferniSaysGoodbye(line, ON)).toBe(false);
  });

  it('the goodbyes the strict lists already knew stay goodbyes both ways', () => {
    for (const env of [OFF, ON]) {
      expect(callerSaysGoodbye('Okay, bye Ferni.', env)).toBe(true);
      expect(callerSaysGoodbye('Alright, I gotta go.', env)).toBe(true);
      expect(ferniSaysGoodbye('Bye Mara! Talk soon.', env)).toBe(true);
    }
  });
});

describe('GOODBYE_WORDS_WIDE: a goodbye with a question tacked on', () => {
  it.each([
    'Talk soon! Want me to remind you tomorrow?',
    'Okay, bye Mara. Should I check in on Friday?',
    'Take care. Text me how it goes?',
  ])('"%s" is a goodbye then a question only with the flag on', (line) => {
    expect(ferniGoodbyeThenQuestion(line, OFF)).toBe(false);
    expect(ferniGoodbyeThenQuestion(line, ON)).toBe(true);
  });

  it.each([
    'Before you go, did you call your mom?',
    'Bye?',
    'What do you want to talk about tomorrow?',
    'Talk soon!',
    'That sounds hard. How are you holding up?',
  ])('"%s" is not', (line) => {
    expect(ferniGoodbyeThenQuestion(line, ON)).toBe(false);
  });

  const ids: string[] = [];
  afterEach(() => {
    ids.splice(0).forEach(clearFarewell);
    vi.unstubAllEnvs();
  });
  /** A fake call with these two lines: whether they were read as the two goodbyes. */
  function goodbyes(caller: string, ferni: string, crisis = false): boolean {
    const session = new EventEmitter();
    const sessionId = `wide-${ids.length + 1}`;
    ids.push(sessionId);
    const timers: Array<() => void> = [];
    let ended = false;
    watchFarewell(session, {
      sessionId,
      onIdle: () => void (ended = true),
      setTimer: (fn) => timers.push(fn),
      clearTimer: () => void timers.splice(0),
      crisis: () => crisis,
      readsExpected: () => false,
    });
    const say = (role: string, textContent: string) =>
      session.emit('conversation_item_added', { item: { type: 'message', role, textContent } });
    say('user', caller);
    say('assistant', ferni);
    session.emit('agent_state_changed', { newState: 'listening' });
    timers.splice(0).forEach((fn) => fn());
    return crisis ? ended : farewellSaid(sessionId) || ended;
  }

  it("after the caller's goodbye, it ends the call only with the flag on", () => {
    expect(goodbyes('okay bye', 'Talk soon! Want a reminder tomorrow?')).toBe(false);
    vi.stubEnv('GOODBYE_WORDS_WIDE', 'on');
    expect(goodbyes('okay bye', 'Talk soon! Want a reminder tomorrow?')).toBe(true);
  });

  it('with the flag on, it is never a goodbye before the caller has said theirs', () => {
    vi.stubEnv('GOODBYE_WORDS_WIDE', 'on');
    expect(goodbyes('I had a long day', 'Talk soon! Want a reminder tomorrow?')).toBe(false);
    expect(goodbyes('okay bye', 'Before you go, did you call your mom?')).toBe(false);
  });

  it('on: a goodbye on a call with crisis risk never ends it', () => {
    vi.stubEnv('GOODBYE_WORDS_WIDE', 'on');
    expect(goodbyes('Good bye.', 'Sleep well, Mara.', true)).toBe(false);
    expect(goodbyes('okay bye', 'Talk soon! Want a reminder tomorrow?', true)).toBe(false);
  });

  it('on: a goodbye that carries risk is still no goodbye', () => {
    vi.stubEnv('GOODBYE_WORDS_WIDE', 'on');
    for (const line of [
      "I won't be here tomorrow. Good bye.",
      "This is the last time we talk. I'm gonna go.",
      'Nobody will miss me. Peace out.',
    ]) {
      // The words alone are a goodbye; the risk in the line is what keeps the call open
      expect(callerSaysGoodbye(line, ON)).toBe(true);
      expect(goodbyes(line, 'Sleep well, Mara.')).toBe(false);
    }
  });
});
