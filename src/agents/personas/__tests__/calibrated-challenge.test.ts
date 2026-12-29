import { describe, expect, it } from 'vitest';
import {
  calibratedChallengeNote,
  depthOrChallengeNote,
  trapIn,
  type ChallengeKind,
} from '../calibrated-challenge.js';
import { DEPTH_NOTE } from '../caller-sets-depth.js';

const ON = { CALIBRATED_CHALLENGE: 'on' };
const BOTH = { CALIBRATED_CHALLENGE: 'on', CALLER_SETS_DEPTH: 'on' };
const note = (said: string, earlier: string[] = [], env: Record<string, string> = ON) =>
  calibratedChallengeNote(said, [...earlier, said], { crisis: false, held: false }, env);

describe('trapIn', () => {
  it.each<[string, ChallengeKind]>([
    ['I sent the wrong file to the client, I ruin everything.', 'catastrophizing'],
    ['I always mess things up at work.', 'always-or-never'],
    ["Everyone thinks I'm lazy now.", 'mind-reading'],
    ["The interview is Monday and I'm going to bomb it.", 'fortune-telling'],
    ["I forgot her birthday. I'm such an idiot.", 'name-calling'],
    ["I'm just not a people person, that's just who I am.", 'fixed-story'],
  ])('%s -> %s', (said, kind) => {
    expect(trapIn(said)).toBe(kind);
  });

  it('reads whole words and ignores plain talk', () => {
    expect(trapIn('My friend is a stupidly good cook.')).toBeUndefined();
    expect(trapIn('The meeting went fine, I think.')).toBeUndefined();
  });
});

describe('calibratedChallengeNote', () => {
  it('questions a thinking trap once, the CBT way', () => {
    const out = note('I always mess things up at work.');
    expect(out).toContain('always-or-never');
    expect(out).toContain("doesn't fit");
  });

  it('asks for an exception to a fixed story, the narrative way', () => {
    const out = note("I've always been terrible at saying no to people.");
    expect(out).toContain('fixed story');
    expect(out).toContain('a time it was not true');
  });

  it('is off without the flag and on a crisis-guided reply', () => {
    const said = 'I always mess things up at work.';
    expect(note(said, [], {})).toBe('');
    expect(calibratedChallengeNote(said, [said], { crisis: true, held: true }, ON)).toBe('');
  });

  it('backs off when they are raw', () => {
    // distress in the turn itself
    expect(note("I'm such an idiot, I can't stop crying.")).toBe('');
    // hard news in their last few turns
    expect(note("I'm such an idiot.", ['My dad is in the hospital again.'])).toBe('');
    // hopeless words belong to the crisis path
    expect(note("I always mess things up, there's no point.")).toBe('');
  });

  it('stays quiet for the rest of a call with crisis risk noted, and when held is unknown', () => {
    const said = 'I always mess things up at work.';
    expect(calibratedChallengeNote(said, [said], { crisis: false, held: true }, ON)).toBe('');
    expect(calibratedChallengeNote(said, [said], { crisis: false }, ON)).toBe('');
  });

  it.each([
    "I'm such a loser, I hate myself.",
    "I'm such an idiot, I'm worthless.",
    "I'm a total failure, what's even the point.",
    'I ruin everything, I just want to disappear.',
    "I always mess things up, I'm just a burden to everyone.",
    "I'm so stupid. I'm so tired of all of it.",
  ])('stays quiet on self-worth and passive-risk words: %s', (said) => {
    expect(note(said)).toBe('');
  });

  it.each([
    "I'm an idiot, I keep thinking about ending it.",
    "I'm such a loser, honestly everyone would be happier if I wasn't around.",
    "I'm stupid, I don't see a way out.",
    "I'm a complete failure and I feel so alone.",
    "I'm a joke, I'm useless to everyone.",
    "I'm a total failure. I've been drinking a lot to forget it.",
    "I ruin everything. I haven't eaten in days.",
    "I'm an idiot I keep thinking about ending it",
  ])('stays quiet unless the trap is the whole, calm thought: %s', (said) => {
    expect(note(said)).toBe('');
  });

  it('stays quiet after an earlier turn says something about themselves', () => {
    expect(note("I'm such an idiot.", ["I don't really want to be here anymore."])).toBe('');
  });

  it('still challenges a trap with a plain event beside it', () => {
    expect(note("I forgot her birthday. I'm such an idiot.")).toContain('called themselves a name');
    expect(note('I sent the wrong file to the client, I ruin everything.')).toContain(
      'everything ruined'
    );
  });

  it('stays quiet when concern words came in their last few turns', () => {
    expect(note("I'm such an idiot.", ['Honestly I feel so empty lately.'])).toBe('');
  });

  it('stays quiet when two traps pile up in one turn', () => {
    expect(note("I always mess things up and everyone thinks I'm useless.")).toBe('');
  });

  it('leaves a joke at their own expense alone', () => {
    expect(note("I locked my keys in the car again, I'm such an idiot lol")).toBe('');
  });

  it('challenges each kind of trap only the first time on a call', () => {
    const first = 'I always mess things up at work.';
    expect(note('I never get anything right, honestly.', [first])).toBe('');
    expect(note("I'm such an idiot.", [first])).toContain('called themselves a name');
  });
});

describe('depthOrChallengeNote', () => {
  it('lets CALLER_SETS_DEPTH win when they close the topic', () => {
    const turns = [
      "My dad can't live alone anymore, so he's moving in with us.",
      "It's a total disaster, whatever, I don't want to talk about it.",
    ];
    expect(depthOrChallengeNote(turns[1], turns, { crisis: false, held: false }, BOTH)).toBe(
      DEPTH_NOTE
    );
    // Not a calm, whole thought on its own either: the challenge alone stays quiet.
    expect(depthOrChallengeNote(turns[1], turns, { crisis: false, held: false }, ON)).toBe('');
  });

  it('gives the challenge when depth has nothing to say', () => {
    const said = 'I always mess things up at work.';
    expect(depthOrChallengeNote(said, [said], { crisis: false, held: false }, BOTH)).toContain(
      'always-or-never'
    );
  });

  it('gives nothing with both flags off', () => {
    const said = 'I always mess things up at work.';
    expect(depthOrChallengeNote(said, [said], { crisis: false, held: false }, {})).toBe('');
  });
});
