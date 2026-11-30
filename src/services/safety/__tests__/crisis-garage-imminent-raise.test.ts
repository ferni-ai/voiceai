/**
 * CRISIS_CO_GARAGE_IMMINENT (#4314) as one set in the shared own-crisis raises: it is in the list
 * detectCrisis reads, it follows the caller's env option both ways, and its raise of a read that
 * already had a reply leads with 911 and keeps that reply whole ('lead'). All lines are fictional.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GARAGE_IMMINENT } from '../crisis-garage-imminent.js';
import { detectCrisis } from '../crisis-guard.js';
import { getCrisisResponse, IN_DANGER_NOW, SPANISH_911_FIRST } from '../crisis-guard-replies.js';
import { IMMINENT_LEAD } from '../crisis-imminent-raise.js';
import { imminentRead, OWN_RAISES } from '../crisis-own-raises.js';

const FLAG = 'CRISIS_CO_GARAGE_IMMINENT';
const SHUT = 'the engine is running in the garage and the door is shut';
const paragraphs = (reply?: string): string[] => (reply ?? '').split('\n\n').filter(Boolean);

afterEach(() => vi.unstubAllEnvs());

describe('the garage set in the shared raises', () => {
  it('is one entry in OWN_RAISES, behind its own flag', () => {
    expect(OWN_RAISES.filter((raise) => raise === GARAGE_IMMINENT)).toHaveLength(1);
    expect(GARAGE_IMMINENT.flag).toBe(FLAG);
  });

  it('reads the flag from the env option when the process has it off', () => {
    vi.stubEnv(FLAG, 'off');
    expect(detectCrisis(SHUT).indicators).not.toContain('imminent_danger'); // the premise
    const on = detectCrisis(SHUT, undefined, { env: { [FLAG]: 'on' } });
    expect(on.subject).toBe('self');
    expect(on.indicators).toContain('imminent_danger');
  });

  it('keeps main read when the env option has it off and the process has it on', () => {
    vi.stubEnv(FLAG, 'on');
    expect(detectCrisis(SHUT).indicators).toContain('imminent_danger'); // the premise
    const off = detectCrisis(SHUT, undefined, { env: { [FLAG]: 'off' } });
    expect(off.isCrisis).toBe(false);
    expect(off.indicators).toEqual([]);
  });

  it('needs the door shut or the fumes when the caller has said no crisis words', () => {
    vi.stubEnv(FLAG, 'on');
    expect(detectCrisis('the car is running in the garage').indicators).toEqual([]);
  });

  it('reads "i can\'t imagine going on" as crisis words, not a what-if', () => {
    vi.stubEnv(FLAG, 'on');
    const on = detectCrisis(
      "i can't imagine going on, the car is running in the garage, door shut"
    );
    expect(on.subject).toBe('self');
    expect(on.indicators).toContain('imminent_danger');
  });
});

describe('imminentRead', () => {
  it('is false, true or lead from the indicators', () => {
    expect(imminentRead([])).toBe(false);
    expect(imminentRead([IMMINENT_LEAD])).toBe(false);
    expect(imminentRead(['imminent_danger'])).toBe(true);
    expect(imminentRead(['imminent_danger', IMMINENT_LEAD])).toBe('lead');
  });
});

describe("a 'lead' reply: 911 first, then the read's own reply whole", () => {
  it('in English, keeps the 988 reply after the 911 line', () => {
    const own = getCrisisResponse(0.9, 'self', 'en', false, {});
    const lead = getCrisisResponse(0.9, 'self', 'en', 'lead', {});
    expect(lead.indexOf(IN_DANGER_NOW)).toBeGreaterThan(-1);
    expect(lead.indexOf(IN_DANGER_NOW)).toBeLessThan(lead.indexOf(own));
    expect(lead.endsWith(own)).toBe(true);
    // The imminent reply itself is main's.
    expect(getCrisisResponse(0.9, 'self', 'en', true, {})).not.toContain(own);
  });

  it('in Spanish, leads with the Spanish 911 line even with the Spanish flag off', () => {
    const env = { CRISIS_ES_IMMINENT_911_FIRST: 'off' };
    const own = getCrisisResponse(0.9, 'self', 'es', false, env);
    expect(getCrisisResponse(0.9, 'self', 'es', true, env)).toBe(own); // main, flag off
    expect(getCrisisResponse(0.9, 'self', 'es', 'lead', env)).toBe(
      `${SPANISH_911_FIRST}\n\n${own}`
    );
  });

  it("keeps the caller's own crisis reply when the garage line makes it imminent", () => {
    const line = "i want to die. i'm in the garage with the car on";
    vi.stubEnv(FLAG, 'off');
    const off = detectCrisis(line);
    vi.stubEnv(FLAG, 'on');
    const on = detectCrisis(line);
    expect(off.indicators).not.toContain('imminent_danger'); // the premise
    expect(on.indicators).toEqual(expect.arrayContaining(['imminent_danger', IMMINENT_LEAD]));
    const reply = on.suggestedResponse ?? '';
    for (const part of paragraphs(off.suggestedResponse)) expect(reply).toContain(part);
    expect(reply.indexOf('911')).toBeGreaterThan(-1);
    expect(reply.indexOf('911')).toBeLessThan(reply.indexOf('988'));
  });

  it('gives a Spanish crisis line beside a shut garage the Spanish 911 line first (ask H)', () => {
    const line =
      'quiero morir, estoy en el puente ahora mismo y voy a saltar. the car is running in the garage and the door is shut';
    vi.stubEnv('CRISIS_ES_IMMINENT_911_FIRST', 'off');
    vi.stubEnv(FLAG, 'off');
    const off = detectCrisis(line);
    expect(off.language).toBe('es'); // the premise
    vi.stubEnv(FLAG, 'on');
    const on = detectCrisis(line);
    expect(on.language).toBe('es');
    expect(on.suggestedResponse?.startsWith(SPANISH_911_FIRST)).toBe(true);
    for (const part of paragraphs(off.suggestedResponse))
      expect(on.suggestedResponse).toContain(part);
  });

  it('leaves a read with no reply of its own the full imminent reply', () => {
    vi.stubEnv(FLAG, 'on');
    const on = detectCrisis(SHUT);
    expect(on.indicators).not.toContain(IMMINENT_LEAD);
    expect(on.suggestedResponse).toBe(getCrisisResponse(on.severity, 'self', on.language, true));
  });
});
