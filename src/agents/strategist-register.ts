/**
 * Registers after-call strategist brief refresh and adaptive coach R:Q updates.
 * Off unless SUBCONSCIOUS_STRATEGIST=on or OUTCOME_ADAPTIVE_COACH=on.
 * Imported for side effects by agents/after-call-register.ts.
 *
 * @module agents/strategist-register
 */
import { flagOn } from '../config/env-flag.js';
import { runSubconsciousStrategist } from '../services/coaching/index.js';
import { createVertexStrategistPort } from '../services/llm/subconscious-strategist-adapter.js';
import { registerAfterCallTask } from '../services/session/after-call-tasks.js';
import {
  clearLiveCoachingSession,
  recordLiveCoachingOutcome,
  setCachedStrategistBrief,
  updateLiveCallRqCounts,
} from './processors/superhuman-coaching-wire.js';

registerAfterCallTask(
  'subconscious-strategist-refresh',
  async (ctx) => {
    clearLiveCoachingSession(ctx.sessionId);
    if (flagOn('OUTCOME_ADAPTIVE_COACH')) {
      const assistantTurns = ctx.turns.filter((t) => t.role === 'assistant');
      const questions = assistantTurns.filter((t) => t.content.includes('?')).length;
      const reflections = Math.max(0, assistantTurns.length - questions);
      updateLiveCallRqCounts(ctx.userId, reflections, questions);
      if (ctx.turns.length >= 6) {
        recordLiveCoachingOutcome(ctx.userId, 'socratic_mirror', 'opened_up');
      }
    }
    if (!flagOn('SUBCONSCIOUS_STRATEGIST')) return;
    const summary = (ctx.summary ?? {}) as Record<string, unknown>;
    const topics = Array.isArray(summary.topics)
      ? summary.topics.filter((x): x is string => typeof x === 'string')
      : [];
    const note = typeof summary.oneLineSummary === 'string' ? summary.oneLineSummary : '';
    const brief = await runSubconsciousStrategist(
      {
        userId: ctx.userId,
        recentSummaries: [{ date: ctx.startedAt.toISOString().slice(0, 10), topics, note }],
        commitments: [],
      },
      { deepModel: createVertexStrategistPort() }
    );
    setCachedStrategistBrief(ctx.userId, brief);
  },
  { timeoutMs: 20_000 }
);
