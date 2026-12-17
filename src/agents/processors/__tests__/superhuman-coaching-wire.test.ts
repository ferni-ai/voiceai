import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLiveCoachingOverlay,
  clearLiveCoachingSession,
  recordLiveCoachingOutcome,
  setCachedStrategistBrief,
  updateLiveCallRqCounts,
} from '../superhuman-coaching-wire.js';
import { createVertexStrategistPort } from '../../../services/llm/subconscious-strategist-adapter.js';
import { runSubconsciousStrategist } from '../../../services/coaching/index.js';

afterEach(() => {
  clearLiveCoachingSession('sess-1', 'u-1');
});

describe('Vertex SubconsciousStrategistAdapter', () => {
  it('parses valid Vertex JSON hypotheses and filters out ungrounded items', async () => {
    const model = {
      generateContent: vi.fn(async () => ({
        response: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      hypotheses: [
                        {
                          id: 'h1',
                          kind: 'avoidance_loop',
                          topic: 'boundaries',
                          observation:
                            'Deferred setting a boundary with their manager three times.',
                          suggestedMove: 'Ask what feels riskiest about naming the boundary once.',
                          evidenceCount: 3,
                          confidence: 0.85,
                          holdWhenDistressed: true,
                        },
                        {
                          id: 'h2-weak',
                          kind: 'contradiction',
                          topic: 'fluff',
                          observation: 'Only seen once.',
                          suggestedMove: 'Skip.',
                          evidenceCount: 1,
                          confidence: 0.9,
                          holdWhenDistressed: true,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        },
      })),
    };

    const port = createVertexStrategistPort({ model });
    const brief = await runSubconsciousStrategist(
      {
        userId: 'u-vertex',
        recentSummaries: [
          { date: '2026-12-01', topics: ['boundaries'], mood: 'stressed', note: 'late nights' },
        ],
        commitments: [],
      },
      { deepModel: port }
    );

    expect(brief.source).toBe('model');
    expect(brief.hypotheses).toHaveLength(1);
    expect(brief.hypotheses[0]?.id).toBe('h1');
  });
});

describe('buildLiveCoachingOverlay', () => {
  it('emits nothing when flags are off, and injects all 3 overlays when flags are on', () => {
    setCachedStrategistBrief('u-1', {
      userId: 'u-1',
      generatedAt: '2026-12-14T12:00:00Z',
      source: 'model',
      hypotheses: [
        {
          id: 'h1',
          kind: 'unclaimed_strength',
          topic: 'consistency',
          observation: 'Kept three morning promises this week.',
          suggestedMove: 'Name that consistency warmly.',
          evidenceCount: 3,
          confidence: 0.85,
          holdWhenDistressed: false,
        },
      ],
    });
    recordLiveCoachingOutcome('u-1', 'socratic_mirror', 'opened_up');
    updateLiveCallRqCounts('u-1', 1, 2);

    // Default off -> empty
    expect(
      buildLiveCoachingOverlay({ userId: 'u-1', sessionId: 'sess-1', isFirstCall: true }, {})
    ).toEqual([]);

    // Flags on -> emits all 3 overlays
    const blocks = buildLiveCoachingOverlay(
      {
        userId: 'u-1',
        sessionId: 'sess-1',
        turnNumber: 2,
        isFirstCall: true,
        callerNameKnown: true,
      },
      {
        MAGIC_FIRST_CALL: 'on',
        SUBCONSCIOUS_STRATEGIST: 'on',
        OUTCOME_ADAPTIVE_COACH: 'on',
      }
    );
    expect(blocks.map((b) => b.category)).toEqual([
      'magic_first_call',
      'subconscious_strategist',
      'outcome_adaptive_coach',
    ]);
    expect(blocks[2]?.content).toContain('End with a reflection instead of a question');

    // Crisis risk suppresses every overlay even when flags are on
    expect(
      buildLiveCoachingOverlay(
        { userId: 'u-1', sessionId: 'sess-1', isFirstCall: true, crisisRisk: true },
        { MAGIC_FIRST_CALL: 'on', SUBCONSCIOUS_STRATEGIST: 'on', OUTCOME_ADAPTIVE_COACH: 'on' }
      )
    ).toEqual([]);
  });
});
