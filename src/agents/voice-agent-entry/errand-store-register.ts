/**
 * Gives the errand tools (tools/domains/concierge/errand-tools.ts) their store,
 * the Firestore one (null while ERRANDS is off), and the line lookup, so a new
 * errand's question can be asked on the call that started it. Until this
 * loads, the tools say they can't keep an errand. Imported for its side effect
 * by gce/job-executor.ts.
 *
 * @module agents/voice-agent-entry/errand-store-register
 */
import { lookupLineType } from '../../services/external-apis/twilio-lookup.js';
import { firestoreErrandStore } from '../../services/stores/errand-store.js';
import { registerErrandPorts } from '../../tools/domains/concierge/index.js';

registerErrandPorts({ store: () => firestoreErrandStore(), lookupLine: lookupLineType });
