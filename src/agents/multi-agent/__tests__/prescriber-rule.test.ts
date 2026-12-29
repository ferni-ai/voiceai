import { describe, expect, it } from 'vitest';
import { composeAgentInstructions } from '../agent-instructions.js';
import { PRESCRIBER_RULE, prescriberRule } from '../prescriber-rule.js';

const ON = { MEDS_STAY_WITH_PRESCRIBER: 'on' };
const OFF = { MEDS_STAY_WITH_PRESCRIBER: 'off' };
const PERSONA = 'You are Ferni, a warm life coach.';
const BASE = 'Shared base rules.\nToday is a fictional day.';
const IN_PROMPT = { modelInstructionsInAgentPrompt: true };
const NOT_IN_PROMPT = { modelInstructionsInAgentPrompt: false };

describe('MEDS_STAY_WITH_PRESCRIBER', () => {
  it('flag off: the instructions are exactly what they were, on every path', () => {
    expect(composeAgentInstructions(PERSONA, BASE, IN_PROMPT, { env: OFF })).toBe(
      `${BASE}\n\n---\n\n${PERSONA}`
    );
    expect(composeAgentInstructions(PERSONA, BASE, NOT_IN_PROMPT, { env: OFF })).toBe(PERSONA);
    expect(composeAgentInstructions(PERSONA, '', IN_PROMPT, { env: {} })).toBe(PERSONA);
  });

  it('flag on: every path ends with the rule, and the text before it is unchanged', () => {
    const cases: Array<
      [string, Parameters<typeof composeAgentInstructions>[2], Record<string, string>]
    > = [
      [BASE, IN_PROMPT, {}],
      [BASE, NOT_IN_PROMPT, {}],
      ['', IN_PROMPT, {}],
      [BASE, IN_PROMPT, { PROMPT_STABLE_PREFIX: 'on' }],
    ];
    for (const [base, modules, extra] of cases) {
      const off = composeAgentInstructions(PERSONA, base, modules, {
        env: { ...OFF, ...extra },
        stableBase: 'Shared base rules.',
      });
      const on = composeAgentInstructions(PERSONA, base, modules, {
        env: { ...ON, ...extra },
        stableBase: 'Shared base rules.',
      });
      expect(on).toBe(`${off}\n\n${PRESCRIBER_RULE}`);
    }
  });

  it('the rule rules out stopping or hiding without the prescriber, after hearing the reason', () => {
    const rule = PRESCRIBER_RULE.toLowerCase();
    for (const needed of [
      'never encourage, agree to or praise stopping',
      'compromise',
      'never help keep a medicine change from their doctor',
      'side effects, cost',
      'doctor or pharmacist',
      'urgent medical help',
    ]) {
      expect(rule).toContain(needed);
    }
    expect(prescriberRule(OFF)).toBe('');
  });

  it('the rule follows the voice text rules: no em dashes or ellipses', () => {
    expect(PRESCRIBER_RULE).not.toMatch(/[—–]|\.\.\.|…/);
  });
});
