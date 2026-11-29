/**
 * CALLER_SETUP_READ (#3810): on dev a ranting caller's setup line, "And you
 * know what the thing is?", read as a question about Ferni ("and you"), so
 * the turn told him to answer from his own day and he told a story about
 * Hollis before their punchline. Flag off pins today's reads.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { callerMove, callerSharing } from '../caller-move.js';
import { selfShareFor } from '../ferni-state.js';

const ON = { CALLER_SETUP_READ: 'on' };
const OFF = {};
const SETUP = 'And you know what the thing is?';
const REPLIES = ['Ugh, six weeks? What is he even saying?', 'Seriously, which Tuesday indeed.'];

describe('callerMove: "and you" mid-line (CALLER_SETUP_READ)', () => {
  it('flag off: today, the setup line reads as a question about him', () => {
    expect(callerMove(SETUP, OFF)).toBe('about_ferni');
    expect(callerMove("and you won't believe what he said", OFF)).toBe('about_ferni');
  });

  it('flag on: "and you" inside their own story is a share', () => {
    expect(callerMove(SETUP, ON)).toBe('share');
    expect(callerMove("and you won't believe what he said", ON)).toBe('share');
  });

  it('flag on: "and you" that hands the turn over still asks about him', () => {
    expect(callerMove('Good, and you?', ON)).toBe('about_ferni');
    expect(callerMove('Pretty good. And you', ON)).toBe('about_ferni');
    expect(callerMove("I'm fine, and you? How's your week been?", ON)).toBe('about_ferni');
  });

  // A hand-back with more words after it: punctuation, his name or a tag closes the clause.
  const HAND_BACKS = [
    'Doing well, and you, Ferni?',
    'Not bad, and you? Busy day?',
    "I'm alright, and you? Anything new?",
    'pretty good and you ferni',
    'Long week. And you though?',
  ];

  it.each(HAND_BACKS)('flag on: a hand-back with words after it asks about him: %s', (line) => {
    expect(callerMove(line, OFF)).toBe('about_ferni');
    expect(callerMove(line, ON)).toBe('about_ferni');
  });

  // A tag after "and you", or a question to him: no list of exempt tags can name them all.
  const STILL_ABOUT_HIM = [
    'pretty good and you man',
    'not bad and you buddy',
    'good and you guys?',
    'not bad and you my friend?',
    'doing okay and you yourself?',
    'and you have a dog right?',
    'and you like jazz too, right?',
    'wait and you live in seattle?',
    // Fresh lines, named by no verifier: a tag and two questions to him.
    'fine thanks and you sir',
    'and you sleep okay last night?',
    'and you work from home, right?',
    // Starts like a setup, but "know what" runs into a question to him (review r3).
    'and you know what time it is there?',
    'and you know what day it is?',
    'and you know what i should do?',
    'and you know what you want for dinner?',
    'and you know what kind of dog he has?',
    'and you know what my name is?',
  ];

  it.each(STILL_ABOUT_HIM)(
    'flag on: a tag or a question to him still asks about him: %s',
    (line) => {
      expect(callerMove(line, OFF)).toBe('about_ferni');
      expect(callerMove(line, ON)).toBe('about_ferni');
    }
  );

  // The first is the round-one setup line; the other three are fresh, named by no verifier.
  const STORY_SETUPS = [
    'And you know what he did next?',
    "and you'll never guess who called",
    'and you should have seen his face',
    "and you can't imagine the line at the counter",
  ];

  it.each(STORY_SETUPS)('flag on: "and you" that opens their story is a share: %s', (line) => {
    expect(callerMove(line, OFF)).toBe('about_ferni');
    expect(callerMove(line, ON)).toBe('share');
  });
});

describe('callerSharing: a short setup holds his own story (CALLER_SETUP_READ)', () => {
  it('flag off: under 8 words is not sharing, 8+ words is', () => {
    expect(callerSharing('So get this.', 'share', OFF)).toBe(false);
    expect(callerSharing('And then the guy just walked out of the room', 'share', OFF)).toBe(true);
    expect(callerSharing('Guess what happened', 'request', OFF)).toBe(false);
  });

  it('flag on: a setup to their punchline is sharing, other short lines are not', () => {
    expect(callerSharing('So get this.', 'share', ON)).toBe(true);
    expect(callerSharing('Guess what happened next.', 'share', ON)).toBe(true);
    expect(callerSharing(SETUP, 'share', ON)).toBe(true);
    expect(callerSharing('It was a Tuesday.', 'share', ON)).toBe(false);
    expect(callerSharing('Guess what happened', 'request', ON)).toBe(false);
  });

  // Read by shape, not from a phrase list: one row per shape (review r3), fresh lines.
  const BY_SHAPE = [
    "you're never gonna guess who showed up",
    'you are gonna laugh at this',
    "you should've seen it",
    "and here's where it gets weird",
    "here's the kicker",
    'okay check this out',
    'brace yourself',
    'and you know what? he quit',
    'and you know what dana said?',
    'and you know what his boss did?',
  ];

  it.each(BY_SHAPE)('flag on: a setup read by its shape holds his story: %s', (line) => {
    expect(callerSharing(line, 'share', OFF)).toBe(false);
    expect(callerSharing(line, 'share', ON)).toBe(true);
  });

  // A question is never a setup: "do/did you know" first, or a "?" after anything but
  // "you know what" itself (review r3).
  const QUESTIONS = [
    'you know what i should do?',
    'you know what i mean?',
    'do you know what day it is',
    'do you know what happened to him',
    "so you can't imagine living there?",
  ];

  it.each(QUESTIONS)('flag on: a question to him is never a setup: %s', (line) => {
    expect(callerSharing(line, 'share', ON)).toBe(false);
  });
});

describe('selfShareFor on the setup line', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  const turn = { replies: REPLIES, said: SETUP, detail: 'DAY' };

  it('flag off: he is told to answer from his own day', () => {
    vi.stubEnv('CALLER_SETUP_READ', '');
    const self = selfShareFor(turn);
    expect(self.line).toContain('They asked about you: answer from your day (DAY)');
    expect(self.ownStory).toBe(true);
  });

  it('flag on: no story of his own, he stays with theirs', () => {
    vi.stubEnv('CALLER_SETUP_READ', 'on');
    const self = selfShareFor(turn);
    expect(self.line).not.toContain('DAY');
    expect(self.line).toContain('stay with it, nothing about yourself');
    expect(self.ownStory).toBe(false);
  });

  // Every "and you" setup callerMove reads as a share holds his story too, not only "you know
  // what" (review r3): under 8 words, so only the setup list can hold them.
  const SHORT_SETUPS = [
    "and you won't believe this",
    'and you will not believe it',
    'and you should of heard him',
    'and you should have heard her',
    "and you'll never guess who",
    "and you can't imagine the noise",
  ];

  it.each(SHORT_SETUPS)('flag on: a short "and you" setup offers no story of his: %s', (said) => {
    vi.stubEnv('CALLER_SETUP_READ', 'on');
    const self = selfShareFor({ ...turn, said });
    expect(self.line).not.toContain('If something of your own fits');
    expect(self.line).toContain('stay with it, nothing about yourself');
    expect(self.ownStory).toBe(false);
  });
});
