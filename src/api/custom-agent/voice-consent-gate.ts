/**
 * With TWIN_VOICE_CONSENT on, no voice is cloned without a spoken consent passed in the
 * same sitting (voice-consent-routes.ts records it):
 *
 * - upload takes a `consentId`: the consent must be verified, for this agent, unspent and
 *   at most 30 minutes old, and the samples are recorded against it.
 * - clone takes the same `consentId` and the `uploadId` recorded under it, and spends the
 *   consent (one consent, one clone) before the provider is called. If the provider then
 *   fails, the consent is released so the person can try again within its 30 minutes.
 *
 * A refusal answers 403 with its reason (503 when the speaker check could not run). With
 * the flag off, uploads and clones skip these checks; deleting an agent still erases its
 * consents.
 *
 * @module api/custom-agent/voice-consent-gate
 */

import type { ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { firestoreVoiceConsentStore } from '../../services/stores/voice-consent-store.js';
import type { VoiceConsentStore } from '../../services/custom-agent/index.js';
import { sendJson } from './helpers.js';

const log = createLogger({ module: 'VoiceConsentGate' });

/** What a consent id looks like (a UUID today): no '/', so it can't name another path. */
const CONSENT_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The consent store on Firestore, or null with no database. Tests hand in their own. */
function consentStore(): VoiceConsentStore | null {
  const db = getFirestoreDb();
  return db ? firestoreVoiceConsentStore(db) : null;
}

/** What the clone routes need to check a consent: off, or the store and the consent's id. */
export type ConsentGate = { on: false } | { on: true; store: VoiceConsentStore; consentId: string };

/**
 * The gate for one request: off with the flag off. With it on, a missing consentId or no
 * store answers 403 or 503 here and returns null, so the route stops.
 */
export function openConsentGate(
  res: ServerResponse,
  consentId: unknown,
  given?: VoiceConsentStore | null
): ConsentGate | null {
  if (!flagOn('TWIN_VOICE_CONSENT')) return { on: false };
  if (typeof consentId !== 'string' || !CONSENT_ID.test(consentId)) {
    sendJson(res, 403, { error: 'consent_required' });
    return null;
  }
  const store = given === undefined ? consentStore() : given;
  if (!store) {
    sendJson(res, 503, { error: 'Busy right now, try again soon.' });
    return null;
  }
  return { on: true, store, consentId };
}

/** The audio to store for a sample, and whether it is the checked WAV that replaces the upload. */
export interface SampleToKeep {
  audio: Buffer<ArrayBuffer>;
  checked: boolean;
}

/**
 * The audio to store and clone for `sample`, or null with a 403 sent when the consent doesn't
 * allow recording samples now. With TWIN_CONSENT_SPEAKER_MATCH on, every voiced window must
 * also be the voice that read the consent, and only the checked audio is kept (a WAV of the
 * mono mix the prints were made from); when it can't be checked it answers 503, as the reading does.
 */
export async function sampleToKeep(
  res: ServerResponse,
  gate: ConsentGate,
  userId: string,
  agentId: string,
  sample: Buffer<ArrayBuffer>
): Promise<SampleToKeep | null> {
  if (!gate.on) return { audio: sample, checked: false };
  const { store, consentId } = gate;
  let refusal = await store.sampleRefusal(userId, consentId, agentId, Date.now());
  let kept: SampleToKeep = { audio: sample, checked: false };
  // The check costs a decode and a model run, so only for samples the consent allows
  if (!refusal && flagOn('TWIN_CONSENT_SPEAKER_MATCH')) {
    // Loaded only with the check on: the context's index pulls in the agent stores
    const checked = await import('../../services/custom-agent/index.js')
      .then(({ checkedSample }) => checkedSample(sample))
      .catch((error: unknown) => {
        log.error({ error: String(error), userId }, 'Speaker check failed');
        return null; // no check refuses the samples
      });
    refusal = await store.sampleRefusal(
      userId,
      consentId,
      agentId,
      Date.now(),
      checked?.prints ?? null
    );
    if (checked) kept = { audio: checked.wav, checked: true };
  }
  if (!refusal) return kept;
  log.info({ userId, agentId, refusal }, 'Voice samples refused: no usable consent');
  sendJson(res, refusal === 'speaker_check_unavailable' ? 503 : 403, { error: refusal });
  return null;
}

/** True, with a 403 sent, when the consent can't be spent on cloning these samples. */
export async function refusedClone(
  res: ServerResponse,
  gate: ConsentGate,
  userId: string,
  agentId: string,
  uploadId: string
): Promise<boolean> {
  if (!gate.on) return false;
  const refusal = await gate.store.spendOnClone(
    userId,
    gate.consentId,
    agentId,
    uploadId,
    Date.now()
  );
  if (!refusal) return false;
  log.info({ userId, agentId, refusal }, 'Voice clone refused: no usable consent');
  sendJson(res, 403, { error: refusal });
  return true;
}

/** Deletes the deleted agent's consents (statement, transcript, speaker print). Logged, never thrown. */
export async function eraseAgentConsents(userId: string, agentId: string): Promise<void> {
  const store = consentStore();
  if (!store) {
    log.error({ userId, agentId }, 'Agent deleted but its voice consents were not: no store');
    return;
  }
  try {
    const erased = await store.eraseForAgent(userId, agentId);
    if (erased) log.info({ userId, agentId, erased }, 'Voice consents erased with their agent');
  } catch (error) {
    log.error(
      { error: String(error), userId, agentId },
      'Agent deleted but its voice consents were not'
    );
  }
}

/** Once the provider made the clone: drop the reader's speaker print. Logged, never thrown. */
export async function forgetReaderPrint(gate: ConsentGate, userId: string): Promise<void> {
  if (!gate.on) return;
  try {
    await gate.store.forgetReaderPrint(userId, gate.consentId);
  } catch (error) {
    log.error(
      { error: String(error), userId },
      "Clone made but the reader's speaker print was kept"
    );
  }
}

/** After the provider failed to clone: give the spent consent back. Logged, never thrown. */
export async function releaseFailedClone(gate: ConsentGate, userId: string): Promise<void> {
  if (!gate.on) return;
  try {
    await gate.store.releaseClone(userId, gate.consentId);
  } catch (error) {
    log.error({ error: String(error), userId }, 'Voice consent not released after a failed clone');
  }
}
