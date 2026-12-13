/**
 * Outreach Tools - Unified "Better than Human" Communication
 *
 * This module consolidates all outreach functionality:
 * - unified-outreach.ts: THE tool for reaching out to anyone (reachOut)
 * - batch-outreach.ts: Group & seasonal messaging
 * - message-crafting.ts: LLM-powered personalization
 *
 * REPLACES:
 * - enhanced-outreach-tools.ts
 * - personalized-outreach-tools.ts
 * - Most of communication-tools.ts
 *
 * Philosophy:
 * Users shouldn't have to think about channels, timing, or phrasing.
 * They say "reach out to Mom" and we handle everything.
 */

// Main unified outreach tool
export {
  createUnifiedOutreachTool,
  getUnifiedOutreachDefinition,
  type OutreachIntent,
  type Channel,
  type OutreachContext,
  type OutreachDecision,
  type OutreachResult,
} from './unified-outreach.js';

// Batch outreach for groups
export {
  createPreviewBatchTool,
  createSendBatchTool,
  createOutreachSuggestionsTool,
  getBatchOutreachDefinitions,
  type BatchOccasion,
} from './batch-outreach.js';

// Multi-target outreach (call/text/email multiple people with scheduling)
export {
  createMultiOutreachTool,
  getMultiOutreachDefinition,
  type OutreachTarget,
  type TargetResult,
  type MultiOutreachResult,
} from './multi-outreach.js';

// Message crafting
export {
  craftPersonalizedMessage,
  craftConversationOpener,
  craftFollowUpMessage,
  craftThinkingOfYouMessage,
  type MessageCraftingContext,
} from './message-crafting.js';

// The read-back still waiting on the caller's yes (agents/multi-agent/handoff-desk.ts)
export { pendingFor } from './outreach-confirm.js';
// Why a live call's speaker can't confirm a send (agents/multi-agent/not-owner-reason.ts)
export type { NotOwnerReason } from './not-owner-reply.js';

// Combined tool definitions for easy registration
import { getUnifiedOutreachDefinition } from './unified-outreach.js';
import { getBatchOutreachDefinitions } from './batch-outreach.js';
import { getMultiOutreachDefinition } from './multi-outreach.js';
import type { ToolDefinition } from '../../../registry/types.js';
import { withOutreachConfirmation } from './outreach-confirm.js';
import {
  multiOutreachConfirm,
  reachOutConfirm,
  sendBatchConfirm,
} from './outreach-confirm-specs.js';

/**
 * Get all outreach tool definitions. The ones that text, call or email people
 * wait for the caller's yes when OUTREACH_CONFIRM=on (outreach-confirm.ts).
 */
export function getOutreachToolDefinitions(): ToolDefinition[] {
  return [
    withOutreachConfirmation(getUnifiedOutreachDefinition(), reachOutConfirm),
    withOutreachConfirmation(getMultiOutreachDefinition(), multiOutreachConfirm),
    ...getBatchOutreachDefinitions().map((def) =>
      def.id === 'sendBatchMessages' ? withOutreachConfirmation(def, sendBatchConfirm) : def
    ),
  ];
}

export default getOutreachToolDefinitions;
