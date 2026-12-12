import { beforeEach, describe, expect, it, vi } from 'vitest';

const logRecords = vi.hoisted(
  () => [] as Array<{ module: string; level: string; args: unknown[] }>
);

vi.mock('../../utils/safe-logger.js', () => ({
  createLogger: (bindings: string | { module?: string }) => {
    const mod = typeof bindings === 'string' ? bindings : (bindings?.module ?? 'unknown');
    const push =
      (level: string) =>
      (...args: unknown[]) => {
        logRecords.push({ module: mod, level, args });
      };
    return {
      debug: push('debug'),
      info: push('info'),
      warn: push('warn'),
      error: push('error'),
    };
  },
}));

import { classifyTurnSinglePass } from '../index.js';

describe('SinglePassTurnClassifier (Turn N, <150ms, zero PII)', () => {
  beforeEach(() => {
    logRecords.length = 0;
  });

  it('produces current-turn N intelligence immediately with zero N+1 lag', async () => {
    const turn1 = await classifyTurnSinglePass({
      turnNumber: 1,
      turnText: 'Can you check my calendar and email from Mia before my 3pm meeting today?',
    });
    expect(turn1.turnNumber).toBe(1);
    expect(turn1.intent).toBe('lookup');
    expect(turn1.urgency).toBe('high');
    expect(turn1.knowledgeBoundary).toBe('read_only_lookup');
    expect(turn1.requiresReadOnlyLookup).toBe(true);
    expect(turn1.lookupHints).toEqual(expect.arrayContaining(['calendar', 'email']));
    expect(turn1.specialistHints).toContain('alex');
    expect(turn1.latencyMs).toBeLessThan(150);

    const turn2 = await classifyTurnSinglePass({
      turnNumber: 2,
      turnText: 'I am torn and worried about whether I should accept the salary offer or stay.',
    });
    expect(turn2.turnNumber).toBe(2);
    expect(turn2.intent).toBe('decision');
    expect(turn2.knowledgeBoundary).toBe('deep_deliberation');
    expect(turn2.emotion.primary).toBe('anxious');
    expect(turn2.specialistHints).toContain('peter');

    const turn3 = await classifyTurnSinglePass({ turnNumber: 3, turnText: 'Sounds good, thanks!' });
    expect(turn3.turnNumber).toBe(3);
    expect(turn3.intent).toBe('ack');
    expect(turn3.urgency).toBe('low');
    expect(turn3.knowledgeBoundary).toBe('direct_reflex');
    expect(turn3.requiresReadOnlyLookup).toBe(false);
  });

  it('keeps p95 latency strictly under 150ms across diverse turns', async () => {
    const prompts = [
      'What is on my calendar tomorrow morning?',
      'Check my budget and spending for this month.',
      'I am feeling overwhelmed with sleep habits and work deadlines.',
      'Help me plan a birthday dinner for Mia next week.',
      'Yeah okay got it.',
      'Remember when we talked about Biscuit and my morning walk?',
      'Gotta go, talk soon!',
      'What is the weather forecast right now?',
    ];
    const latencies: number[] = [];
    for (let i = 0; i < 40; i++) {
      const res = await classifyTurnSinglePass({
        turnNumber: i + 1,
        turnText: prompts[i % prompts.length],
      });
      latencies.push(res.latencyMs);
    }
    const sorted = [...latencies].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    expect(p95).toBeLessThan(150);
  });

  it('uses single-pass LLM output when valid and falls back within <150ms on timeout', async () => {
    const valid = await classifyTurnSinglePass(
      { turnNumber: 4, turnText: 'Check my inbox right now please.' },
      {
        budgetMs: 80,
        llm: async () =>
          JSON.stringify({
            intent: 'lookup',
            urgency: 'immediate',
            knowledgeBoundary: 'read_only_lookup',
            requiresReadOnlyLookup: true,
            lookupHints: ['email'],
            specialistHints: ['alex'],
            emotion: { primary: 'stressed', valence: -1, arousal: 'high' },
            confidence: 0.93,
          }),
      }
    );
    expect(valid.source).toBe('single_pass_llm');
    expect(valid.urgency).toBe('immediate');
    expect(valid.confidence).toBe(0.93);

    const started = performance.now();
    const timedOut = await classifyTurnSinglePass(
      { turnNumber: 5, turnText: 'Check my calendar for tomorrow.' },
      {
        budgetMs: 25,
        llm: (_prompt, signal) =>
          new Promise((resolve) => {
            const t = setTimeout(() => resolve('{"intent":"ack"}'), 500);
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              resolve('');
            });
          }),
      }
    );
    expect(performance.now() - started).toBeLessThan(150);
    expect(timedOut.source).toBe('deterministic');
    expect(timedOut.requiresReadOnlyLookup).toBe(true);
  });

  it('logs metadata with >= 1 hit and leaks zero PII tokens', async () => {
    await classifyTurnSinglePass({
      turnNumber: 6,
      turnText:
        'Hi, Sam Rivera here, check email from sam.rivera@example.com or phone 555-0142 about Mia.',
    });
    const hits = logRecords.filter((r) => r.module === 'SinglePassClassifier');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(hits);
    expect(serialized).not.toContain('Sam Rivera');
    expect(serialized).not.toContain('sam.rivera@example.com');
    expect(serialized).not.toContain('555-0142');
    expect(serialized).not.toContain('Mia');
  });
});
