import { ReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanupSonicMicroDisfluencySession,
  withSonicMicroDisfluency,
} from '../sonic-micro-disfluency.js';
import { personaMicroSpeechProfile } from '../persona-micro-speech-profiles.js';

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

function chat(userText: string) {
  return {
    items: [{ type: 'message', role: 'user', textContent: userText }],
  };
}

describe('persona micro-speech fingerprints in sonic-micro-disfluency', () => {
  const sessions: string[] = [];
  const makeSession = (prefix: string) => {
    const id = `${prefix}-${Math.random().toString(36).slice(2)}`;
    sessions.push(id);
    return id;
  };

  afterEach(() => {
    for (const id of sessions.splice(0)) cleanupSonicMicroDisfluencySession(id);
  });

  it('keeps legacy um/uh filler behavior when TEAM_VOICES is off', async () => {
    const sid = makeSession('legacy-alex');
    const env = { SONIC_MICRO_DISFLUENCY: 'on', TEAM_VOICES: 'off' };
    const out = await readAll(
      withSonicMicroDisfluency(
        streamOf('The deck looks ready for tomorrow morning.'),
        chat('Can we go over the schedule for tomorrow morning and make sure it works?'),
        sid,
        'alex-chen',
        env
      )
    );
    expect(out).toMatch(/^Um, /);
  });

  it('gives Alex zero um/uh fillers and crisp "Or rather," self-repairs when TEAM_VOICES=on', async () => {
    const sid = makeSession('alex-team');
    const env = { SONIC_MICRO_DISFLUENCY: 'on', TEAM_VOICES: 'on' };
    const caller = chat('Can we look over the schedule for tomorrow morning and tighten it up?');

    // Turn 1: Alex never gets an um/uh filler
    const turn1 = await readAll(
      withSonicMicroDisfluency(
        streamOf('The deck looks ready for tomorrow morning.'),
        caller,
        sid,
        'alex-chen',
        env
      )
    );
    expect(turn1).toBe('The deck looks ready for tomorrow morning.');

    // Turn 2: Alex gets a crisp persona-specific self-repair instead of "I mean,"
    const turn2 = await readAll(
      withSonicMicroDisfluency(
        streamOf('The third slide needs a shorter headline.'),
        caller,
        sid,
        'alex-chen',
        env
      )
    );
    expect(turn2).toBe('Or rather, the third slide needs a shorter headline.');
  });

  it('gives Peter thinking-out-loud fillers and "Wait, actually," self-repairs when TEAM_VOICES=on', async () => {
    const sid = makeSession('peter-team');
    const env = { SONIC_MICRO_DISFLUENCY: 'on', TEAM_VOICES: 'on' };
    const caller = chat('I noticed the grocery prices in my neighborhood jumped again this month.');

    const turn1 = await readAll(
      withSonicMicroDisfluency(
        streamOf('That tracks with the freight numbers from last week.'),
        caller,
        sid,
        'peter-john',
        env
      )
    );
    expect(turn1).toMatch(/^Uh, /);

    const turn2 = await readAll(
      withSonicMicroDisfluency(
        streamOf('The regional index shows a smaller spike.'),
        caller,
        sid,
        'peter-john',
        env
      )
    );
    expect(turn2).toBe('Wait, actually, the regional index shows a smaller spike.');
  });

  it('keeps Nayan sparse on turn 1, adds a gentle "Mm," after ~100 words, and fails closed on heavy/crisis turns', async () => {
    const sid = makeSession('nayan-team');
    const env = { SONIC_MICRO_DISFLUENCY: 'on', TEAM_VOICES: 'on' };
    expect(personaMicroSpeechProfile('nayan-patel', env).fillers).toEqual(['mm']);

    const caller = chat('I took a long walk by the river before work today and felt different.');
    const longReply =
      'The quiet part of the morning shows you what matters when you leave the phone behind and let the river move at its own pace without trying to hurry the day along or plan every hour before sunrise even reaches the trees by the water and warms the path under your feet while the birds settle in the reeds along the bank and the mist lifts slowly off the water as the neighborhood wakes up and starts making chai and opening the windows to let the cool air roll through the rooms before the heat arrives.';

    // Turn 1: Nayan stays sparse (under 1.0/100w budget) — no rushed filler on the very first turn
    const turn1 = await readAll(
      withSonicMicroDisfluency(streamOf(longReply), caller, sid, 'nayan-patel', env)
    );
    expect(turn1).toBe(longReply);

    // Once ~90+ words have accumulated, Nayan earns one gentle "Mm," thinking pause
    const turn2 = await readAll(
      withSonicMicroDisfluency(
        streamOf('The stillness stays with you into the afternoon.'),
        caller,
        sid,
        'nayan-patel',
        env
      )
    );
    expect(turn2).toBe('Mm, the stillness stays with you into the afternoon.');

    // Heavy turn must pass through completely untouched
    const heavyTurn = await readAll(
      withSonicMicroDisfluency(
        streamOf('I am right here with you through this.'),
        chat('My father passed away last night and I do not know what to do.'),
        sid,
        'nayan-patel',
        env
      )
    );
    expect(heavyTurn).toBe('I am right here with you through this.');

    // Crisis line with zero HEAVY_OR_CRISIS_RE words: reaches isHeavyMoment crisis branch
    // On turn 3, Nayan's "or rather, " self-repair is eligible, so this goes red without the crisis gate.
    const crisisReply = 'You are not alone right now, and you can reach 988 anytime.';
    const crisisTurn = await readAll(
      withSonicMicroDisfluency(
        streamOf(crisisReply),
        chat('I want to end my life.'),
        sid,
        'nayan-patel',
        env
      )
    );
    expect(crisisTurn).toBe(crisisReply);
  });
});
