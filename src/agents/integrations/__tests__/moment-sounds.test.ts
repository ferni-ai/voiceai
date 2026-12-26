import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOMENT_TAKES } from '../../shared/reaction-clips.js';
import { voicedTakeTexts } from '../../shared/voiced-take-render.js';
import { momentTakes } from '../moment-sounds.js';
import { attachTurnOpeningSound, earlyOpeningClip } from '../turn-opening-sound.js';

const ON = { MOMENT_SOUNDS: 'on' };
const rendered = () => new ArrayBuffer(4800);
let n = 0;
const freshCall = () => `moment-${++n}`;

describe('momentTakes', () => {
  it('a win gets the cheer takes, a story turning the lean-in takes', () => {
    expect(momentTakes(freshCall(), 'I got the job at the clinic!', 'ferni', rendered, ON)).toEqual(
      MOMENT_TAKES.win
    );
    expect(
      momentTakes(
        freshCall(),
        "You won't believe who showed up at the party",
        'ferni',
        rendered,
        ON
      )
    ).toEqual(MOMENT_TAKES.story);
    expect(momentTakes(freshCall(), 'We went hiking on Saturday.', 'ferni', rendered, ON)).toEqual(
      []
    );
  });

  it("their birthday today gets the birthday takes; one next week doesn't", () => {
    const say = (words: string) => momentTakes(freshCall(), words, 'ferni', rendered, ON);
    expect(say("It's my birthday today, I'm thirty!")).toEqual(MOMENT_TAKES.birthday);
    expect(say('I turned 40 today, can you believe it')).toEqual(MOMENT_TAKES.birthday);
    expect(say('My birthday is next week, any ideas?')).toEqual([]);
  });

  it('"guess what" alone is not a win: bad news opens that way too', () => {
    expect(
      momentTakes(freshCall(), 'Guess what, the car broke down', 'ferni', rendered, ON)
    ).toEqual([]);
  });

  it('two a call at most', () => {
    const id = freshCall();
    const win = () => momentTakes(id, 'I passed the bar exam, I did it', 'ferni', rendered, ON);
    expect(win()).not.toEqual([]);
    expect(win()).not.toEqual([]);
    expect(win()).toEqual([]);
  });

  it('only takes rendered for the voice; none ready -> none', () => {
    const only = (t: string) => (t === MOMENT_TAKES.win[1] ? rendered() : null);
    expect(momentTakes(freshCall(), 'We won the league!', 'ferni', only, ON)).toEqual([
      MOMENT_TAKES.win[1],
    ]);
    expect(momentTakes(freshCall(), 'We won the league!', 'ferni', () => null, ON)).toEqual([]);
  });

  it('off and shadow change no opener', () => {
    expect(momentTakes(freshCall(), 'We won the league!', 'ferni', rendered, {})).toEqual([]);
    const shadow = { MOMENT_SOUNDS: 'shadow' };
    expect(momentTakes(freshCall(), 'We won the league!', 'ferni', rendered, shadow)).toEqual([]);
  });
});

describe('earlyOpeningClip with moment takes', () => {
  const takes = ['Ayyy!', 'Woo!'];

  it('plays a moment take in place of "Oh", never twice running', () => {
    expect(earlyOpeningClip('Guess what, I got the job!', null)).toBe('Oh');
    expect(earlyOpeningClip('Guess what, I got the job!', null, false, takes)).toBe('Ayyy!');
    expect(earlyOpeningClip('Guess what, I got the job!', 'Ayyy!', false, takes)).toBe('Woo!');
  });

  it('never on grief, hard news, a laugh, a short turn or a grave call', () => {
    expect(earlyOpeningClip('I got the job but Mom died.', null, false, takes)).toBe('Mm');
    expect(earlyOpeningClip('I got promoted and I am exhausted.', null, false, takes)).toBe('Oh');
    expect(earlyOpeningClip('haha we won', null, false, takes)).toBeNull();
    expect(earlyOpeningClip('I won!', null, false, takes)).toBeNull();
    expect(earlyOpeningClip('Guess what, I got the job!', null, true, takes)).toBe('Mm');
  });
});

describe('voicedTakeTexts renders the moment takes only with MOMENT_SOUNDS=on', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('on: rendered alongside the kept takes; shadow and off: not', () => {
    vi.stubEnv('VOICED_PRESENCE', 'on');
    vi.stubEnv('MOMENT_SOUNDS', 'on');
    expect(voicedTakeTexts()).toEqual(expect.arrayContaining([...MOMENT_TAKES.story]));
    vi.stubEnv('MOMENT_SOUNDS', 'shadow');
    expect(voicedTakeTexts()).not.toContain(MOMENT_TAKES.story[0]);
    vi.stubEnv('MOMENT_SOUNDS', 'off');
    expect(voicedTakeTexts()).not.toContain(MOMENT_TAKES.win[0]);
  });
});

describe('the early opener plays the moment take', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('"I got the job" -> a cheer at the turn', () => {
    vi.useFakeTimers({ now: 10_000 });
    vi.stubEnv('MOMENT_SOUNDS', 'on');
    const id = freshCall();
    const session = new EventEmitter();
    const played: string[] = [];
    attachTurnOpeningSound(
      session,
      { playClip: (t) => (played.push(t), true), lastPlayedAt: () => 0 },
      () => 'Guess what, I got the job at the clinic!',
      () => false,
      {
        waitMs: 120,
        replyTextSince: () => false,
        clipMs: () => 450,
        holdReply: () => undefined,
        momentTakes: (said) => momentTakes(id, said, 'ferni', rendered),
      }
    );
    session.emit('user_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(1500);
    session.emit('user_state_changed', { newState: 'listening' });
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(200);
    expect(MOMENT_TAKES.win).toContain(played[0]);
  });
});
