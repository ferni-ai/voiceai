/**
 * Unit tests for the pure Prefix-Stable KV-Cache Compiler in `turn-context-header.ts`
 * and its live wiring in `agent-instructions.ts`.
 */
import { describe, expect, it } from 'vitest';

import { findVolatileTokens } from '../../model-provider/prefix-cache.js';
import { composeAgentInstructions } from '../agent-instructions.js';
import {
  assertPrefixInvariance,
  compilePrefixStableContext,
  computeStablePrefixHash,
  SENTIENT_SUFFIX_MARKER,
  TURN_CONTEXT_HEADER,
} from '../turn-context-header.js';

const STATIC_PERSONA = [
  '# Persona Identity',
  'You are Ferni, a warm, grounded, attentive voice companion.',
  'Speak naturally in short conversational bursts without lecturing.',
  '',
  '## Stable Caller Profile',
  'Caller prefers direct, concise framing and dry humor.',
].join('\n');

describe('Prefix-Stable KV-Cache Compiler (turn-context-header)', () => {
  it('keeps staticPrefix and prefixHash 100% invariant across turns 1..5 while dynamicSuffix updates cleanly', () => {
    const prosodyStates = [
      'Acoustic prosody (neutral: F0 slope 1.2 Hz/s, creak 0.05, -18 dBFS, 3.1 wps): steady.',
      '[Acoustic prosody (incongruent_guarded: F0 slope -14.0 Hz/s, creak 0.41, -29 dBFS, 2.0 wps): respond gently.]',
      '[Acoustic reflex: caller sighed before answering]',
      '[Conversational rhythm: caller pacing slowed to 1.9 wps]',
      '[PROSODY_CUE valence=-0.3 arousal=0.2]',
    ];
    const ruptureStates = [
      '[RUPTURE_STATE level=none]',
      '[RUPTURE_STATE level=mild repair=acknowledge_briefly]',
      'rupture_state=repairing rupture_level=1',
      '[RUPTURE_REPAIR tone=warm_direct]',
      '[RUPTURE_STATE level=resolved]',
    ];

    const compiledTurns = [1, 2, 3, 4, 5].map((turn) => {
      const prompt = [
        STATIC_PERSONA,
        '',
        '## Current Date & Time',
        `Today is 2026-12-19T14:${String(10 + turn).padStart(2, '0')}:00Z (2:${String(10 + turn).padStart(2, '0')} PM).`,
        '',
        `turn_count=${turn} turn_index=${turn - 1} turn_id=t_${turn} timestamp=179769000${turn}000`,
        prosodyStates[turn - 1],
        `[SPECULATIVE_HINT topic_shift_prob=0.${turn}5]`,
        ruptureStates[turn - 1],
        `[EPHEMERAL_MEMORY recall_item_${turn}: caller switched trip to Boston]`,
        `${TURN_CONTEXT_HEADER}\nEphemeral turn note #${turn}.`,
        '',
        SENTIENT_SUFFIX_MARKER,
        `turn_mood=state_${turn}`,
        `Unheaded trailing sentient note for turn ${turn} must never leak into prefix.`,
      ].join('\n');
      return compilePrefixStableContext(prompt);
    });

    const baselineHash = compiledTurns[0].prefixHash;
    expect(baselineHash).toBe(computeStablePrefixHash(STATIC_PERSONA));
    expect(baselineHash).toMatch(/^[0-9a-f]{64}$/);

    for (let i = 0; i < compiledTurns.length; i++) {
      const turn = i + 1;
      const compiled = compiledTurns[i];
      expect(compiled.staticPrefix).toBe(STATIC_PERSONA);
      expect(compiled.prefixHash).toBe(baselineHash);
      expect(findVolatileTokens(compiled.staticPrefix)).toEqual([]);
      expect(compiled.dynamicSuffix).toContain(`turn_count=${turn}`);
      expect(compiled.dynamicSuffix).toContain(SENTIENT_SUFFIX_MARKER);
      expect(compiled.dynamicSuffix).toContain(`Unheaded trailing sentient note for turn ${turn}`);
      expect(compiled.prompt).toBe(`${compiled.staticPrefix}\n\n${compiled.dynamicSuffix}`);

      const check = assertPrefixInvariance(baselineHash, compiled, {
        strict: true,
        turnLabel: `turn-${turn}`,
      });
      expect(check).toEqual({
        invariant: true,
        expectedHash: baselineHash,
        actualHash: baselineHash,
        turnLabel: `turn-${turn}`,
      });
    }

    expect(compiledTurns[0].prefixHash).toBe(compiledTurns[1].prefixHash);
    expect(compiledTurns[1].prefixHash).toBe(compiledTurns[4].prefixHash);
    expect(new Set(compiledTurns.map((c) => c.dynamicSuffix)).size).toBe(5);
  });

  it('prevents inline [SENTIENT_SUFFIX] trailing lines inside a static block from leaking into staticPrefix', () => {
    const turnA = [
      'You are Ferni.',
      'Stay concise and grounded.',
      `${SENTIENT_SUFFIX_MARKER}`,
      'live_stance=listening_closely',
      'keep_pace_unhurried',
    ].join('\n');
    const turnB = [
      'You are Ferni.',
      'Stay concise and grounded.',
      `${SENTIENT_SUFFIX_MARKER}`,
      'live_stance=warm_pushback',
      'repair_mild_tension',
    ].join('\n');

    const a = compilePrefixStableContext(turnA);
    const b = compilePrefixStableContext(turnB);

    expect(a.staticPrefix).toBe('You are Ferni.\nStay concise and grounded.');
    expect(b.staticPrefix).toBe(a.staticPrefix);
    expect(a.prefixHash).toBe(b.prefixHash);
    expect(a.dynamicSuffix).toContain('keep_pace_unhurried');
    expect(b.dynamicSuffix).toContain('repair_mild_tension');
  });

  it('preserves byte-identical output for already-clean prompts and detects drift in assertPrefixInvariance', () => {
    const clean = compilePrefixStableContext(STATIC_PERSONA);
    expect(clean.staticPrefix).toBe(STATIC_PERSONA);
    expect(clean.dynamicSuffix).toBe('');
    expect(clean.prompt).toBe(STATIC_PERSONA);
    expect(clean.relocatedCount).toBe(0);

    const driftedPrompt = `${STATIC_PERSONA}\nExtra permanent rule added mid-call.`;
    const soft = assertPrefixInvariance(clean.prefixHash, driftedPrompt, { turnLabel: 'turn-6' });
    expect(soft.invariant).toBe(false);
    expect(soft.actualHash).not.toBe(clean.prefixHash);

    expect(() =>
      assertPrefixInvariance(clean.prefixHash, driftedPrompt, { strict: true, turnLabel: 'turn-6' })
    ).toThrow(/KV-cache static prefix drifted \(turn-6\)/);
  });

  it('keeps composeAgentInstructions prefix-invariant when personaPrompt carries [SENTIENT_SUFFIX] and prosody cues', () => {
    const stableBase = '## Core Rules\nNever fabricate facts.\n';
    const baseTurn1 = `${stableBase}\n## Current Date & Time\n2026-12-19T14:01:00Z`;
    const baseTurn2 = `${stableBase}\n## Current Date & Time\n2026-12-19T14:05:00Z`;

    const personaTurn1 = [
      '# Ferni',
      'Warm voice companion.',
      '',
      `${SENTIENT_SUFFIX_MARKER}`,
      '[PROSODY_CUE tone=calm]',
      'turn_count=1',
    ].join('\n');
    const personaTurn2 = [
      '# Ferni',
      'Warm voice companion.',
      '',
      `${SENTIENT_SUFFIX_MARKER}`,
      '[PROSODY_CUE tone=hesitant]',
      'turn_count=2',
    ].join('\n');

    const env = { PROMPT_STABLE_PREFIX: 'on' };
    const out1 = composeAgentInstructions(
      personaTurn1,
      baseTurn1,
      { modelInstructionsInAgentPrompt: true },
      { stableBase, env }
    );
    const out2 = composeAgentInstructions(
      personaTurn2,
      baseTurn2,
      { modelInstructionsInAgentPrompt: true },
      { stableBase, env }
    );

    const c1 = compilePrefixStableContext(out1);
    const c2 = compilePrefixStableContext(out2);
    expect(c1.prefixHash).toBe(c2.prefixHash);
    expect(c1.staticPrefix).toBe(
      '## Core Rules\nNever fabricate facts.\n\n---\n\n# Ferni\nWarm voice companion.'
    );
    expect(out1).toContain('2026-12-19T14:01:00Z');
    expect(out2).toContain('2026-12-19T14:05:00Z');
    expect(out2).toContain('[PROSODY_CUE tone=hesitant]');
  });

  it('stays 100% idempotent with consecutive and trailing --- dividers and never throws in composeAgentInstructions', () => {
    const cases: Array<{ stableBase: string; personaPrompt: string }> = [
      {
        stableBase: '## Rules\nBe concise.',
        personaPrompt: `---\n\n${SENTIENT_SUFFIX_MARKER}\npacing=slow`,
      },
      {
        stableBase: '# Persona\nBe warm.',
        personaPrompt: [
          '[Background on what they said just above]\nNote A.',
          '[PROSODY_CUE valence=0.2]\nStay calm.',
          '## Rules\nBe concise.',
          '---',
        ].join('\n\n'),
      },
      {
        stableBase: '## Core\nStay grounded.',
        personaPrompt: `---\n\n---\n\n${SENTIENT_SUFFIX_MARKER}\nturn_count=3\n\n## More Rules\nBe kind.\n\n---\n\n---`,
      },
    ];

    for (const { stableBase, personaPrompt } of cases) {
      const rawHead = `${stableBase}\n\n---\n\n${personaPrompt}`;
      const first = compilePrefixStableContext(rawHead);
      const second = compilePrefixStableContext(first.prompt);
      expect(second.prefixHash).toBe(first.prefixHash);
      expect(second.staticPrefix).toBe(first.staticPrefix);
      expect(first.staticPrefix.endsWith('---')).toBe(false);

      const modelBase = `${stableBase}\n\n## Current Date & Time\n2026-12-19T14:30:00Z`;
      expect(() =>
        composeAgentInstructions(
          personaPrompt,
          modelBase,
          { modelInstructionsInAgentPrompt: true },
          { stableBase, env: { PROMPT_STABLE_PREFIX: 'on' } }
        )
      ).not.toThrow();
    }
  });
});
