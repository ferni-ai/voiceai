/**
 * Public barrel for src/intelligence/proactive
 */

export {
  checkProactiveTriggers,
  cleanupProactiveSession,
  clearProactiveState,
  getInsightReaction,
  initProactiveSession,
  markInsightSurfaced,
  recordInsightReaction,
  wasInsightSurfaced,
} from './proactive-engine.js';
export type { ProactiveIntelligenceInsight, SurfaceMoment } from './proactive-engine.js';
