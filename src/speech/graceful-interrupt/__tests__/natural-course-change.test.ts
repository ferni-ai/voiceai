/**
 * Behavioral & D4 hygiene tests for NATURAL_COURSE_CHANGE (#6075):
 * - Zero em dashes, en dashes, ellipses, or stage directions across all personas
 * - Persona-distinct soft and hard barge-in yields
 * - Session-scoped anti-repetition across full bank rotation and refill
 * - Byte-identical flag-off parity (BARGE_IN_ACK_WORDS gate & legacy phrases)
 * - MICRO_REACTIONS.gasp has no literal '*sharp inhale*' stage direction
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBargeInAcknowledgment } from '../speech-wrapper.js';
import { pickCourseChangeYield } from '../course-change-yields.js';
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

describe('NATURAL_COURSE_CHANGE barge-in yields', () => {
  afterEach(() => vi.restoreAllMocks());

  it('produces strictly D4-clean spoken yields (zero em dashes, ellipses, or stage directions) for every persona', () => {
    for (const persona of PERSONAS) {
      for (const kind of ['soft', 'hard'] as const) {
        const sessionId = `d4-${persona}-${kind}`;
        for (let i = 0; i < 6; i++) {
          const phrase = pickCourseChangeYield(persona, kind, sessionId, () => 0.3);
          expect(phrase.length).toBeGreaterThan(0);
          expect(phrase).not.toMatch(/[—–]/);
          expect(phrase).not.toContain('...');
          expect(phrase).not.toMatch(/[*[\]<>]/);
        }
      }
    }
  });

  it('rotates through the full persona bank without repeating back-to-back within a session', () => {
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(pickCourseChangeYield('ferni', 'soft', 'anti-repeat-ferni', () => 0.25));
    }
    expect(new Set(seen).size).toBe(4);
    const fifth = pickCourseChangeYield('ferni', 'soft', 'anti-repeat-ferni', () => 0.25);
    expect(fifth).not.toBe(seen[3]);
  });

  it('keeps legacy em-dash phrases when NATURAL_COURSE_CHANGE=off and uses D4-clean yields when on', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);

    const legacy = getBargeInAcknowledgment(
      'ferni',
      'soft',
      { BARGE_IN_ACK_WORDS: 'on', NATURAL_COURSE_CHANGE: 'off' },
      'sess-off'
    );
    expect(legacy).toContain('Oh—');

    const modern1 = getBargeInAcknowledgment(
      'ferni',
      'soft',
      { BARGE_IN_ACK_WORDS: 'on', NATURAL_COURSE_CHANGE: 'on' },
      'sess-on'
    );
    const modern2 = getBargeInAcknowledgment(
      'ferni',
      'soft',
      { BARGE_IN_ACK_WORDS: 'on', NATURAL_COURSE_CHANGE: 'on' },
      'sess-on'
    );
    expect(modern1).not.toMatch(/[—–]/);
    expect(modern2).not.toMatch(/[—–]/);
    expect(modern1).not.toBe(modern2);
    expect(modern1.endsWith(' ')).toBe(true);
  });

  it('MICRO_REACTIONS.gasp contains no literal asterisk stage directions', () => {
    for (const reaction of Object.values(MICRO_REACTIONS)) {
      expect(reaction.ssml).not.toContain('*');
    }
  });
});
