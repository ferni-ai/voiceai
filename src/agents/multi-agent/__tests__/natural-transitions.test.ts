import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it } from 'vitest';

import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { continuationAfterBeat } from '../natural-transitions.js';
import {
  cleanupSonicMicroDisfluencySession,
  withSonicMicroDisfluency,
} from '../sonic-micro-disfluency.js';

function streamOf(text: string): ReadableStream<string> {
  return new ReadableStream<string>({
    start(controller) {
      controller.enqueue(text);
      controller.close();
    },
  });
}

async function readAll(stream: ReadableStream<string>): Promise<string> {
  const reader = stream.getReader();
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    out += value;
  }
  return out;
}

const CALLER = {
  items: [
    {
      type: 'message',
      role: 'user',
      textContent: 'We spent the whole afternoon cleaning out the garage and it was a lot.',
    },
  ],
};

const sessions: string[] = [];
function session(prefix: string): string {
  const id = `${prefix}-${Math.random().toString(36).slice(2)}`;
  sessions.push(id);
  return id;
}
afterEach(() => {
  for (const id of sessions.splice(0)) cleanupSonicMicroDisfluencySession(id);
});

/** The replies of one call, each through the micro-disfluency stream. */
async function call(replies: string[], persona: string, env: Record<string, string>) {
  const sid = session(persona);
  const out: string[] = [];
  for (const r of replies) {
    // eslint-disable-next-line no-await-in-loop -- one reply after another, as on a call
    out.push(await readAll(withSonicMicroDisfluency(streamOf(r), CALLER, sid, persona, env)));
  }
  return out;
}

const REPLIES = [
  'That sounds like a big job for one afternoon.',
  'Dropping everything to sort boxes is a whole mood.',
  'If you found anything good in there, keep it.',
  'Three hours of dust will do that to anyone.',
  'See you later, enjoy the clean floor.',
  'Long weekends have a way of filling up.',
];

describe('NATURAL_TRANSITIONS in sonic-micro-disfluency', () => {
  it('off: glues "I mean, " onto Ferni replies and leaves the next capital (the bug)', async () => {
    const out = await call(REPLIES, 'ferni', { SONIC_MICRO_DISFLUENCY: 'on' });
    expect(out.some((r) => /^I mean, [A-Z]/.test(r))).toBe(true);
  });

  it('on: no repair phrase is glued on, for Ferni or a teammate', async () => {
    const env = { SONIC_MICRO_DISFLUENCY: 'on', NATURAL_TRANSITIONS: 'on', TEAM_VOICES: 'on' };
    for (const persona of ['ferni', 'maya-santos', 'peter-john', 'alex-chen', 'joel-dickson']) {
      // eslint-disable-next-line no-await-in-loop -- one persona's call at a time
      const out = await call(REPLIES, persona, env);
      for (const [i, r] of out.entries()) {
        expect(r.replace(/^(?:Um|Uh|Well|Mm), /, '')).not.toMatch(
          /^(?:I mean|actually|wait, actually|or rather), /i
        );
        expect(r.endsWith(REPLIES[i].slice(1))).toBe(true);
      }
    }
  });

  it('on: a thinking beat never leaves a capital after it and never precedes a goodbye', async () => {
    const out = await call(REPLIES, 'ferni', {
      SONIC_MICRO_DISFLUENCY: 'on',
      NATURAL_TRANSITIONS: 'on',
    });
    for (const r of out) {
      expect(r).not.toMatch(/^(?:Um|Uh), (?!I\b)[A-Z]/);
      if (/see you later/i.test(r)) expect(r).toBe('See you later, enjoy the clean floor.');
    }
    expect(out[0]).toBe('Um, that sounds like a big job for one afternoon.');
  });

  it("on: a beat never stacks on the reply's own opener", async () => {
    const off = await call(['Oh, that sounds like a big job for one afternoon.'], 'ferni', {
      SONIC_MICRO_DISFLUENCY: 'on',
    });
    expect(off[0]).toBe('Oh, um, that sounds like a big job for one afternoon.');
    const on = await call(['Oh, that sounds like a big job for one afternoon.'], 'ferni', {
      SONIC_MICRO_DISFLUENCY: 'on',
      NATURAL_TRANSITIONS: 'on',
    });
    expect(on[0]).toBe('Oh, that sounds like a big job for one afternoon.');
  });
});

describe('continuationAfterBeat', () => {
  it.each([
    ['That sounds rough.', 'that sounds rough.'],
    ["I'm with you there.", "I'm with you there."],
    ['If it helps, start small.', 'if it helps, start small.'],
  ])('lowers a safe first word: %s', (input, want) => {
    expect(continuationAfterBeat(input)).toBe(want);
  });

  it.each([
    'Dropping the class feels wrong.',
    'Sarah would love that.',
    'Well, maybe.',
    'Honestly, no idea.',
    'Take care, talk soon.',
  ])('refuses: %s', (input) => {
    expect(continuationAfterBeat(input)).toBeNull();
  });
});

describe('NATURAL_TRANSITIONS in the micro-speech cue', () => {
  const base = {
    personaId: 'ferni',
    transcript: 'We spent the whole afternoon cleaning out the garage and it was a lot.',
  };
  const STOCK = /honestly|actually|I mean/i;

  it.each([2, 3, 4, 5, 8])('off: turn %i names a stock lead-in for Ferni', (turnIndex) => {
    const cue = buildHumanMicroSpeechDirective({
      ...base,
      turnIndex,
      env: { LIVING_SONIC_TEXTURE: 'on' },
    })?.cue;
    expect(cue).toMatch(STOCK);
  });

  it.each([1, 2, 3, 4, 5, 8])(
    'on: turn %i names none and asks for a real transition',
    (turnIndex) => {
      for (const env of [
        { LIVING_SONIC_TEXTURE: 'on', NATURAL_TRANSITIONS: 'on' },
        { HUMAN_MICRO_SPEECH_PROSODY: 'on', NATURAL_TRANSITIONS: 'on' },
      ]) {
        const cue = buildHumanMicroSpeechDirective({ ...base, turnIndex, env })?.cue ?? '';
        expect(cue).not.toMatch(STOCK);
        expect(cue).toMatch(/pick up the exact thing they just said/);
      }
    }
  );

  it('on: a teammate keeps its own voice note', () => {
    const cue = buildHumanMicroSpeechDirective({
      ...base,
      personaId: 'maya-santos',
      turnIndex: 4,
      env: { LIVING_SONIC_TEXTURE: 'on', NATURAL_TRANSITIONS: 'on' },
    })?.cue;
    expect(cue).toMatch(/life-habits coach/);
    expect(cue).not.toMatch(STOCK);
  });
});
