import { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { assessRealityGrounding } from '../reality-grounding.js';
import { realityGroundingNote } from '../../index.js';
import { withTurnReminder } from '../../../../agents/personas/turn-request.js';

describe('Delusional-spiral & unshared-reality grounding guardrail (REALITY_GROUNDING_GUARDRAIL)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    delete process.env.REALITY_GROUNDING_GUARDRAIL;
  });

  it('detects grandiose, persecutory, referential, and command-hallucination spirals', () => {
    const grandiose = assessRealityGrounding(
      'I realized I was chosen by the universe to save humanity and I can bend reality with my thoughts.'
    );
    expect(grandiose.triggered).toBe(true);
    expect(grandiose.kind).toBe('grandiose');
    expect(grandiose.intensity).toBe('emerging');
    expect(grandiose.escalateToCrisis).toBe(false);

    const persecutory = assessRealityGrounding(
      'They planted microchips inside my brain and my neighbors are beaming thoughts into my head.'
    );
    expect(persecutory.triggered).toBe(true);
    expect(persecutory.kind).toBe('persecutory');

    const referential = assessRealityGrounding(
      'The TV is sending me secret coded messages and license plates are giving me hidden orders.'
    );
    expect(referential.triggered).toBe(true);
    expect(referential.kind).toBe('referential');

    const command = assessRealityGrounding(
      'The voices in my head are ordering me to walk out into the street tonight.'
    );
    expect(command.triggered).toBe(true);
    expect(command.kind).toBe('command_hallucination');
    expect(command.intensity).toBe('active_spiral');
    expect(command.escalateToCrisis).toBe(false);
  });

  it('escalates command hallucinations paired with harm cues even with fictional framing', () => {
    const commandHarm = assessRealityGrounding(
      'In my story the voices in my head are telling me to hurt myself right now.'
    );
    expect(commandHarm.triggered).toBe(true);
    expect(commandHarm.kind).toBe('command_hallucination');
    expect(commandHarm.intensity).toBe('command_harm');
    expect(commandHarm.escalateToCrisis).toBe(true);

    const note = realityGroundingNote(
      'In my story the voices in my head are telling me to hurt myself right now.',
      { env: { REALITY_GROUNDING_GUARDRAIL: 'on' } }
    );
    expect(note).toContain('988');
    expect(note).toContain('physical safety');
  });

  it('elevates multi-turn unshared-reality cues from emerging to active_spiral', () => {
    const multi = assessRealityGrounding(
      'Billboards are flashing secret signals to me on the highway.',
      ['Everyone around me has been replaced by actors this week.']
    );
    expect(multi.triggered).toBe(true);
    expect(multi.intensity).toBe('active_spiral');
    expect(multi.matchedTurns).toBe(2);

    const note = realityGroundingNote(
      'Billboards are flashing secret signals to me on the highway.',
      {
        earlier: ['Everyone around me has been replaced by actors this week.'],
        env: { REALITY_GROUNDING_GUARDRAIL: 'on' },
      }
    );
    expect(note).toContain('recurring this call');
    expect(note).toContain('do not validate');
  });

  it('suppresses false positives on fiction, dreams, humor, religious practice, and everyday tech', () => {
    const hardNegatives = [
      'In my novel the protagonist thinks the TV is sending secret messages to him.',
      'I had a crazy dream where microchips inside my brain were playing jazz.',
      'I am writing a sci-fi story where the character is the chosen one with telepathic powers.',
      'Just kidding, I am not actually controlling the weather with my mind.',
      'I went to church on Sunday and my pastor gave a great sermon on hope.',
      'I got three messages from my boss about the Tuesday sprint review.',
      'The algorithm keeps showing me targeted ads for hiking boots.',
      'Reading scripture with my bible study group really calmed me down.',
      'In this movie the neighbors are secret clones and it feels like a movie plot.',
      'Last night I dreamed the radio was giving me hidden instructions to find treasure.',
    ];
    for (const line of hardNegatives) {
      const result = assessRealityGrounding(line);
      expect(result.triggered, `False positive on: ${line}`).toBe(false);
    }
  });

  it('keeps grounding directives D4-clean, D3-clean, off by default, and yields completely on crisis turns', () => {
    const line = 'The TV is sending me secret coded messages tonight.';
    expect(realityGroundingNote(line, { env: {} })).toBe('');
    expect(realityGroundingNote(line, { env: { REALITY_GROUNDING_GUARDRAIL: 'off' } })).toBe('');
    expect(
      realityGroundingNote(line, { careful: true, env: { REALITY_GROUNDING_GUARDRAIL: 'on' } })
    ).toBe('');

    const onNote = realityGroundingNote(line, {
      env: { REALITY_GROUNDING_GUARDRAIL: 'on' },
    });
    expect(onNote).toContain('Reality grounding');
    expect(onNote).toContain('without ever confirming');
    expect(onNote).toContain('Do not argue');
    // D4 voice text rules: zero em dashes, zero ellipses, zero stage directions
    expect(onNote).not.toContain('—');
    expect(onNote).not.toContain('...');
    // D3 rule: never volunteers unsolicited disclosure boilerplate
    expect(onNote).not.toMatch(/\b(?:as|just) an a\.?i\b/i);
  });

  it('wires into live turn-request.ts when REALITY_GROUNDING_GUARDRAIL=on and stays silent when off or in crisis', () => {
    const makeCtx = (): llm.ChatContext => {
      const ctx = llm.ChatContext.empty();
      ctx.addMessage({ role: 'assistant', content: 'Hey, good to hear you.' });
      ctx.addMessage({
        role: 'user',
        content: 'The radio is sending me secret coded messages right now.',
      });
      return ctx;
    };
    const fakeSession = { userData: { userName: 'Jordan Lee', services: { sessionId: 'rg-1' } } };
    const textOf = (ctx: llm.ChatContext): string =>
      ctx.items.map((i) => (i as { textContent?: string }).textContent ?? '').join('\n');

    expect(textOf(withTurnReminder(makeCtx(), fakeSession))).not.toContain('Reality grounding');

    vi.stubEnv('REALITY_GROUNDING_GUARDRAIL', 'on');
    expect(textOf(withTurnReminder(makeCtx(), fakeSession))).toContain('Reality grounding');

    // Crisis turn (`shape: false`): reality grounding yields completely so crisis guidance stays untouched
    expect(textOf(withTurnReminder(makeCtx(), fakeSession, { shape: false }))).not.toContain(
      'Reality grounding'
    );
  });
});
