/**
 * Public re-exports for the conversation bounded context (`src/conversation/index.ts`).
 *
 * Kept in a compact sibling module so `src/conversation/index.ts` stays below its
 * size baseline while exposing barrel-encapsulated symbols to L4/L5 and cross-context callers.
 *
 * @module conversation/public-reexports
 */

export {
  createConversationSession,
  endConversationSession,
  getActiveSessions,
  getConversationSession,
  type ConversationSession,
  type ConversationSessionConfig,
} from './unified-integration.js';

export { registerBundleHumanization } from './humanizing-config.js';
export { resetTangentState } from './mid-response-tangents.js';
export { resetMomentumTracker } from './momentum-tracker.js';
export { resetSelfAwarenessTracker } from './self-awareness-loop.js';
export { formatRitualGuidance } from './superhuman/conversational-rituals.js';
export {
  formatForecastGuidance,
  shouldMentionForecast,
} from './superhuman/emotional-forecasting.js';
export { formatReflectionGuidance } from './superhuman/empathetic-reflections.js';
export { formatChallengeGuidance } from './superhuman/gentle-challenges.js';
export { formatMetaMomentGuidance } from './superhuman/meta-moments.js';
export { detectMicroWin, formatMicroWinForPrompt } from './superhuman/micro-celebrations.js';
export { formatNaturalSpeechGuidance } from './superhuman/natural-speech.js';
export {
  extractNameFromMessage,
  formatNamingGuidance,
  setUserName,
  updateEndearmentLevel,
} from './superhuman/nicknames.js';
export {
  formatPresenceGuidance,
  shouldAvoidAdvice,
  type PresenceLevel,
} from './superhuman/presence-mode.js';
export {
  captureQuote,
  findRelevantQuote,
  formatQuoteForPrompt,
  markQuoteSurfaced,
} from './superhuman/quote-memory.js';
export {
  acknowledgeMilestone,
  checkMilestones,
  formatMilestoneForPrompt,
  recordConversation,
  recordLaugh,
} from './superhuman/relationship-milestones.js';
export {
  extractSharedLanguage,
  formatSharedLanguageGuidance,
} from './superhuman/shared-language.js';
export {
  extractPerson,
  findPeopleToAskAbout,
  formatFollowUpForPrompt,
  getOrCreatePerson,
} from './superhuman/story-continuity.js';
export {
  formatVulnerabilityGuidance,
  type VulnerabilityDepth,
} from './superhuman/vulnerability-matching.js';
export { applyThinkingTimeSSML, calculateThinkingTime } from './thinking-time-injector.js';
export { seededChance, seededPick } from './utils/random-generator.js';
