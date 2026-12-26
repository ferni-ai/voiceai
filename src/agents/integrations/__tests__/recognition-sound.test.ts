import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VOICED_TAKES } from '../../shared/reaction-clips.js';
import { newRecognitionTurn, noteRecognition, recognitionTakes } from '../recognition-sound.js';
import { attachTurnOpeningSound, earlyOpeningClip } from '../turn-opening-sound.js';

const ON = { MEMORY_RECOGNITION_SOUND: 'on' };
const facts = [{ entity: 'user' }, { entity: 'Jen' }, { entity: 'Biscuit' }, { entity: 'Will' }];
const rendered = () => new ArrayBuffer(4800);
let n = 0;
const freshCall = () => `call-${++n}`;

/** Whether these words, with these remembered subjects, earn a recognition take. */
const hears = (words: string, entities: string[]): boolean => {
  const id = freshCall();
  noteRecognition(
    id,
    words,
    entities.map((entity) => ({ entity })),
    ON
  );
  return recognitionTakes(id, 'ferni', rendered, ON).length > 0;
};

describe('which names count', () => {
  it('finds a remembered proper name said as a whole word, case and all', () => {
    expect(hears('I had lunch with Jen today.', ['user', 'Jen'])).toBe(true);
    expect(hears('Biscuit chewed my shoe!', ['Biscuit'])).toBe(true);
    expect(hears('Jenny says hi.', ['Jen'])).toBe(false);
    expect(hears('my friend jen called', ['Jen'])).toBe(false);
  });

  it('skips words that are not names, and an everyday word opening a sentence', () => {
    expect(hears('Mom says hi, user too.', ['Mom', 'user', 'mom'])).toBe(false);
    expect(hears('Will you remind me later?', ['Will'])).toBe(false);
    expect(hears('Okay. Will you remind me?', ['Will'])).toBe(false);
    expect(hears('I finally called Will back.', ['Will'])).toBe(true);
  });
});

describe('noteRecognition and recognitionTakes', () => {
  it('gives the kept recognition takes once, on the turn the name was said', () => {
    const id = freshCall();
    expect(recognitionTakes(id, 'ferni', rendered, ON)).toEqual([]);
    noteRecognition(id, 'Jen got the promotion', facts, ON);
    expect(recognitionTakes(id, 'ferni', rendered, ON)).toEqual(VOICED_TAKES.recognition);
    expect(recognitionTakes(id, 'ferni', rendered, ON)).toEqual([]); // taken once
  });

  it('once per name and two names a call', () => {
    const id = freshCall();
    const turn = (words: string): readonly string[] => {
      newRecognitionTurn(id);
      noteRecognition(id, words, facts, ON);
      return recognitionTakes(id, 'ferni', rendered, ON);
    };
    expect(turn('Jen called')).not.toEqual([]);
    expect(turn('Jen called again')).toEqual([]);
    expect(turn('Biscuit is sick')).not.toEqual([]);
    expect(turn('I saw Will')).toEqual([]);
  });

  it('falls back to the plain "Oh" clip when no take is rendered for the voice', () => {
    const id = freshCall();
    noteRecognition(id, 'Jen says hi', facts, ON);
    expect(recognitionTakes(id, 'ferni', () => null, ON)).toEqual(['Oh']);
  });

  it('off notes nothing; shadow notes and logs but changes no opener', () => {
    const off = freshCall();
    noteRecognition(off, 'Jen says hi', facts, {});
    expect(recognitionTakes(off, 'ferni', rendered, ON)).toEqual([]);
    const shadow = freshCall();
    const env = { MEMORY_RECOGNITION_SOUND: 'shadow' };
    noteRecognition(shadow, 'Jen says hi', facts, env);
    expect(recognitionTakes(shadow, 'ferni', rendered, env)).toEqual([]);
  });
});

describe('earlyOpeningClip with recognition takes', () => {
  const takes = ['Ohh!', 'Ah!'];

  it('plays a recognition take in place of "Mm", even on a short turn', () => {
    expect(earlyOpeningClip('We went hiking with Jen.', null, false, takes)).toBe('Ohh!');
    expect(earlyOpeningClip('Remember Jen?', null, false, takes)).toBe('Ohh!');
    expect(earlyOpeningClip('Remember Jen?', 'Ohh!', false, takes)).toBe('Ah!');
  });

  it('never on hard or grave news, a laugh, or a grave call', () => {
    expect(earlyOpeningClip('Jen passed away last week.', null, false, takes)).toBe('Mm');
    expect(earlyOpeningClip('Jen and I broke up.', null, false, takes)).toBe('Oof');
    expect(earlyOpeningClip('haha Jen is wild', null, false, takes)).toBeNull();
    expect(earlyOpeningClip('We went hiking with Jen.', null, true, takes)).toBe('Mm');
  });
});

describe('the early opener plays the take for a remembered name', () => {
  afterEach(() => vi.useRealTimers());

  it('note from the recall hook -> recognition take at the turn, then back to "Mm"', () => {
    vi.useFakeTimers({ now: 10_000 });
    vi.stubEnv('MEMORY_RECOGNITION_SOUND', 'on');
    const id = freshCall();
    const session = new EventEmitter();
    const played: string[] = [];
    let transcript = '';
    attachTurnOpeningSound(
      session,
      { playClip: (t) => (played.push(t), true), lastPlayedAt: () => 0 },
      () => transcript,
      () => false,
      {
        waitMs: 120,
        replyTextSince: () => false,
        clipMs: () => 450,
        holdReply: () => undefined,
        recognitionTakes: () => recognitionTakes(id, 'ferni', rendered),
      }
    );
    const turn = (words: string): void => {
      transcript = words;
      newRecognitionTurn(id);
      session.emit('user_state_changed', { newState: 'speaking' });
      noteRecognition(id, words, facts);
      vi.advanceTimersByTime(1500);
      session.emit('user_state_changed', { newState: 'listening' });
      session.emit('agent_state_changed', { newState: 'thinking' });
      vi.advanceTimersByTime(200);
      session.emit('agent_state_changed', { newState: 'speaking' });
      vi.advanceTimersByTime(3000);
    };
    turn('We went hiking with Jen on Saturday.');
    expect(VOICED_TAKES.recognition).toContain(played[0]);
    turn('The weather was perfect all day.'); // the opener skips the next turn
    turn('Then we got pizza after the hike.');
    expect(played.slice(1)).toEqual(['Mm']);
    vi.unstubAllEnvs();
  });
});
