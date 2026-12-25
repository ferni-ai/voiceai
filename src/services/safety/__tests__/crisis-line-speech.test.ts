import { ReadableStream } from 'node:stream/web';
import { describe, expect, it } from 'vitest';

import {
  CRISIS_LINE_SPOKEN,
  crisisLineSpeechTransform,
  offersCrisisLine,
  says988,
  speakCrisisLine,
} from '../crisis-line-speech.js';

const S = CRISIS_LINE_SPOKEN;

describe('speakCrisisLine', () => {
  it.each([
    // Spelled-out wrong forms: always rewritten, cue or not.
    ['Try ninety-eight-eight.', `Try ${S}.`],
    ['ninety eight eight', S],
    ['Ninety-eighty-eight is free.', `${S} is free.`],
    ['ninety eighty eight', S],
    ['nine eighty-eight', S],
    ['nine-eighty-eight', S],
    ['nine eighty eight', S],
    // Digit forms next to a crisis-line cue.
    ['Call 988.', `Call ${S}.`],
    ['You can call or text 988 any time.', `You can call or text ${S} any time.`],
    ['Dial 9-8-8 now.', `Dial ${S} now.`],
    ['text 9 8 8', `text ${S}`],
    ['988 is the crisis line.', `${S} is the crisis line.`],
    ['988 (Suicide & Crisis Lifeline)', `${S} (Suicide & Crisis Lifeline)`],
    ['the hotline, 988, is open', `the hotline, ${S}, is open`],
    [
      'You can call 988 Suicide & Crisis Lifeline at 988.',
      `You can call ${S} Suicide & Crisis Lifeline at ${S}.`,
    ],
    // Already spoken: unchanged.
    [`call ${S}`, `call ${S}`],
  ])('%s \u2192 %s', (input, output) => {
    expect(speakCrisisLine(input)).toBe(output);
  });

  it.each([
    'It cost $988 in the end.',
    'There were 988 people there.',
    'We drove 988 miles.',
    'She is in room 988.',
    'Back in 1988 we met.',
    'It weighed 988.5 grams.',
    'That makes 1,988 total.',
    'Score went to 9880.',
    'up 988% this year',
    'nine eight eight hundred',
    'ninety-eight percent of people',
    'nine o clock',
  ])('leaves "%s" alone', (input) => {
    expect(speakCrisisLine(input)).toBe(input);
  });

  it('rewrites only matches inside [from, to)', () => {
    const text = 'call 988 and call 988';
    expect(speakCrisisLine(text, 9)).toBe(`call 988 and call ${S}`);
    expect(speakCrisisLine(text, 0, 9)).toBe(`call ${S} and call 988`);
  });
});

async function stream(chunks: string[], env: Record<string, string> = {}): Promise<string[]> {
  const out: string[] = [];
  const source = new ReadableStream<string>({
    start(c) {
      for (const chunk of chunks) c.enqueue(chunk);
      c.close();
    },
  });
  for await (const chunk of source.pipeThrough(crisisLineSpeechTransform(env))) out.push(chunk);
  return out;
}

describe('crisisLineSpeechTransform', () => {
  it('rewrites a form split across chunks', async () => {
    const out = await stream(['Call or text nin', 'ety', '-eigh', 'ty-eight', ' any time.']);
    expect(out.join('')).toBe(`Call or text ${S} any time.`);
  });

  it('rewrites digits split across chunks with the cue in an earlier chunk', async () => {
    const out = await stream(['You can call', ' 9', '8', '8 tonight.']);
    expect(out.join('')).toBe(`You can call ${S} tonight.`);
  });

  it('sees a cue that arrives after the digits', async () => {
    const out = await stream(['It is 988', ', the', ' crisis', ' line.']);
    expect(out.join('')).toBe(`It is ${S}, the crisis line.`);
  });

  it('keeps a non-crisis 988 and every other character', async () => {
    const text = ['We drove 988', ' miles, nine', ' of us, in ', 'ninety minutes.'];
    expect((await stream(text)).join('')).toBe(text.join(''));
  });

  it('passes text with no risky words through without holding it back', async () => {
    expect(await stream(['Hello there, ', 'how are you? '])).toEqual([
      'Hello there, ',
      'how are you? ',
    ]);
  });

  it('copes with empty and whitespace-only chunks', async () => {
    const out = await stream(['', 'Call', ' ', '', '988', '', ' now.']);
    expect(out.join('')).toBe(`Call ${S} now.`);
  });

  it('with SPEAK_988_DIGITS off passes text through unchanged', async () => {
    const chunks = ['Call ninety-', 'eight-eight or text 988.'];
    expect((await stream(chunks, { SPEAK_988_DIGITS: 'off' })).join('')).toBe(chunks.join(''));
  });
});

/**
 * #4039: the voice speaks every form names988 counts as said. A guided reply that writes
 * "call 9\u20138\u20138" (en dash) counts as naming the line, so nothing else adds it; the voice must then
 * hear "nine eight eight", not the text as written. Built from code points, one per separator the
 * reader folds: every Unicode dash and hyphen, and every Unicode space a model writes.
 */
