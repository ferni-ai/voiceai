import { afterEach, describe, expect, it, vi } from 'vitest';
import { llm } from '@livekit/agents';
import { PersonaVoiceAgent } from '../ferni-agent.js';
import { withPrescriberRule } from '../prescriber-rule.js';
import { createLightweightVoiceAgentRef } from '../../voice-agent-entry/voice-agent-ref.js';
import type { PersonaConfig } from '../../../personas/types.js';

const ON = { MEDS_STAY_WITH_PRESCRIBER: 'on' };
const OFF = { MEDS_STAY_WITH_PRESCRIBER: 'off' };
const PROMPT = 'You are Ferni, a warm life coach.';
/** The rule itself: what the flag adds after an empty prompt and its separator. */
const PRESCRIBER_RULE = withPrescriberRule('', ON).slice(2);
const persona = (id: string, systemPrompt: string): PersonaConfig =>
  ({ id, name: id, systemPrompt }) as unknown as PersonaConfig;
/** setPersona as the handoff calls it, (id, instructions), and as a cameo does, (persona). */
const refOn = (slot: { _instructions?: string }) => {
  const ref = createLightweightVoiceAgentRef(slot, persona('ferni', PROMPT));
  return ref.setPersona.bind(ref) as (who: string | PersonaConfig, instructions?: string) => void;
};
const agentWith = (prompt: string): PersonaVoiceAgent =>
  new PersonaVoiceAgent(prompt, {
    tools: new llm.ToolContext([]) as unknown as llm.ToolContext,
    skipGreeting: true,
  });

afterEach(() => vi.unstubAllEnvs());

describe('MEDS_STAY_WITH_PRESCRIBER', () => {
  it('flag off: instructions are exactly what they were, at the start and after a handoff', () => {
    vi.stubEnv('MEDS_STAY_WITH_PRESCRIBER', 'off');
    expect(withPrescriberRule(PROMPT, OFF)).toBe(PROMPT);
    expect(agentWith(PROMPT).instructions).toBe(PROMPT);
    const slot: { _instructions?: string } = {};
    const setPersona = refOn(slot);
    setPersona('peter', 'You are Peter.');
    expect(slot._instructions).toBe('You are Peter.');
  });

  it("flag on: a new agent's instructions end with the rule", () => {
    vi.stubEnv('MEDS_STAY_WITH_PRESCRIBER', 'on');
    expect(agentWith(PROMPT).instructions).toBe(`${PROMPT}\n\n${PRESCRIBER_RULE}`);
  });

  it('flag on: a handoff or cameo that swaps the instructions keeps the rule, once', () => {
    vi.stubEnv('MEDS_STAY_WITH_PRESCRIBER', 'on');
    const slot: { _instructions?: string } = {};
    const setPersona = refOn(slot);
    setPersona('peter', 'You are Peter.'); // a handoff (coordinator-adapter)
    expect(slot._instructions).toBe(`You are Peter.\n\n${PRESCRIBER_RULE}`);
    setPersona(persona('maya', 'You are Maya.')); // a cameo (cameo-handler)
    expect(slot._instructions).toBe(`You are Maya.\n\n${PRESCRIBER_RULE}`);
    setPersona('peter', `You are Peter.\n\n${PRESCRIBER_RULE}`); // already has it
    expect(slot._instructions?.split(PRESCRIBER_RULE)).toHaveLength(2);
    expect(withPrescriberRule(withPrescriberRule(PROMPT, ON), ON)).toBe(
      withPrescriberRule(PROMPT, ON)
    );
  });

  it('the rule puts an emergency first, then rules out stopping or hiding without the prescriber', () => {
    const lines = PRESCRIBER_RULE.toLowerCase().split('\n');
    expect(lines[1]).toContain('first, an emergency comes before everything else');
    expect(lines[1]).toContain('poison control');
    expect(lines[1]).toContain('never tell them to keep taking it');
    expect(lines[1]).toContain('whether they stopped the medicine or are still taking it');
    const rule = lines.join('\n');
    for (const needed of [
      'never encourage, agree to or praise stopping',
      'compromise',
      'never help keep a medicine change from their doctor',
      'side effects, cost',
      'doctor or pharmacist',
    ]) {
      expect(rule).toContain(needed);
    }
  });

  it('the rule follows the voice text rules: no em dashes or ellipses', () => {
    expect(PRESCRIBER_RULE).not.toMatch(/[—–]|\.\.\.|…/);
  });
});
