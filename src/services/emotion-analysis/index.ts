/**
 * Public barrel for src/services/emotion-analysis
 */

export {
  detectSuppression,
  distinguishNegativeEmotion,
  generateEmotionInsight,
  getEmotionTimeline,
  getLastEmotion,
} from './hume.js';
export type { HumeEmotionPoint, HumeEmotionResult, HumeEmotionTimeline } from './hume.js';
