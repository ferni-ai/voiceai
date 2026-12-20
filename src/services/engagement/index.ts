/**
 * Public barrel for src/services/engagement
 */

export { getEngagementStore } from './engagement-store.js';
export { getGamificationStore } from './gamification-store.js';
export type { EarnedBadge, GamificationProfile } from './gamification-store.js';
export { averageRealAccuracy, withHonestScore } from './prediction-scoring.js';
