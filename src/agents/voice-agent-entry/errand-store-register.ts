/**
 * Gives the errand tools (tools/domains/concierge/errand-tools.ts) their store:
 * the Firestore one, which is null while ERRANDS is off. Until this loads, the
 * tools say they can't keep an errand. Imported for its side effect by
 * gce/job-executor.ts.
 *
 * @module agents/voice-agent-entry/errand-store-register
 */
import { firestoreErrandStore } from '../../services/stores/errand-store.js';
import { registerErrandStore } from '../../tools/domains/concierge/index.js';

registerErrandStore(() => firestoreErrandStore());
