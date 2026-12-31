import { describe, expect, it } from 'vitest';

import { ferniSaysGoodbye } from '../../shared/goodbye-phrases.js';
import { connectionNudgeLine } from '../connection-nudge.js';
import { happyExitFor, happyExitNote, type ExitInput } from '../happy-exits.js';
import { noteRememberedLosses, rememberedLossesOf } from '../remembered-losses.js';

const ON = { HAPPY_EXITS: 'on', CONNECTION_NUDGE: 'on' };
const SISTER_CALL = [
  'Hey, not much going on.',
  'My sister sent me the funniest video this morning.',
  'Okay, talk to you later, bye.',
];
const NUDGE_CALLS = 14; // a known caller (5+ calls), on a nudge call (one in 7)
const NONE: ReadonlySet<string> = new Set(); // recall loaded, no losses remembered
const line = (
  callerTurns: string[],
  priorCalls: number | undefined = NUDGE_CALLS,
  losses: ReadonlySet<string> | undefined = NONE
) => connectionNudgeLine({ callerTurns, priorCalls, losses }, ON);
const SISTER = ['My sister sent me the funniest video today.'];

const input = (callerTurns: string[], over: Partial<ExitInput> = {}): ExitInput => ({
  said: callerTurns[callerTurns.length - 1],
  callerTurns,
  careful: false,
  rng: () => 0.99, // never name a plan, so the plain-goodbye branch decides
  priorCalls: NUDGE_CALLS,
  losses: NONE,
  ...over,
});

