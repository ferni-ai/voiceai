import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EVAL_PREFIX } from '../eval-users.ts';
import { NOT_CHECKED_ON_FERNI, median, parseScorerOutput, scoreRun } from '../listener-score.mjs';
import {
  LISTENER_RATE,
  TEST_UID_PREFIX,
  isTestRun,
  to16k,
  turnsOf,
  windowsOf,
  wordsIn,
} from '../listener-windows.mjs';

const RATE = 24000;
const tone = (seconds, level) => Int16Array.from({ length: seconds * RATE }, () => level);

/** A fictional 10-second test call: Ferni greets, two caller lines (and one silent), two replies. */
function testRun(uid = 'voice-eval-long-day-20261229101500-ab12') {
  return {
    meta: { uid, scenario: 'long-day' },
    mic: { file: 'mic.wav', startT: 0 },
    tracks: [{ name: 'agent-voice', file: 'agent.wav', startT: 200 }],
    userSpeech: [
      [1000, 3000, 2000, 5000],
      [6000, 7000, 1000, 5000],
      [8000, 8500, 500, 10],
    ],
    results: [
      { turn: 'a.pcm', userEndedAt: 3000, replyDelayMs: 500 },
      { turn: 'b.pcm', userEndedAt: 7000, replyDelayMs: 400 },
    ],
    events: [
      { t: 400, who: 'agent', text: 'Hi Riley.' },
      { t: 1500, who: 'user', text: 'Long' },
      { t: 2500, who: 'user', text: 'Long day today' },
      { t: 4000, who: 'agent', text: 'Oh no, what happened?' },
    ],
  };
}
const readWav = (file) => (file === 'mic.wav' ? tone(10, 1000) : tone(9, -2000));

describe('which calls are scored', () => {
  it('uses the same test-account prefix as the eval user cleanup', () => {
    expect(TEST_UID_PREFIX).toBe(EVAL_PREFIX);
  });

  it('scores only voice-eval test accounts, never another caller', () => {
    expect(isTestRun(testRun())).toBe(true);
    expect(isTestRun(testRun('riley-test-uid'))).toBe(false);
    expect(isTestRun({ ...testRun(), meta: null })).toBe(false);
  });

  it('refuses a member call before any audio is read', () => {
    const read = () => {
      throw new Error('audio read');
    };
    expect(scoreRun(testRun('riley-test-uid'), () => '{}', { readWav: read })).toEqual({
      skipped: 'not a voice-eval test call',
    });
  });
});

describe('turns and windows', () => {
  const turns = turnsOf(testRun(), 10200);

  it('takes caller turns from the scripted lines and Ferni turns from his first voice', () => {
    expect(turns).toEqual([
      { role: 'assistant', startT: 200, endT: 1000 },
      { role: 'user', startT: 1000, endT: 3000 },
      { role: 'assistant', startT: 3500, endT: 6000 },
      { role: 'user', startT: 6000, endT: 7000 },
      { role: 'assistant', startT: 7400, endT: 10200 },
    ]);
  });

  it('ends each window on a Ferni turn and starts it on a caller turn', () => {
    const windows = windowsOf(turns);
    expect(windows.map((w) => w.endsOnTurn)).toEqual([2, 4]);
    expect(windows.map((w) => w.turns[0].role)).toEqual(['user', 'user']);
    expect(windowsOf(turns, 2).map((w) => w.turns.length)).toEqual([2, 2]);
  });

  it('keeps the fullest caption of a line, not each partial', () => {
    expect(wordsIn(testRun(), turns[1])).toBe('Long day today');
  });

  it('resamples to 16 kHz', () => {
    expect(to16k(tone(1, 500)).length).toBe(LISTENER_RATE);
  });
});

describe('scoreRun', () => {
  it("hands the scorer each window's clips and words, and keeps the median", () => {
    let seen;
    const scorer = (manifest) => {
      seen = JSON.parse(readFileSync(manifest, 'utf8'));
      for (const w of seen.windows) {
        for (const t of w.conversation) expect(existsSync(t.content[1].audio)).toBe(true);
      }
      const reply = seen.windows[0].conversation[1].content[1].audio;
      seen.replyBytes = statSync(reply).size;
      seen.replyChannel = new Int16Array(readFileSync(reply).buffer.slice(44))[100];
      return JSON.stringify({ model: 'fake-listener', scores: { w2: 0.25, w4: 0.75 } });
    };
    const result = scoreRun(testRun(), scorer, { readWav });
    expect(result).toMatchObject({ model: 'fake-listener', scored: 2, median: 0.5 });
    expect(result.caveat).toBe(NOT_CHECKED_ON_FERNI); // every saved score says it is unchecked on Sonic
    expect(seen.windows.map((w) => w.id)).toEqual(['w2', 'w4']);
    expect(seen.windows[0].conversation[0].content[0].text).toBe('Long day today');
    expect(seen.replyBytes).toBe(44 + 2.5 * LISTENER_RATE * 2); // 3.5 s to 6.0 s
    expect(seen.replyChannel).toBe(-2000); // Ferni's own track, not the caller's
  });

  it('removes the clips afterwards', () => {
    let dirOf;
    scoreRun(
      testRun(),
      (manifest) => {
        dirOf = manifest;
        return JSON.stringify({ model: 'fake-listener', scores: {} });
      },
      { readWav }
    );
    expect(existsSync(dirOf)).toBe(false);
  });
});

describe('scorer output', () => {
  it('drops a missing or non-number score instead of counting it', () => {
    const out = parseScorerOutput('{"model":"m","scores":{"a":1,"b":"x"}}', ['a', 'b', 'c']);
    expect(out.scores).toEqual({ a: 1, b: null, c: null });
  });

  it('refuses output with no model name', () => {
    expect(() => parseScorerOutput('{"scores":{}}', [])).toThrow('no model name');
  });

  it('takes the middle of the scored windows', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
  });
});
