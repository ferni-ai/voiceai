/**
 * Conversation Quality Module
 *
 * > "We believe in making AI human, and the decisions we make will reflect that."
 *
 * Thin facade over cohesive sub-modules under `./conversation-quality/`:
 * - `farewell-summary.ts` (next-time greetings, open loops, relationship notes)
 * - `small-details.ts` (name, pet, family, place, company, amount extraction)
 * - `follow-ups.ts` (time-based and life-event follow-up scheduling)
 * - `physical-state.ts` (time-of-day persona energy and natural interjections)
 * - `pacing-and-recovery.ts` (pacing scores, dropped-call recovery, graceful errors)
 *
 * @module intelligence/tracking/conversation-quality
 */

import { generateFarewellSummary } from './conversation-quality/farewell-summary.js';
import { extractFollowUps, getFollowUpSuggestion } from './conversation-quality/follow-ups.js';
import {
  calculatePacingScore,
  createSessionRecoveryState,
  getGracefulErrorResponse,
  shouldAttemptRecovery,
} from './conversation-quality/pacing-and-recovery.js';
import {
  getPersonaPhysicalState,
  getPhysicalStateInterjection,
} from './conversation-quality/physical-state.js';
import { extractSmallDetails, getDetailCallback } from './conversation-quality/small-details.js';

export {
  generateFarewellSummary,
  type FarewellSummary,
} from './conversation-quality/farewell-summary.js';
export {
  extractFollowUps,
  getFollowUpSuggestion,
  type FollowUpItem,
} from './conversation-quality/follow-ups.js';
export {
  calculatePacingScore,
  createSessionRecoveryState,
  getGracefulErrorResponse,
  shouldAttemptRecovery,
  type ConversationPacingScore,
  type GracefulError,
  type SessionRecoveryState,
} from './conversation-quality/pacing-and-recovery.js';
export {
  getPersonaPhysicalState,
  getPhysicalStateInterjection,
  type PersonaPhysicalState,
} from './conversation-quality/physical-state.js';
export {
  extractSmallDetails,
  getDetailCallback,
  type SmallDetail,
} from './conversation-quality/small-details.js';

export const ConversationQuality = {
  generateFarewellSummary,
  extractSmallDetails,
  getDetailCallback,
  extractFollowUps,
  getFollowUpSuggestion,
  getPersonaPhysicalState,
  getPhysicalStateInterjection,
  calculatePacingScore,
  createSessionRecoveryState,
  shouldAttemptRecovery,
  getGracefulErrorResponse,
};

export default ConversationQuality;
