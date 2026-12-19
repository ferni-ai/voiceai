/**
 * Communication Coaching Tools
 *
 * Composes focused sub-domain modules for drafting difficult messages,
 * role-play practice, tone transformation, and communication pattern analysis
 * while injecting LiveKit's `llm.tool` from this single entrypoint so
 * submodules remain vendor-free.
 *
 * @module tools/domains/communication/communication-coaching
 */

import { llm } from '@livekit/agents';
import {
  createDraftAndReviewTools,
  type DraftAndReviewTools,
} from './coaching/draft-and-review-tools.js';
import {
  createToneAndAnalysisTools,
  type ToneAndAnalysisTools,
} from './coaching/tone-and-analysis-tools.js';

export type LivekitToolFactory = typeof llm.tool;

export function createCommunicationCoachingTools(): DraftAndReviewTools & ToneAndAnalysisTools {
  return {
    ...createDraftAndReviewTools(llm.tool),
    ...createToneAndAnalysisTools(llm.tool),
  };
}

export default createCommunicationCoachingTools;
