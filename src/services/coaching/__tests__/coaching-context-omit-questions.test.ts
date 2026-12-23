/**
 * omitQuestionPrompts leaves the Socratic block and the goal check-in lines out
 * of the coaching context, and nothing else. The reflect-first path
 * (COACH_REFLECT_FIRST) asks for it; the default output is unchanged.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../goal-tracking.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../goal-tracking.js')>();
  return {
    ...actual,
    getGoalToCheckIn: vi.fn(() => ({
      goal: {},
      checkIn: { question: 'How is the running going?', context: { daysSinceUpdate: 9 } },
    })),
  };
});

const { getCoachingContextForLLM } = await import('../index.js');
const { buildSocraticContext } = await import('../socratic-engine.js');

const MESSAGE = 'I keep putting off my run';
const SOCRATIC_LINES = new Set(buildSocraticContext(MESSAGE).split('\n'));

describe('getCoachingContextForLLM omitQuestionPrompts', () => {
  it('default output keeps the Socratic block and the goal check-in', () => {
    const out = getCoachingContextForLLM('uid-a', { userMessage: MESSAGE }) ?? '';
    expect(out).toMatch(/QUESTIONING, not advising/);
    expect(out).toContain('Consider asking: "How is the running going?"');
  });

  it('omitQuestionPrompts drops both and nothing else', () => {
    const base = getCoachingContextForLLM('uid-a', { userMessage: MESSAGE }) ?? '';
    const out =
      getCoachingContextForLLM('uid-a', { userMessage: MESSAGE, omitQuestionPrompts: true }) ?? '';
    expect(out).not.toMatch(/QUESTIONING, not advising/);
    expect(out).not.toContain('Consider asking');
    expect(out).not.toContain('GOAL CHECK-IN OPPORTUNITY');
    const outLines = out.split('\n');
    const dropped = base.split('\n').filter((l) => !outLines.includes(l) && l.trim() !== '');
    expect(dropped.length).toBeGreaterThan(0);
    expect(
      dropped.every(
        (l) =>
          /QUESTIONING|Socratic|GOAL CHECK-IN|Consider asking|days since last update/i.test(l) ||
          SOCRATIC_LINES.has(l)
      )
    ).toBe(true);
    expect(outLines.filter(Boolean).every((l) => base.includes(l))).toBe(true);
  });
});
