import type { llm } from '@livekit/agents';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ContextInjection } from '../../../../types/context-injection-types.js';
import type { TurnProcessorResult } from '../../types.js';
import { compileContextInjections } from '../context-compiler.js';
import { injectTurnContext } from '../inject-context.js';

function makeInjection(category: string, priority: number, content: string): ContextInjection {
  return {
    category,
    priority,
    content,
  } as ContextInjection;
}

function makeTurnResult(injections: ContextInjection[]): TurnProcessorResult {
  return {
    context: { injections },
  } as unknown as TurnProcessorResult;
}

describe('compileContextInjections', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('packs higher-priority non-safety injections under budget and attributes pruned categories', () => {
    const injections = [
      makeInjection('ambient_hint', 20, 'A'.repeat(120)),
      makeInjection('coach_goal', 90, 'B'.repeat(100)),
      makeInjection('memory_fact', 70, 'C'.repeat(80)),
      makeInjection('low_noise', 10, 'D'.repeat(90)),
    ];
    const compiled = compileContextInjections(injections, { maxChars: 200 });
    expect(compiled.kept.map((i) => i.category)).toEqual(['coach_goal', 'memory_fact']);
    expect(compiled.stats.keptCategories).toEqual(['coach_goal', 'memory_fact']);
    expect(compiled.stats.prunedCategories).toEqual(['ambient_hint', 'low_noise']);
    expect(compiled.stats.keptChars).toBeLessThanOrEqual(200);
    expect(compiled.stats.savedChars).toBe(210);
  });

  it('deduplicates identical normalized non-safety content keeping higher priority', () => {
    const injections = [
      makeInjection('low_dup', 30, 'Caller has an interview   tomorrow.'),
      makeInjection('high_dup', 85, 'Caller has an interview tomorrow.'),
      makeInjection('unique_note', 50, 'Prefers concise summaries.'),
    ];
    const compiled = compileContextInjections(injections, { maxChars: 500 });
    expect(compiled.kept.map((i) => i.category)).toEqual(['high_dup', 'unique_note']);
    expect(compiled.stats.dedupedCount).toBe(1);
    expect(compiled.stats.prunedCount).toBe(0);
  });

  it('never drops, trims, or reorders crisis or safety injections even under a tiny budget', () => {
    const crisisText = 'CRITICAL SAFETY GUIDANCE: provide 988 Lifeline immediately.';
    const safetyText = 'Secondary safety protocol: stay calm and grounded.';
    const injections = [
      makeInjection('crisis_response', 100, crisisText),
      makeInjection('safety', 95, safetyText),
      makeInjection('non_safety_large', 80, 'X'.repeat(400)),
    ];
    const compiled = compileContextInjections(injections, { maxChars: 20 });
    expect(compiled.safety.map((i) => i.content)).toEqual([crisisText, safetyText]);
    expect(compiled.kept).toEqual([]);
    expect(compiled.stats.safetyCount).toBe(2);
    expect(compiled.stats.prunedCategories).toEqual(['non_safety_large']);
  });

  it('preserves exact legacy behavior in injectTurnContext when CONTEXT_COMPILER_BUDGET is off', () => {
    vi.stubEnv('CONTEXT_COMPILER_BUDGET', 'off');
    const added: Array<{ role: string; content: string; extra?: Record<string, unknown> }> = [];
    const turnCtx = {
      addMessage: (msg: { role: string; content: string; extra?: Record<string, unknown> }) => {
        added.push(msg);
      },
    } as unknown as llm.ChatContext;

    const injections = [
      makeInjection('note_a', 10, 'A'.repeat(1500)),
      makeInjection('note_b', 90, 'B'.repeat(1500)),
    ];
    injectTurnContext(turnCtx, makeTurnResult(injections));
    expect(added).toHaveLength(1);
    expect(added[0]?.content).toBe(`${'A'.repeat(1500)}\n\n${'B'.repeat(1500)}`);
  });

  it('applies priority budget and preserves safety note first when CONTEXT_COMPILER_BUDGET is on', () => {
    vi.stubEnv('CONTEXT_COMPILER_BUDGET', 'on');
    const added: Array<{ role: string; content: string; extra?: Record<string, unknown> }> = [];
    const turnCtx = {
      addMessage: (msg: { role: string; content: string; extra?: Record<string, unknown> }) => {
        added.push(msg);
      },
    } as unknown as llm.ChatContext;

    const injections = [
      makeInjection('low_bulk', 10, 'L'.repeat(1800)),
      makeInjection('crisis_response', 100, '988 guidance must never be cut'),
      makeInjection('high_focus', 95, 'H'.repeat(1500)),
    ];
    injectTurnContext(turnCtx, makeTurnResult(injections), { sessionId: 's1', turnNumber: 2 });
    expect(added).toHaveLength(2);
    expect(added[0]?.content).toBe('988 guidance must never be cut');
    expect(added[1]?.content).toBe('H'.repeat(1500));
  });
});
