import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOMENT_TAKES } from '../../shared/reaction-clips.js';
import { voicedTakeTexts } from '../../shared/voiced-take-render.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { noteCallerWords, resetMinorCare } from '../../../utils/minor-care.js';
import { momentTakes, momentTakesFor } from '../moment-sounds.js';
import { callIsGrave } from '../presence-heavy.js';
import { attachTurnOpeningSound, earlyOpeningClip } from '../turn-opening-sound.js';

const ON = { MOMENT_SOUNDS: 'on' };
const rendered = () => new ArrayBuffer(4800);
let n = 0;
const freshCall = () => `moment-${++n}`;

describe('momentTakes', () => {
  it('a win gets the cheer takes, a story turning the lean-in takes', () => {
    expect(
      momentTakes(freshCall(), 'I got the job at the clinic!', 'ferni', rendered, { env: ON })
    ).toEqual(MOMENT_TAKES.win);
    expect(
      momentTakes(freshCall(), "You won't believe who showed up at the party", 'ferni', rendered, {
        env: ON,
      })
    ).toEqual(MOMENT_TAKES.story);
    expect(
      momentTakes(freshCall(), 'We went hiking on Saturday.', 'ferni', rendered, { env: ON })
    ).toEqual([]);
  });

  it("their birthday today gets the birthday takes; one next week doesn't", () => {
    const say = (words: string) => momentTakes(freshCall(), words, 'ferni', rendered, { env: ON });
    expect(say("It's my birthday today, I'm thirty!")).toEqual(MOMENT_TAKES.birthday);
    expect(say('I turned 40 today, can you believe it')).toEqual(MOMENT_TAKES.birthday);
    expect(say('My birthday is next week, any ideas?')).toEqual([]);
  });

  it('"guess what" alone is not a win: bad news opens that way too', () => {
    expect(
      momentTakes(freshCall(), 'Guess what, the car broke down', 'ferni', rendered, { env: ON })
    ).toEqual([]);
  });

  it('two a call at most', () => {
    const id = freshCall();
    const win = () =>
      momentTakes(id, 'I passed the bar exam, I did it', 'ferni', rendered, { env: ON });
    expect(win()).not.toEqual([]);
    expect(win()).not.toEqual([]);
    expect(win()).toEqual([]);
  });

  it('only takes rendered for the voice; none ready -> none', () => {
    const only = (t: string) => (t === MOMENT_TAKES.win[1] ? rendered() : null);
    expect(momentTakes(freshCall(), 'We won the league!', 'ferni', only, { env: ON })).toEqual([
      MOMENT_TAKES.win[1],
    ]);
    expect(
      momentTakes(freshCall(), 'We won the league!', 'ferni', () => null, { env: ON })
    ).toEqual([]);
  });

  it('off and shadow change no opener', () => {
    expect(momentTakes(freshCall(), 'We won the league!', 'ferni', rendered, { env: {} })).toEqual(
      []
    );
    const shadow = { MOMENT_SOUNDS: 'shadow' };
    expect(
      momentTakes(freshCall(), 'We won the league!', 'ferni', rendered, { env: shadow })
    ).toEqual([]);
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

describe('skipped on any doubt, and read over the whole call', () => {
  afterEach(() => {
    resetCrisisCallRisk();
    resetMinorCare();
  });

  /** A call whose history holds the caller's `said` lines (and Ferni's `ferni` lines after). */
  const call = (said: readonly string[], ferni: readonly string[] = []) => {
    const id = freshCall();
    const items = [
      ...said.map((textContent) => ({ type: 'message', role: 'user', textContent })),
      ...ferni.map((textContent) => ({ type: 'message', role: 'assistant', textContent })),
    ];
    return { id, session: { userData: { services: { sessionId: id } }, history: { items } } };
  };
  const takes = (words: string, c = call([])) =>
    momentTakes(c.id, words, 'ferni', rendered, { env: ON, session: c.session });
  /** What the opener plays with the flag on, and on main (no takes), for one turn. */
  const opener = (words: string) => {
    const grave = callIsGrave(undefined, [words]);
    const head = earlyOpeningClip(words, null, grave, grave ? [] : takes(words));
    return { head, main: earlyOpeningClip(words, null, grave) };
  };

  it.each([
    "I'm finally done with it all",
    'I finally finished the letter for my family, they will understand',
    'I passed out at work today and nobody noticed',
    'I got in a car accident on the way home',
    "I won't need any of it, I'm giving everything away",
    "We won't make it through the winter",
    'Out of nowhere he grabbed my arm and shoved me',
    'And then she said she was leaving me for good',
    "You won't believe what he did to me last night",
    "It's my birthday today and I am all alone",
  ])('"%s": the plain clip, as on main', (words) => {
    const { head, main } = opener(words);
    expect(head).toBe(main);
    expect(Object.values(MOMENT_TAKES).flat()).not.toContain(head);
  });

  it('"won\'t" is not "won": no cheer; a real win still cheers', () => {
    expect(takes("I won't lie, the drive home was long")).toEqual([]);
    expect(takes('We won the league on Saturday!')).toEqual(MOMENT_TAKES.win);
    expect(takes('I got in trouble at school today')).toEqual([]); // "got in" alone is not a win
  });

  it('a grave turn the word list misses is still held (the turn read)', () => {
    expect(takes('I won the raffle but my mom is in the ICU')).toEqual([]);
    expect(takes('we got engaged right after the miscarriage')).toEqual([]);
    expect(takes('I got promoted the day of the memorial')).toEqual([]);
  });

  it('hard news four turns back: no cheer now; the same call without it cheers', () => {
    const later = ['ok', 'yeah', 'anyway'];
    const grief = call(['my grandma died last week', ...later]);
    expect(takes('oh and I got the job at the clinic!', grief)).toEqual([]);
    const light = call(['work was busy', ...later]);
    expect(takes('oh and I got the job at the clinic!', light)).toEqual(MOMENT_TAKES.win);
  });

  it('the live wiring (momentTakesFor) reads the call too', () => {
    vi.stubEnv('MOMENT_SOUNDS', 'on');
    const grief = call(['my grandma died last week', 'ok', 'yeah', 'anyway']);
    const light = call(['work was busy', 'ok', 'yeah', 'anyway']);
    const live = (c: ReturnType<typeof call>) =>
      momentTakesFor(c.id, c.session, () => 'ferni', rendered)('I got the job at the clinic!');
    expect(live(grief)).toEqual([]);
    expect(live(light)).toEqual(MOMENT_TAKES.win);
    vi.unstubAllEnvs();
  });

  it('a minor-held call, or crisis risk noted on it: no moment sound', () => {
    const minor = call(['school was fine']);
    noteCallerWords(minor.id, "i'm 14", { env: { MINOR_CARE: 'on' } });
    expect(takes('I passed the driving test today!', minor)).toEqual([]);
    const risk = call(['work was fine']);
    noteCrisisRisk(risk.id);
    expect(takes('I passed the driving test today!', risk)).toEqual([]);
  });

  it('the call ending, or them leaving: no moment sound', () => {
    const ending = call(['work was fine'], ['Okay, bye Sam, talk soon!']);
    expect(takes('oh wait, I got the job at the clinic!', ending)).toEqual([]);
    expect(takes('I got the job, anyway I gotta go, bye!')).toEqual([]);
  });

  it('a venting turn: no cheer', () => {
    expect(takes("I got promoted but I'm so stressed")).toEqual([]);
  });

  it('a held turn spends none of the two a call', () => {
    const c = call(['work was fine']);
    expect(takes("I'm finally done with it all, I did it", c)).toEqual([]);
    expect(takes('I passed the bar exam!', c)).toEqual(MOMENT_TAKES.win);
    expect(takes('We won the league!', c)).toEqual(MOMENT_TAKES.win);
  });
});
