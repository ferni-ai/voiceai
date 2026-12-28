import { describe, expect, it } from 'vitest';
import {
  followUpLine,
  legacyFollowUpLine,
  loopWorthKeeping,
  openLoopCleanTextOn,
} from '../open-loop-follow-up.js';

/** The plan an intention's line asks about, or null when it gets no line. */
const loopAction = (content: string): string | null =>
  followUpLine({ type: 'intention', content })?.match(/were going to (.*)\. How did/)?.[1] ?? null;

describe('loopAction', () => {
  it('drops the lead words and fillers, and faces the caller', () => {
    expect(loopAction("I'm going to uh call my sister")).toBe('call your sister');
    expect(loopAction('I will um, you know, finish my taxes')).toBe('finish your taxes');
    expect(loopAction('tomorrow I will talk to Dana')).toBe('talk to Dana');
  });

  it('is null when only lead words and fillers were said', () => {
    expect(loopAction('i need to um')).toBeNull();
    expect(loopAction("I'll do that")).toBeNull();
    expect(loopAction('I need to')).toBeNull();
  });

  it('reads words that are also object properties as words', () => {
    expect(loopAction('I need to constructor call')).toBe('constructor call');
    expect(loopAction("I'm going to call the constructor")).toBe('call the constructor');
  });

  it('cuts a plan that stopped mid-thought and one stutter', () => {
    expect(loopAction('I need to call call the clinic and')).toBe('call the clinic');
  });
});

describe('followUpLine', () => {
  it('words an intention without repeating "i will"', () => {
    expect(followUpLine({ type: 'intention', content: "I'm going to call my sister" })).toBe(
      'You mentioned you were going to call your sister. How did that go?'
    );
  });

  it('has no line for a filler-only loop', () => {
    expect(followUpLine({ type: 'intention', content: 'i need to um' })).toBeNull();
    expect(followUpLine({ type: 'question', content: 'x' })).toBeNull();
  });

  it('words a "what if" worry as a question about what might happen', () => {
    expect(followUpLine({ type: 'concern', content: 'what if they say no' })).toBe(
      'You were wondering what would happen if they say no. Has anything changed?'
    );
    expect(followUpLine({ type: 'concern', content: "I'm worried about my mom's surgery" })).toBe(
      "You were worried about your mom's surgery. Has anything changed?"
    );
  });

  it('keeps life events and emotional peaks as before', () => {
    expect(loopWorthKeeping({ type: 'life_event', content: 'Mentioned job interview' })).toBe(true);
    expect(loopWorthKeeping({ type: 'intention', content: 'I need to um' })).toBe(false);
  });
});

describe('flag off', () => {
  it('is off unless OPEN_LOOP_CLEAN_TEXT=on', () => {
    expect(openLoopCleanTextOn({})).toBe(false);
    expect(openLoopCleanTextOn({ OPEN_LOOP_CLEAN_TEXT: 'on' })).toBe(true);
  });

  it.each([
    [
      'intention',
      'I need to um',
      undefined,
      'You mentioned you were going to i need to um. How did that go?',
    ],
    [
      'commitment',
      'I have to Bake',
      undefined,
      'You said you needed to i have to bake. Did you get to that?',
    ],
    [
      'concern',
      "I'm worried about Rain",
      undefined,
      "You were worried about i'm worried about rain. Has anything changed?",
    ],
    [
      'question',
      'ignored',
      'tides',
      'We never got back to your question about tides. Want to revisit that?',
    ],
    [
      'question',
      'ignored',
      undefined,
      'We never got back to your question about something. Want to revisit that?',
    ],
  ])('keeps the old %s line for %j (topic %s)', (type, content, relatedTopic, line) => {
    expect(legacyFollowUpLine({ type, content, relatedTopic })).toBe(line);
  });
});

describe('loopAction on spoken loops', () => {
  it.each([
    "i'll catch ya at lunch",
    "i'll see you in a bit",
    "i'll chat with you on monday",
    "i'll be back after dinner",
    "i'm going to sleep",
    "i'll send you her address",
    'i have to show you my garden',
    "i'll check with you to see",
    'i should call',
    'i need to paint',
    'i should mention i emailed your florist',
    // cut off, or garbled
    "i'll pick one because okay",
    "i'm gonna grab something",
    "i'll probably arrive there at",
    'i need to bake the neighbors some',
    'i should watch the or shows',
    "i'm gonna think about it",
    "i'm going to finish that on sunday",
    'i should afford to um move from here',
  ])('has no plan in %j', (content) => {
    expect(loopAction(content)).toBeNull();
  });

  it.each([
    ["I'm going to Lake Placid on vacation and I", 'Lake Placid on vacation'],
    ['i should just learn to juggle', 'learn to juggle'],
    ['i have to drive over to the bakery for', 'drive over to the bakery'],
    ['i have to call the lumber yard tomorrow about', 'call the lumber yard tomorrow'],
    ['i have to pick up the kites from', 'pick up the kites'],
    ["i'll have my brother come by", 'have your brother come by'],
    ['i need to check in with um priya', 'check in with priya'],
    ["i'll text him later on sunday", 'text him later on sunday'],
    ['i will write to omar tomorrow', 'write to omar tomorrow'],
  ])('keeps the plan in %j', (content, plan) => {
    expect(loopAction(content)).toBe(plan);
  });
});
