/**
 * The identity context's light public entry: persona ids and display names, with nothing
 * else behind them. `personas/index.ts` also loads the audio stack and a session registry,
 * so a module that only asks "is this a team persona, and what is it called" imports this
 * instead (#4154). personas/index.ts re-exports it, so this list is the one place these
 * names are published.
 */
export {
  ALIAS_TO_CANONICAL,
  ALL_CANONICAL_IDS,
  assertCanonical,
  CANONICAL_IDS,
  CANONICAL_TO_FRONTEND,
  DISPLAY_NAMES,
  FINANCIAL_LEGENDS,
  fromFrontend,
  FRONTEND_TO_CANONICAL,
  getDisplayName,
  historyDisplayName,
  isCanonicalId,
  isCoach as isStrictCoach,
  isKnownId,
  isSamePersona,
  isValidPersonaId,
  livePersonaId,
  personaName,
  toCanonical,
  toFrontend,
  validateAndLog,
  type CanonicalPersonaId,
  type FrontendPersonaId,
} from '../persona-ids.js';

// Voice Registry - single source of truth for voice IDs and persona ID normalization
export {
  getAliasesForPersona,
  getAllPersonaIds,
  getCanonicalPersonaId,
  getCanonicalPersonaId as normalizePersonaId,
  getFrontendPersonaId,
  getPersonaDisplayName,
  getVoiceEntry,
  getVoiceId,
  initializeVoiceRegistry,
  isKnownPersona,
  isVoiceRegistryInitialized,
  resetVoiceRegistry,
} from '../voice-registry.js';