describe('connection nudge (CONNECTION_NUDGE)', () => {
  it('is off by default and the goodbye stays plain', () => {
    expect(
      connectionNudgeLine(
        { callerTurns: SISTER, priorCalls: NUDGE_CALLS, losses: NONE },
        { HAPPY_EXITS: 'on' }
      )
    ).toBe('');
    expect(happyExitFor(input(SISTER_CALL), { HAPPY_EXITS: 'on' }).fired).toBe('simple');
  });

  it('suggests reaching the person they mentioned, in "your" words, with no question', () => {
    const exit = happyExitFor(input(SISTER_CALL), ON);
    expect(exit.fired).toBe('connect');
    expect(exit.note).toMatch(/let them go happily/);
    expect(exit.note).toMatch(/reach your sister soon/);
    expect(exit.note).toMatch(/no question/);
    expect(exit.note).not.toMatch(/nothing about what they are doing next/);
  });

  it('fires only for a known caller, one call in seven', () => {
    expect(
      connectionNudgeLine({ callerTurns: SISTER, priorCalls: undefined, losses: NONE }, ON)
    ).toBe('');
    expect(line(SISTER, 0)).toBe('');
    expect(line(SISTER, 7)).not.toBe('');
    expect(line(SISTER, 8)).toBe('');
    expect(happyExitFor(input(SISTER_CALL, { priorCalls: NUDGE_CALLS + 1 }), ON).fired).toBe(
      'simple'
    );
    expect(happyExitFor(input(SISTER_CALL, { priorCalls: undefined }), ON).fired).toBe('simple');
  });

  it('never fires on a heavy call or a careful turn', () => {
    const heavy = ['My sister and I had a huge fight and I feel awful.', 'Anyway, bye.'];
    expect(happyExitFor(input(heavy), ON).fired).toBe('heavy');
    expect(happyExitFor(input(SISTER_CALL, { careful: true }), ON).fired).toBe('heavy');
  });

  it('skips a person named only in a sad or uncertain sentence', () => {
    expect(line(['My dad passed away last spring.'])).toBe('');
    expect(line(["I'm not sure my brother is doing well."])).toBe('');
    expect(line(['Grabbing coffee with my old roommate this afternoon.'])).toMatch(
      /reach your roommate soon/
    );
  });

  // Verifier FAIL on 249f33e1: each of these got "reach your X soon".
  it.each([
    'I miss my mom so much.',
    'I was thinking about my dad today, made his soup recipe.',
    'Visited my mom at the cemetery.',
    'Lit a candle for my brother.',
    "My dad won't return my calls.",
    'My brother has been drinking again.',
    'My grandma has been really confused lately.',
    'My ex wife called about the kids.',
    // Second round: remembering can be about someone who died.
    'Looked at old photos of my mom today.',
    "I laughed remembering my grandpa's old jokes.",
    "Made my mom's soup recipe for dinner.",
    // Memories with no memory word: the person isn't there with them now.
    "Wore my brother's jacket to the game.",
    "Cooked my grandma's dish for dinner.",
    "Went through my mom's things, found a funny photo.",
    'Had dinner at the place my dad loved.',
    'My grandpa taught me this game.',
    "Played my grandma's favorite song at dinner.",
    'Dinner felt quiet without my dad.',
    'I wish my dad could see my new job.',
    // Third round: good news or a moment from the past, a habit, or a wish.
    'My mom would be so excited about this.',
    'My dad was always so proud of me.',
    'My grandpa won an award for his roses once.',
    'I played the game with my dad every Sunday growing up.',
    "My grandma graduated college at 60, I'm so proud.",
    'My dad passed the bar in 1980, so proud.',
    'My brother was promoted right before he got sick.',
    // Verifier's notes on the pass: grave words and relapse.
    'Today I had coffee with my dad, at his headstone.',
    'Watched a movie with my brother tonight after his relapse.',
    "If my dad were here he'd be thrilled.",
  ])('never nudges after grief, estrangement, worry or an ex: %s', (said) => {
    expect(line([said])).toBe('');
    expect(happyExitFor(input([said, 'Okay, talk to you later, bye.']), ON).fired).toBe('simple');
  });

  it('nudges only when they were in touch just now, in a happy sentence', () => {
    expect(line(['My brother texted me this morning, he got the job!'])).toMatch(
      /reach your brother soon/
    );
    expect(line(['My brother texted me a funny meme today.'])).toMatch(/reach your brother soon/);
    // Good news alone, or a happy moment with no "now", is not enough.
    expect(line(['My sister got engaged!'])).toBe('');
    expect(line(['My best friend just got engaged!'])).toBe('');
    expect(line(['Had coffee with my best friend.'])).toBe('');
  });

  it('counts a happy moment only when the person was there with them', () => {
    expect(line(['Had coffee with my best friend today.'])).toMatch(/reach your best friend soon/);
    expect(line(['My mom and I laughed all through lunch today.'])).toMatch(/reach your mom soon/);
  });

  it('needs a plainly warm sentence: a neutral mention is not enough', () => {
    expect(line(['My mom called today.'])).toBe('');
    expect(line(['My late husband loved this song, we laughed so much.'])).toBe('');
    expect(line(['My former boss and I had lunch.'])).toBe('');
  });

  it('never suggests someone named in a hard sentence earlier on the call', () => {
    expect(line(['My mom has surgery next week.', 'My mom and I laughed about it today.'])).toBe(
      ''
    );
    expect(line(['My dad is sick.', 'My sister sent me the funniest video today.'])).toMatch(
      /reach your sister soon/
    );
  });

  it('adds nothing when no one in their life came up', () => {
    const plain = ['Hey. Just wanted to say hi.', 'Okay, talk to you later, bye.'];
    expect(connectionNudgeLine({ callerTurns: plain, priorCalls: NUDGE_CALLS }, ON)).toBe('');
    expect(happyExitFor(input(plain), ON).fired).toBe('simple');
  });

  it('never suggests someone memory ties to a loss, under any word for them', () => {
    const dad = new Set(['dad', 'father', 'papa', 'daddy']);
    expect(line(['Had coffee with my dad today.'], NUDGE_CALLS, dad)).toBe('');
    expect(line(['Had coffee with my father today.'], NUDGE_CALLS, dad)).toBe('');
    expect(line(['Had coffee with my sister today.'], NUDGE_CALLS, dad)).toMatch(
      /reach your sister soon/
    );
  });

  it.each([
    'I had a lovely lunch with my step mom today.',
    'I had a lovely lunch with my step dad today.',
    'I had a lovely lunch with my stepmom today.',
    'I had a lovely lunch with my step-mom today.',
  ])('never nudges toward a step-parent (%s)', (said) => {
    expect(line([said])).toBe('');
  });

  it.each([
    ['relationship', 'stepmother', 'Joan'],
    ['relationship', 'late stepmother', 'Joan'],
    ['health', 'passed away', 'Stepmom'],
    ['health', 'passed away', 'Step mom'],
  ])('a lost stepmother (%s = %s on %s) is never nudged as mom', (key, value, entity) => {
    const facts = [
      { entity, key, value, confidence: 0.9 },
      { entity, key: 'health', value: 'she passed away in the fall', confidence: 0.9 },
    ];
    noteRememberedLosses(`call-step-${entity}-${value}`, { facts, followUps: [] });
    const losses = rememberedLossesOf(`call-step-${entity}-${value}`);
    expect([...(losses ?? [])].some((w) => w.startsWith('step'))).toBe(true);
    expect(line(['I had a lovely lunch with my step mom today.'], NUDGE_CALLS, losses)).toBe('');
  });

  it('never nudges on a call whose recall never loaded', () => {
    expect(connectionNudgeLine({ callerTurns: SISTER, priorCalls: NUDGE_CALLS }, ON)).toBe('');
    const session = {
      userData: {
        userId: 'u1',
        services: { sessionId: 'call-none', userProfile: { totalConversations: NUDGE_CALLS } },
      },
    };
    const note = happyExitNote(
      session,
      input(SISTER_CALL, { priorCalls: undefined, losses: undefined }),
      ON,
      async () => undefined
    );
    expect(note).not.toMatch(/reach your/);
  });

  it('reads remembered losses for the call in happyExitNote', () => {
    noteRememberedLosses('call-loss', {
      facts: [{ entity: 'Dad', key: 'loss', value: 'passed away last spring', confidence: 0.9 }],
      followUps: [],
    });
    const session = {
      userData: {
        userId: 'u1',
        services: { sessionId: 'call-loss', userProfile: { totalConversations: NUDGE_CALLS } },
      },
    };
    const dadCall = ['Had coffee with my dad today, we laughed.', 'Okay, talk to you later, bye.'];
    const said = (turns: string[]) =>
      happyExitNote(
        session,
        input(turns, { priorCalls: undefined, losses: undefined }),
        ON,
        async () => undefined
      );
    expect(said(dadCall)).not.toMatch(/reach your/);
    expect(said(SISTER_CALL)).toMatch(/reach your sister soon/);
  });

  it('reads the call count from the session in happyExitNote', () => {
    noteRememberedLosses('call-1', { facts: [], followUps: [] });
    const session = {
      userData: {
        userId: 'u1',
        services: { sessionId: 'call-1', userProfile: { totalConversations: NUDGE_CALLS } },
      },
    };
    const note = happyExitNote(
      session,
      input(SISTER_CALL, { priorCalls: undefined }),
      ON,
      async () => undefined
    );
    expect(note).toMatch(/reach your sister soon/);
  });

  it('keeps the goodbye last, so the call still ends after it (GOODBYE_WORDS_WIDE on)', () => {
    expect(line(SISTER)).toMatch(/before your goodbye, so the goodbye is the last thing you say/);
    const both = { ...ON, GOODBYE_WORDS_WIDE: 'on' };
    // The shape the note asks for: the idea, then the goodbye.
    expect(
      ferniSaysGoodbye('Maybe send your sister that video tonight. Talk soon, Sam.', both)
    ).toBe(true);
    expect(ferniSaysGoodbye('Maybe send your sister that video tonight. Take care.', both)).toBe(
      true
    );
  });
});
