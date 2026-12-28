/**
 * HUMAN_SPONTANEOUS_SPEECH (#6060) selector: persona-distinct banks, D4 voice hygiene, no
 * praise openers, session anti-repeat, persona ids through personas/identity, and the
 * caller's own line whenever the call is grave or a read throws. The live callers' rows
 * live with them (never-silent-tool-wait.test.ts, mind-paced-bridge-and-logging.test.ts).
 */
import { describe, expect, it } from 'vitest';
import { resetSpontaneousSpeechSession, spontaneousLineOr } from '../../index.js';
import {
  bankPersonaFor,
  SPONTANEOUS_VOICE_BANKS,
  type SpontaneousSpeechKind,
} from '../persona-banks.js';

const KINDS: readonly SpontaneousSpeechKind[] = ['tool_wait', 'mind_paced_bridge'];
const PERSONAS = Object.keys(SPONTANEOUS_VOICE_BANKS) as Array<
  keyof typeof SPONTANEOUS_VOICE_BANKS
>;
const allPhrases = (kind: SpontaneousSpeechKind): string[] =>
  PERSONAS.flatMap((p) => [...SPONTANEOUS_VOICE_BANKS[p][kind]]);
const FALLBACK = 'the caller-owned line';
const fallback = (): string => FALLBACK;

describe('spontaneous micro-speech banks', () => {
  it('every phrase is D4-clean: no dashes, ellipses, stage directions or ALL-CAPS', () => {
    for (const kind of KINDS) {
      const phrases = allPhrases(kind);
      expect(phrases.length).toBeGreaterThanOrEqual(PERSONAS.length * 4);
      for (const phrase of phrases) {
        expect(phrase).not.toMatch(/[—–]/);
        expect(phrase).not.toContain('...');
        expect(phrase).not.toMatch(/[*[\]<>]/);
        expect(phrase).not.toMatch(/\b[A-Z]{2,}\b/);
      }
    }
  });

  it('no phrase grades what the caller said ("good question", "love that question")', () => {
    const praise = /\b(good|great|fair|nice|love that)\s+(question|thought|point)\b/i;
    for (const kind of KINDS) {
      expect(allPhrases(kind).filter((p) => praise.test(p))).toEqual([]);
    }
  });

  it('resolves persona ids and aliases through personas/identity, else Ferni', () => {
    expect(bankPersonaFor('maya')).toBe('maya-santos');
    expect(bankPersonaFor('Peter')).toBe('peter-john');
    expect(bankPersonaFor('nayan-patel')).toBe('nayan-patel');
    expect(bankPersonaFor('joel-dickson')).toBe('ferni'); // a known persona with no bank
    expect(bankPersonaFor('not-a-persona')).toBe('ferni');
    expect(bankPersonaFor(undefined)).toBe('ferni');
  });
});

describe('spontaneousLineOr', () => {
  it('gives each persona its own phrasing rather than one global bank', () => {
    const first = PERSONAS.map((persona) => {
      const key = `distinct-${persona}`;
      const line = spontaneousLineOr(
        { kind: 'tool_wait', personaId: () => persona, sessionKey: key, rng: () => 0.1 },
        fallback
      );
      resetSpontaneousSpeechSession(key);
      return line;
    });
    expect(first).not.toContain(FALLBACK);
    expect(new Set(first).size).toBe(PERSONAS.length);
  });

  it('never repeats within a session until the bank rotates, nor back-to-back on refill', () => {
    const session = {};
    const ask = (): string =>
      spontaneousLineOr(
        { kind: 'tool_wait', personaId: () => 'ferni', sessionKey: session, rng: () => 0.42 },
        fallback
      );
    const round = Array.from({ length: SPONTANEOUS_VOICE_BANKS.ferni.tool_wait.length }, ask);
    expect(new Set(round).size).toBe(round.length);
    expect(ask()).not.toBe(round.at(-1));
  });

  it('a grave call gets the caller-owned line for every kind, never a filler', () => {
    for (const kind of KINDS) {
      const line = spontaneousLineOr(
        { kind, personaId: () => 'maya-santos', sessionKey: 'grave-session', grave: () => true },
        fallback
      );
      expect(line).toBe(FALLBACK);
    }
    const notGrave = spontaneousLineOr(
      { kind: 'tool_wait', personaId: () => 'maya-santos', grave: () => false },
      fallback
    );
    expect(SPONTANEOUS_VOICE_BANKS['maya-santos'].tool_wait).toContain(notGrave);
  });

  it('a persona or grave read that throws gets the caller-owned line', () => {
    const boom = (): never => {
      throw new Error('userData is not set');
    };
    expect(spontaneousLineOr({ kind: 'tool_wait', grave: boom }, fallback)).toBe(FALLBACK);
    expect(spontaneousLineOr({ kind: 'tool_wait', personaId: boom }, fallback)).toBe(FALLBACK);
  });
});
