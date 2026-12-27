/**
 * NATURAL_COURSE_CHANGE (#6075): the acknowledgment at the start of an answer
 * after the caller changed course.
 * - takes the new point on board; never hands the floor back (prod 2026-10-13)
 * - no dashes, ellipses or markup; no back-to-back repeat within a session
 * - adds nothing unless BARGE_IN_ACK_WORDS=on; legacy phrases when the flag is off
 * - never cuts the reply or drops the 988 line of a crisis reply
 * - leaves the gasp micro-reaction as it is on main
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createInterruptAwareTransform,
  getBargeInAcknowledgment,
  wrapSpeechWithInterruptAwareness,
} from '../speech-wrapper.js';
import { pickCourseChangeAck } from '../course-change-acks.js';
import { MICRO_REACTIONS } from '../../sesame-inspired/micro-reactions.js';

const PERSONAS = [
  'ferni',
  'maya-santos',
  'alex-chen',
  'jordan-taylor',
  'peter-john',
  'nayan-patel',
  'joel-dickson',
] as const;

// Words that give the turn back to the caller. At the start of an answer they
// read as "Go ahead!Sure." (prod 2026-10-13).
const FLOOR_BACK =
  /\b(go ahead|go on|go first|you go|go for it|all yours|tell me|listening|jump in|jump right in|floor|continue|carry on|by all means|shoot|take it|your turn|what were you saying)\b|\?/i;

const BOTH_ON = { BARGE_IN_ACK_WORDS: 'on', NATURAL_COURSE_CHANGE: 'on' };
const spoken = (ssml: string): string => ssml.replace(/<[^>]+>/g, '');

/** Every phrase in a persona's bank: a fresh session's bag yields each one once. */
function bankOf(persona: string, kind: 'soft' | 'hard'): Set<string> {
  const seen = new Set<string>();
  for (let i = 0; i < 8; i++)
    seen.add(pickCourseChangeAck(persona, kind, `bank-${persona}-${kind}`));
  return seen;
}

const CRISIS_REPLY =
  "I'm really glad you told me. Please call or text 988 right now, and stay with me while you do.";

describe('NATURAL_COURSE_CHANGE acknowledgments', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('produces strictly D4-clean phrases (no em dashes, ellipses or markup) for every persona', () => {
    for (const persona of PERSONAS) {
      for (const kind of ['soft', 'hard'] as const) {
        const sessionId = `d4-${persona}-${kind}`;
        for (let i = 0; i < 6; i++) {
          const phrase = pickCourseChangeAck(persona, kind, sessionId, () => 0.3);
          expect(phrase.length).toBeGreaterThan(0);
          expect(phrase).not.toMatch(/[—–]/);
          expect(phrase).not.toContain('...');
          expect(phrase).not.toMatch(/[*[\]<>]/);
        }
      }
    }
  });

  it('never hands the floor back at the start of the answer', () => {
    for (const persona of PERSONAS) {
      for (const kind of ['soft', 'hard'] as const) {
        const bank = bankOf(persona, kind);
        expect(bank.size).toBeGreaterThanOrEqual(3);
        for (const phrase of bank) expect(phrase).not.toMatch(FLOOR_BACK);
      }
    }
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const ack = getBargeInAcknowledgment('jordan-taylor', 'soft', BOTH_ON, 'floor-jordan');
    expect(ack).not.toBe('');
    expect(spoken(`${ack}Sure.`)).not.toMatch(FLOOR_BACK);
  });

  it('rotates through the full persona bank without repeating back-to-back within a session', () => {
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(pickCourseChangeAck('ferni', 'soft', 'anti-repeat-ferni', () => 0.25));
    }
    expect(new Set(seen).size).toBe(4);
    const fifth = pickCourseChangeAck('ferni', 'soft', 'anti-repeat-ferni', () => 0.25);
    expect(fifth).not.toBe(seen[3]);
  });

  it('adds nothing unless BARGE_IN_ACK_WORDS=on, even with NATURAL_COURSE_CHANGE=on', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    expect(getBargeInAcknowledgment('ferni', 'soft', { NATURAL_COURSE_CHANGE: 'on' }, 's')).toBe(
      ''
    );
  });

  it('keeps legacy phrases when NATURAL_COURSE_CHANGE=off and uses the new bank when on', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const legacy = getBargeInAcknowledgment(
      'ferni',
      'soft',
      { BARGE_IN_ACK_WORDS: 'on', NATURAL_COURSE_CHANGE: 'off' },
      'sess-off'
    );
    expect(legacy).toContain('Oh—');

    const modern1 = getBargeInAcknowledgment('ferni', 'soft', BOTH_ON, 'sess-on');
    const modern2 = getBargeInAcknowledgment('ferni', 'soft', BOTH_ON, 'sess-on');
    expect(modern1).not.toMatch(/[—–]/);
    expect(modern2).not.toMatch(/[—–]/);
    expect(modern1).not.toBe(modern2);
    expect(modern1.endsWith(' ')).toBe(true);
  });

  it('keeps the whole crisis reply and its 988 line after the acknowledgment', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0); // always adds the acknowledgment
    vi.stubEnv('BARGE_IN_ACK_WORDS', 'on');
    vi.stubEnv('NATURAL_COURSE_CHANGE', 'on');
    const context = {
      wasInterrupted: true,
      interruptType: 'soft' as const,
      personaId: 'ferni',
      sessionId: 'crisis-course-change',
    };

    const wrapped = spoken(wrapSpeechWithInterruptAwareness(CRISIS_REPLY, context).text);
    expect(wrapped.endsWith(CRISIS_REPLY)).toBe(true);
    expect(wrapped.length).toBeGreaterThan(CRISIS_REPLY.length); // the ack was added
    expect(wrapped).toContain('call or text 988');

    const stream = createInterruptAwareTransform({ ...context, sessionId: 'crisis-stream' });
    const writer = stream.writable.getWriter();
    const reader = stream.readable.getReader();
    const chunks: string[] = [];
    const read = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        chunks.push(value);
      }
    })();
    await writer.write(CRISIS_REPLY);
    await writer.close();
    await read;
    const streamed = spoken(chunks.join(''));
    expect(streamed.endsWith(CRISIS_REPLY)).toBe(true);
    expect(streamed.length).toBeGreaterThan(CRISIS_REPLY.length);
  });

  it('leaves the gasp micro-reaction as it is on main', () => {
    expect(MICRO_REACTIONS.gasp.ssml).toBe(
      '<emotion value="surprised"/><speed ratio="1.2"/>*sharp inhale*<break time="80ms"/>'
    );
  });
});