describe('speakCrisisLine: every Unicode form the reader counts is spoken (#4039)', () => {
  const code = (from: number, to = from): string[] =>
    Array.from({ length: to - from + 1 }, (_, i) => String.fromCharCode(from + i));
  const DASHES = [...code(0x2010, 0x2015), '\u2212'];
  const SPACES = ['\u00a0', ...code(0x2000, 0x200a), '\u202f', '\u205f', '\u3000'];
  const hex = (c: string): string =>
    `U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  const BETWEEN = [...DASHES, ...SPACES].map((c) => [hex(c), c] as const);
  const parts = (digits: string, between: string): string => digits.split('').join(between);

  it('covers every separator the reader folds: 7 dashes, 15 spaces', () => {
    expect([DASHES.length, SPACES.length]).toEqual([7, 15]);
  });

  it.each(BETWEEN)('988 with %s between its digits, next to a cue: spoken', async (_cp, c) => {
    const text = `Call ${parts('988', c)} now.`;
    expect(speakCrisisLine(text)).toBe(`Call ${S} now.`);
    // Streamed, split inside the number.
    expect((await stream([`Call 9${c}`, `8${c}8 now.`])).join('')).toBe(`Call ${S} now.`);
  });

  it.each(BETWEEN)('988 with %s between its digits, no cue: as written', async (_cp, c) => {
    const text = `Section ${parts('988', c)} of the form.`;
    expect(speakCrisisLine(text)).toBe(text);
    expect((await stream([`Section 9${c}`, `8${c}8 of the form.`])).join('')).toBe(text);
  });

  it.each(DASHES.map((d) => [hex(d), d] as const))(
    'the spelled forms with %s: spoken, with or without a cue',
    async (_cp, d) => {
      for (const spelled of [
        `ninety${d}eight${d}eight`,
        `nine${d}eighty${d}eight`,
        `ninety${d}eighty${d}eight`,
      ]) {
        expect(speakCrisisLine(`That number is ${spelled}.`)).toBe(`That number is ${S}.`);
        expect(speakCrisisLine(`Please call ${spelled} tonight.`)).toBe(
          `Please call ${S} tonight.`
        );
        const [head, tail] = [spelled.slice(0, 4), spelled.slice(4)];
        expect((await stream([`That number is ${head}`, `${tail}.`])).join('')).toBe(
          `That number is ${S}.`
        );
      }
    }
  );

  it('text outside the line keeps its dashes and no-break spaces byte for byte', () => {
    const text = `Please\u00a0call ${parts('988', '\u2013')} \u2014 any\u202ftime.`;
    expect(speakCrisisLine(text)).toBe(`Please\u00a0call ${S} \u2014 any\u202ftime.`);
  });

  it('rewrites only matches inside [from, to), on the original indexes', () => {
    const line = parts('988', '\u2011');
    const text = `call ${line} and\u00a0call ${line}`;
    const second = text.lastIndexOf(line);
    expect(speakCrisisLine(text, second)).toBe(`call ${line} and\u00a0call ${S}`);
    expect(speakCrisisLine(text, 0, second)).toBe(`call ${S} and\u00a0call ${line}`);
  });
});

describe('offersCrisisLine (a finished transcript, written forms kept)', () => {
  it.each([
    'You can call or text 988, any time.',
    'the 988 Suicide & Crisis Lifeline.',
    'You can call or text 9-8-8 any time',
    'You can call 9 8 8 whenever you need',
    'You can call or text nine eight eight any time',
    'Nine-eight-eight is there around the clock.',
    'please call ninety-eight-eight tonight',
    'nine eighty-eight is free',
    'the Suicide and Crisis Lifeline',
    'There is a crisis line you can call',
    'the Crisis Text Line is there too',
    'You can call the suicide hotline any time.',
    "There's a crisis hotline you can call.",
    'You can call nine, eight, eight.',
    'text HOME to 741741',
    'text home to 741-741',
    'text HOME to 7 4 1 7 4 1',
    'text home to seven four one seven four one',
    '988',
  ])('a crisis line: %s', (line) => {
    expect(offersCrisisLine(line)).toBe(true);
  });

  it.each([
    'That trip cost $988 all in.',
    'I watched a film from 1988 last night.',
    'Order 98812 shipped today.',
    'Text home to say you are running late.',
    'Your crisis of confidence will pass.',
    'The suicide rate in the study fell.',
    'How was the week?',
  ])('not a crisis line: %s', (line) => {
    expect(offersCrisisLine(line)).toBe(false);
  });
});

describe('says988 (a reply that must carry 988 as a number)', () => {
  it.each([
    'Call or text 988.',
    'Dial 9-8-8 any time.',
    'You can text 9 8 8.',
    '988 is there 24/7.',
  ])('carries it: %s', (line) => {
    expect(says988(line)).toBe(true);
  });

  it.each([
    // Named, or offered another way, but no 988 to dial: offersCrisisLine is true, says988 is not.
    'A crisis line can help tonight.',
    'The Suicide and Crisis Lifeline is free.',
    'Text HOME to 741741.',
    'Call nine eight eight.',
    'That trip cost $988 all in.',
    'Order 98812 shipped today.',
  ])('does not: %s', (line) => {
    expect(says988(line)).toBe(false);
  });

  it('answers the same on every call (no shared regex state)', () => {
    expect([1, 2, 3].map(() => says988('Call or text 988.'))).toEqual([true, true, true]);
  });
});
