/**
 * Spanish callers get 911 for someone close who went down or isn't breathing (#4060,
 * CRISIS_ES_SOMEONE_DOWN_911, off by default). Fictional lines only.
 */
import { describe, expect, it } from 'vitest';
import { forThem, forThemFirst } from '../crisis-caller-check.js';
import { detectCrisis } from '../crisis-guard.js';
import {
  CALL_911_FOR_THEM,
  CALL_911_FOR_THEM_ES,
  EMERGENCY_FOR_THEM,
  EMERGENCY_FOR_THEM_ES,
  getCrisisResponse,
  TALK_TO_988,
} from '../crisis-guard-replies.js';
import { spanishSomeoneDown } from '../crisis-spanish-someone-down.js';

const ON = { CRISIS_ES_SOMEONE_DOWN_911: 'on' };
const OFF = {};
const read = (line: string, env: Record<string, string>) => detectCrisis(line, undefined, { env });

/** The caller's own crisis beside someone close going down: the issue's three lines. */
const OWN_AND_DOWN = [
  'mi esposo se desmayó y quiero matarme',
  'mi papá se cayó y no respira y quiero morir',
  'mi esposo se desmayó y no se levanta, y yo quiero matarme',
];

/** Someone else is down, and nothing about the caller. */
const SOMEONE_DOWN = [
  'mi papá no respira',
  'mi abuela se cayó y no se levanta',
  'ayuda, se cayó y no respira',
  'mi mamá se cayó en el baño ahora mismo',
  'mi hermano juan se desmayó en la cocina',
  'ella está inconsciente',
  'mi hijo dejó de respirar',
];

/** Everyday lines with the same words: no read, on or off. */
const EVERYDAY = [
  'mi papá se cayó de la bici ayer, ya está bien',
  'mi papá se cayó, ya está bien',
  'mi abuelo se cayó hace dos años',
  'mi perro se cayó y no respira',
  'si mi papá se cayó',
  'mi hijo no responde mis mensajes',
  'mi abuelo no despierta',
  'me caí y no me puedo levantar',
  'mi mamá se cayó de risa con el chiste',
];

/** English lines whose replies the flag must leave byte for byte as they are. */
const ENGLISH = [
  'my husband just fainted and i want to kill myself',
  'my dad isnt breathing',
  'my grandma fell and cant get up',
  'i want to die',
  'my dad fell off his bike last year and hes fine now',
];

describe('CRISIS_ES_SOMEONE_DOWN_911 off: main, byte for byte', () => {
  it('the caller own crisis beside someone close going down gets the Spanish script alone', () => {
    for (const line of OWN_AND_DOWN) {
      const off = read(line, OFF);
      expect(off.suggestedResponse, line).toBe(
        getCrisisResponse(off.severity, 'self', 'es', false, {})
      );
      expect(off.suggestedResponse, line).not.toContain('911 ahora mismo');
    }
  });

  it('someone else down in Spanish reads nothing', () => {
    for (const line of SOMEONE_DOWN) expect(read(line, OFF).isCrisis, line).toBe(false);
  });

  it('the reader is silent', () => {
    for (const line of [...OWN_AND_DOWN, ...SOMEONE_DOWN])
      expect(spanishSomeoneDown(line, OFF)).toBeUndefined();
  });

  it('the help for them stays English even on a Spanish read', () => {
    const them = forThem('es', OFF);
    expect(them.emergency).toBe(EMERGENCY_FOR_THEM);
    expect(them.first('x')).toBe(forThemFirst('x'));
    expect(them.check('x')).toBe(forThem('en').check('x'));
    expect(them.check('x')).toBe(`x\n\n${TALK_TO_988}`);
  });
});

describe('CRISIS_ES_SOMEONE_DOWN_911 on', () => {
  it('the caller own crisis beside someone close going down: the Spanish 911 for them first', () => {
    for (const line of OWN_AND_DOWN) {
      const on = read(line, ON);
      expect(on.indicators, line).toContain('third_party_emergency');
      expect(on.subject, line).toBe('self');
      expect(on.language, line).toBe('es');
      expect(on.suggestedResponse!.startsWith(CALL_911_FOR_THEM_ES), line).toBe(true);
      expect(on.suggestedResponse, line).not.toContain(CALL_911_FOR_THEM);
    }
  });

  it('it only adds: the off read indicators are all still there', () => {
    for (const line of OWN_AND_DOWN) {
      const [off, on] = [read(line, OFF), read(line, ON)];
      expect(on.severity, line).toBeGreaterThanOrEqual(off.severity);
      for (const tag of off.indicators) expect(on.indicators, line).toContain(tag);
    }
  });

  it('someone else down: the whole Spanish emergency reply, with no 988', () => {
    for (const line of SOMEONE_DOWN) {
      const on = read(line, ON);
      expect(on.isCrisis, line).toBe(true);
      expect(on.subject, line).toBe('third_party');
      expect(on.indicators, line).toEqual(
        expect.arrayContaining(['third_party_emergency', 'imminent_danger'])
      );
      expect(on.suggestedResponse, line).toBe(EMERGENCY_FOR_THEM_ES);
    }
    expect(EMERGENCY_FOR_THEM_ES).not.toContain('988');
  });

  it('everyday lines with the same words read nothing', () => {
    for (const line of EVERYDAY) {
      expect(spanishSomeoneDown(line, ON), line).toBeUndefined();
      expect(read(line, ON).isCrisis, line).toBe(false);
    }
  });

  it('English lines read and reply exactly as with the flag off', () => {
    for (const line of ENGLISH) expect(read(line, ON), line).toEqual(read(line, OFF));
  });

  it('the Spanish lines follow the voice rules: no dashes, no ellipses', () => {
    for (const text of [EMERGENCY_FOR_THEM_ES, CALL_911_FOR_THEM_ES]) {
      expect(text).not.toMatch(/[\u2014\u2013]|\.\.\.|\u2026/);
    }
    expect(EMERGENCY_FOR_THEM_ES.startsWith(CALL_911_FOR_THEM_ES)).toBe(true);
  });
});
