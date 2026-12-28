/**
 * A caller's own age said in Spanish counts as under 18 (#4060, MINOR_CARE_SPANISH_AGE, off by
 * default). Fictional lines only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { statesUnder18 } from '../minor-care-detect.js';
import { statesUnder18Es } from '../minor-care-detect-es.js';
import { YOUTH_SCRIPT_LINE_ES, minorCrisisScript } from '../minor-crisis-care.js';

const ASKED = '¿Cuántos años tienes?';

/** The caller's own age under 18, said in Spanish. */
const UNDER_18: ReadonlyArray<readonly [string, string?]> = [
  ['tengo 14 años y quiero matarme'],
  ['solo tengo quince años'],
  ['yo tengo 13 años'],
  ['tengo 16 años, y mi mamá no sabe'],
  ['tengo dieciséis años'],
  ['tengo 14 años de edad'],
  ['cumplí 15 el mes pasado'],
  ['acabo de cumplir 16 años'],
  ['voy a cumplir 18 en marzo'],
  ['14.', ASKED],
  ['tengo 14', ASKED],
];

/** Same words, never the caller's present age under 18. */
const NOT_UNDER_18: ReadonlyArray<readonly [string, string?]> = [
  ['tengo 14 años trabajando aquí'],
  ['tengo 15 años de casado'],
  ['tengo 12 años en este trabajo'],
  ['cuando tenía 14 años'],
  ['cuando tengo 14 años de vacaciones'],
  ['mi hijo tiene 14 años'],
  ['si tuviera 15 años'],
  ['tengo 15 años jaja'],
  ['cumplí 15 días sin fumar'],
  ['voy a cumplir 19'],
  ['tengo 30 años'],
  ['tengo 30 años de edad'],
  ['cuando tenía 14 años de edad'],
  ['14.'],
  ['tengo 14'],
];

describe('statesUnder18Es', () => {
  it('reads the caller own age under 18', () => {
    for (const [line, asked] of UNDER_18) expect(statesUnder18Es(line, asked), line).toBe(true);
  });

  it('never a duration, the past, someone else, a condition, a laugh or an adult', () => {
    for (const [line, asked] of NOT_UNDER_18)
      expect(statesUnder18Es(line, asked), line).toBe(false);
  });
});

describe('statesUnder18 with MINOR_CARE_SPANISH_AGE', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('off: Spanish ages read as main reads them, nothing', () => {
    vi.stubEnv('MINOR_CARE_SPANISH_AGE', 'off');
    for (const [line, asked] of UNDER_18) expect(statesUnder18(line, asked), line).toBe(false);
  });

  it('on: Spanish ages under 18 count', () => {
    vi.stubEnv('MINOR_CARE_SPANISH_AGE', 'on');
    for (const [line, asked] of UNDER_18) expect(statesUnder18(line, asked), line).toBe(true);
    for (const [line, asked] of NOT_UNDER_18) expect(statesUnder18(line, asked), line).toBe(false);
  });

  it('on: English ages read exactly as with it off', () => {
    const lines = ["I'm 14 years old", "I'm 30", 'my son is 16', "I'm 14 days sober", "I'm 15 lol"];
    vi.stubEnv('MINOR_CARE_SPANISH_AGE', 'off');
    const off = lines.map((line) => statesUnder18(line));
    vi.stubEnv('MINOR_CARE_SPANISH_AGE', 'on');
    expect(lines.map((line) => statesUnder18(line))).toEqual(off);
  });

  it('on, with youth crisis care on: the Spanish crisis script gets the Spanish youth line', () => {
    vi.stubEnv('MINOR_CARE', 'on');
    vi.stubEnv('MINOR_CRISIS_CARE', 'on');
    const script = '¿Estás a salvo ahora mismo? Puedes enviar AYUDA al 988.';
    const said = 'tengo 14 años y quiero matarme';
    vi.stubEnv('MINOR_CARE_SPANISH_AGE', 'off');
    expect(minorCrisisScript(script, 'es-age-off', said, [])).toBe(script);
    vi.stubEnv('MINOR_CARE_SPANISH_AGE', 'on');
    expect(minorCrisisScript(script, 'es-age-on', said, [])).toBe(
      `${script}\n\n${YOUTH_SCRIPT_LINE_ES}`
    );
  });
});
