/**
 * The consent a voiceprint is stored under (VOICEPRINT_CONSENT, off by default).
 *
 * A voiceprint identifies a person, so with the flag on none is saved without that person's
 * recorded agreement. The check sits in saveVoiceProfile, the one way into
 * bogle_users/{uid}/voice_profile, so no enrollment path can skip it. The consent is kept on
 * the profile: refreshing the samples carries it along and deleting the profile deletes it.
 *
 * @module services/voice/voiceprint-consent
 */

import { flagOn } from '../../config/env-flag.js';
import type { VoiceConsentRecord } from '../custom-agent/domain/voice-consent-record.js';

/** What is kept of the spoken consent (the same record a voice clone needs) once it passes. */
export type VoiceprintConsent = Required<
  Pick<VoiceConsentRecord, 'statement' | 'transcript' | 'verifiedAt'>
>;

export function voiceprintConsentRequired(): boolean {
  return flagOn('VOICEPRINT_CONSENT');
}

function isRecorded(consent: VoiceprintConsent | undefined): boolean {
  // Agreeing to a voice clone is not agreeing to a voiceprint
  return Boolean(
    consent?.statement.purpose === 'voiceprint' &&
    consent.statement.text.trim() &&
    consent.transcript.trim() &&
    Number.isFinite(consent.verifiedAt)
  );
}

/**
 * Throws when the flag is on and `profile` carries no recorded consent. Thrown, not returned:
 * callers log "saved" next, and nothing was.
 */
export function assertVoiceprintConsent(profile: { consent?: VoiceprintConsent }): void {
  if (voiceprintConsentRequired() && !isRecorded(profile.consent)) {
    throw new Error('Voiceprint not saved: the person has not agreed to it');
  }
}
