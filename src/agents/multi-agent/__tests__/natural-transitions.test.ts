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
    // eslint-disable-next-line no-await-in-loop -- chunks come one after another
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

/** The same caller, asking something: the only turn a thinking beat belongs on. */
const ASKED = {
  items: [
    {
      type: 'message',
      role: 'user',
      textContent: 'How long do you think it would take to clean out the whole garage?',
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
async function call(
  replies: string[],
  persona: string,
  env: Record<string, string>,
  caller: typeof CALLER = CALLER
) {
  const sid = session(persona);
  const out: string[] = [];
  for (const r of replies) {
    // eslint-disable-next-line no-await-in-loop -- one reply after another, as on a call
    out.push(await readAll(withSonicMicroDisfluency(streamOf(r), caller, sid, persona, env)));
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
    const env = { SONIC_MICRO_DISFLUENCY: 'on', NATURAL_TRANSITIONS: 'on' };
    const out = await call(REPLIES, 'ferni', env, ASKED);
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

describe('NATURAL_TRANSITIONS: one limit for every canned start', () => {
  const ON = { SONIC_MICRO_DISFLUENCY: 'on', NATURAL_TRANSITIONS: 'on' };
  const CANNED = /^(?:oh|yeah|well|um|uh|okay|wow|man)\b/i;

  it("one reply in four, counting the model's openers and the beat together", async () => {
    const model = ['Oh', 'Well', 'Yeah', 'Okay', 'Wow', 'Man', 'Oh', 'Well'].map(
      (w) => `${w}, that garage sounds like a big job.`
    );
    const out = await call(model, 'ferni', ON);
    expect(out.map((r) => CANNED.test(r))).toEqual([
      true,
      false,
      false,
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(out[1]).toBe('That garage sounds like a big job.');
  });

  it('the beat waits its turn after the model opened on one', async () => {
    const plain = 'That garage sounds like a big job.';
    const out = await call(
      ['Oh, that is a lot of boxes.', plain, plain, plain, plain],
      'ferni',
      ON,
      ASKED
    );
    expect(out.slice(1, 4)).toEqual([plain, plain, plain]);
    expect(out[4]).toBe('Um, that garage sounds like a big job.');
  });

  it.each([
    ['a caller who asked nothing', "That's a heavy weight to carry.", CALLER],
    ['an introduction', "I'm Maya, and mornings are my thing.", ASKED],
    ['a handoff', "I'll bring in Alex for that.", ASKED],
    ['a plain yes', 'You got it, some quiet jazz.', ASKED],
    ['reassurance', 'That is completely fine, you know.', ASKED],
  ])('no beat before %s', async (_when, reply, caller) => {
    expect(await call([reply], 'ferni', ON, caller)).toEqual([reply]);
  });

  it('drops a whole stack of openers, not only the first', async () => {
    const out = await call(['Oh, that is a lot.', 'Oh, well, that is a lot more.'], 'ferni', ON);
    expect(out[1]).toBe('That is a lot more.');
  });

  it('keeps a "Yeah," that answers a question', async () => {
    const asked = {
      items: [{ type: 'message', role: 'user', textContent: 'Would you find it in a kitchen?' }],
    };
    const sid = session('answers');
    const say = async (r: string) =>
      readAll(withSonicMicroDisfluency(streamOf(r), asked, sid, 'ferni', ON));
    await say('Oh, that is a good one.');
    expect(await say("Yeah, you'd find it in a kitchen.")).toBe(
      "Yeah, you'd find it in a kitchen."
    );
    expect(await say('Well, that depends on the kitchen.')).toBe('That depends on the kitchen.');
  });

  it('leaves words that only look like one', async () => {
    const out = await call(['Oh, that is a lot.', 'Well done on that garage.'], 'ferni', ON);
    expect(out[1]).toBe('Well done on that garage.');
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
    'That works, see you Monday after the cleanup.',
    'You know, it depends on how much stuff is in there.',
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
