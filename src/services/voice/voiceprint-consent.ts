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

/** What the person agreed to and when. */
export interface VoiceprintConsent {
  /** The statement they were asked to read aloud. */
  statement: string;
  /** What was heard. */
  transcript: string;
  /** ISO time of the passing reading. */
  givenAt: string;
}

export function voiceprintConsentRequired(): boolean {
  return flagOn('VOICEPRINT_CONSENT');
}

function isRecorded(consent: VoiceprintConsent | undefined): boolean {
  return Boolean(
    consent?.statement.trim() &&
    consent.transcript.trim() &&
    !Number.isNaN(Date.parse(consent.givenAt))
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
