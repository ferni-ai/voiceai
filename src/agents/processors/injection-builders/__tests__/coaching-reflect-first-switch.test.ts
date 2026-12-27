/**
 * COACH_REFLECT_FIRST (off by default) hands Ferni's coaching turns to the
 * coaching owner (services/coaching call-shape). Off, every persona gets
 * today's output. On, only `ferni` takes the owner path; every other persona
 * keeps today's output. The owner keeps the caller's own id (never a shared
 * 'unknown') and calls analyzeForCoaching exactly once with the same arguments.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const analyzeCalls = vi.hoisted(() => [] as unknown[][]);
// The owner (services/coaching/call-shape) is real; it reads these through
// services/coaching/index.js, as the legacy path does.
vi.mock('../../../../services/coaching/index.js', () => ({
  analyzeForCoaching: vi.fn((...args: unknown[]) => {
    analyzeCalls.push(args);
    return { hasVagueEmotion: true, emotionExpansion: 'frustrated, or let down?' };
  }),
  getCoachingContextForLLM: vi.fn((_userId: string, options: unknown) => JSON.stringify(options)),
}));

const { buildLifeCoachingInjections } = await import('../safety-coaching-builders.js');

const ctx = (services: Record<string, unknown>, personaId: string) =>
  ({
    userText: 'I feel bad about how the week went at work',
    services,
    userData: { turnCount: 4 },
    persona: { id: personaId },
    currentTopic: 'work',
    emotionalState: { primary: 'sad', intensity: 0.5, distressLevel: 0.4 },
    sessionId: services.sessionId,
  }) as never;

const member = { userId: 'uid-1', sessionId: 's1' };

beforeEach(() => {
  analyzeCalls.length = 0;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('COACH_REFLECT_FIRST switch in buildLifeCoachingInjections', () => {
  it("flag off, ferni: today's output, gently-expand line included", async () => {
    vi.stubEnv('COACH_REFLECT_FIRST', '');
    const out = await buildLifeCoachingInjections(ctx(member, 'ferni'));
    expect(out.map((i) => i.category)).toEqual(['coaching', 'emotional_granularity']);
    expect(out[0].content).not.toContain('omitQuestionPrompts');
    expect(out[1].content).toContain('Consider gently expanding: "frustrated, or let down?"');
  });

  it('flag on, ferni: owner path, no gently-expand, question prompts omitted, own caller id', async () => {
    vi.stubEnv('COACH_REFLECT_FIRST', 'on');
    const out = await buildLifeCoachingInjections(ctx(member, 'ferni'));
    expect(out.map((i) => i.category)).toEqual(['coaching']);
    expect(out[0].priority).toBe(72);
    expect(JSON.parse(out[0].content)).toEqual({
      currentPersona: 'ferni',
      userMessage: 'I feel bad about how the week went at work',
      omitQuestionPrompts: true,
    });
    expect(analyzeCalls).toEqual([
      ['uid-1', 'I feel bad about how the week went at work', { currentPersona: 'ferni' }],
    ]);
  });

  it.each(['maya-santos', 'maya'])('flag on, %s: unchanged from flag off', async (id) => {
    vi.stubEnv('COACH_REFLECT_FIRST', 'off');
    const off = await buildLifeCoachingInjections(ctx(member, id));
    const offCalls = [...analyzeCalls];
    analyzeCalls.length = 0;
    vi.stubEnv('COACH_REFLECT_FIRST', 'on');
    const on = await buildLifeCoachingInjections(ctx(member, id));
    expect(on).toEqual(off);
    expect(analyzeCalls).toEqual(offCalls);
    expect(on.map((i) => i.category)).toContain('emotional_granularity');
  });

  it('flag on, no user id: caller is the session anon id, never "unknown"', async () => {
    vi.stubEnv('COACH_REFLECT_FIRST', 'on');
    const sessionId = `session-reflect-${Date.now()}`;
    await buildLifeCoachingInjections(ctx({ sessionId }, 'ferni'));
    await buildLifeCoachingInjections(ctx({ sessionId, userId: 'unknown' }, 'ferni'));
    const ids = analyzeCalls.map((c) => c[0] as string);
    expect(ids).toHaveLength(2);
    expect(ids.every((id) => id.startsWith('anon:'))).toBe(true);
    expect(ids[0]).toBe(ids[1]);
  });
});
