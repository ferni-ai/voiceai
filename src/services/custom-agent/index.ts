/**
 * Custom agents: user-made characters (a twin of yourself, a loved one, a mentor).
 * Callers outside the context import from here.
 *
 * @module services/custom-agent
 */

import { randomUUID } from 'crypto';
import { getFirebaseUser } from '../identity/firebase-auth.js';
import type { Firestore } from '@google-cloud/firestore';
import { firestoreVoiceConsentStore } from './adapters/firestore-voice-consent-store.js';
import { getCustomAgent } from './custom-agent-persistence-service.js';
import type { VoiceConsentDeps } from './use-cases/voice-consent-session.js';
import { transcribeWithinBudget } from './vertex-transcribe.js';

export { eraseCustomAgent } from './custom-agent-erase.js';
export { buildLiveCustomAgentPrompt } from './custom-agent-live-prompt.js';
export { NAME_MAX as CUSTOM_AGENT_NAME_MAX } from './custom-agent-live-persona.js';
export { cleanOwnerText } from './custom-agent-owner-text.js';
export { customAgentToPersonaConfig } from './custom-agent-runtime-service.js';

// Spoken consent before a voice is cloned (TWIN_VOICE_CONSENT)
export {
  startVoiceConsent,
  verifyVoiceConsent,
  type VoiceConsentDeps,
} from './use-cases/voice-consent-session.js';
export { MAX_TRANSCRIBE_BYTES } from './vertex-transcribe.js';
export { withTranscribeCaller } from './transcribe-budget.js';

/**
 * The voice consent use case wired for production: the account's display name from
 * Firebase Auth, the caller's own agents, Firestore, and Vertex transcription charged
 * to the shared audio budget. The caller hands in the database.
 */
export function defaultVoiceConsentDeps(db: Firestore): VoiceConsentDeps {
  return {
    accountName: async (uid) => (await getFirebaseUser(uid))?.displayName ?? null,
    agentExists: async (uid, agentId) => (await getCustomAgent(uid, agentId)) !== null,
    store: firestoreVoiceConsentStore(db),
    transcribe: transcribeWithinBudget,
    now: () => Date.now(),
    newId: () => randomUUID(),
  };
}
