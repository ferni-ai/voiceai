/**
 * Starting and checking a spoken voice-clone consent (TWIN_VOICE_CONSENT).
 *
 * Start: the server builds the statement. The names come from the signed-in account,
 * never from the request alone: a twin of yourself names the account holder as the
 * person whose voice it is, and a twin of someone else names the account holder as the
 * person it is for (the someone else says their own name, which is the one name the
 * request supplies). The server picks the date, in the reader's time zone, so the record
 * never trusts a date from a transcript.
 *
 * Verify: the recording is transcribed and scored against the stored statement. A pass
 * marks the consent verified and keeps what was heard; a miss names the part to read
 * again. A consent lasts 15 minutes and allows 5 tries, each claimed before transcribing.
 *
 * With the speaker check on (TWIN_CONSENT_SPEAKER_MATCH), a pass also keeps a neural
 * speaker print of the reader, and the upload route refuses samples in another voice.
 *
 * Nothing here clones a voice: the upload and clone routes check the consent
 * (api/custom-agent/voice-consent-gate.ts).
 *
 * @module services/custom-agent/use-cases/voice-consent-session
 */

import { createLogger } from '../../../utils/safe-logger.js';
import { isUsablePrint, type SpeakerPrint } from '../domain/consent-speaker.js';
import { buildConsentStatement, scoreConsentTranscript } from '../domain/voice-consent.js';
import type { VoiceConsentStore } from '../ports/voice-consent-store.js';

const log = createLogger({ module: 'VoiceConsentSession' });

const CONSENT_TTL_MS = 15 * 60 * 1000;
const MAX_CONSENT_ATTEMPTS = 5;

export interface VoiceConsentDeps {
  /** The signed-in account's own name (its display name), or null when it has none. */
  accountName: (uid: string) => Promise<string | null>;
  agentExists: (uid: string, agentId: string) => Promise<boolean>;
  store: VoiceConsentStore;
  /**
   * The words in the audio: '' for no speech, null when it couldn't be transcribed. May
   * throw a transcribe-budget refusal (clip too long, budget spent) for the route to answer.
   */
  transcribe: (audio: Buffer, mimeType: string) => Promise<string | null>;
  now: () => number;
  newId: () => string;
  /**
   * The reader's speaker print, or null when none could be made. Given only when the
   * speaker check is on (TWIN_CONSENT_SPEAKER_MATCH); then a pass needs a neural print.
   */
  speakerPrint?: (audio: Buffer, mimeType: string) => Promise<SpeakerPrint | null>;
}

export interface StartConsentInput {
  forWhom: 'self' | 'other';
  /** For a twin of someone else: that person's name, as they will say it. Ignored for 'self'. */
  subjectName?: string;
  /** The reader's IANA time zone, for the spoken date. Anything unknown reads as UTC. */
  timeZone?: string;
}

export type StartConsentResult =
  | { ok: true; consentId: string; text: string; expiresAt: number }
  | { ok: false; error: 'agent_not_found' | 'account_name_needed' | 'name_not_speakable' };

export type VerifyConsentResult =
  | { ok: true; verified: true; consentId: string }
  | { ok: true; verified: false; readAgain: string; attemptsLeft: number }
  | {
      ok: false;
      error:
        | 'not_found'
        | 'expired'
        | 'already_verified'
        | 'too_many_tries'
        | 'transcription_failed'
        | 'speaker_check_unavailable';
    };

/** Today as a reader in `timeZone` says it ("December 12, 2026"). */
function spokenDateFor(now: number, timeZone: string | undefined): string {
  const format = (zone: string): string =>
    new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: zone }).format(now);
  try {
    return format(timeZone || 'UTC');
  } catch {
    // An unknown zone is the reader's typo or a forged value: the date is still today
    return format('UTC');
  }
}

export async function startVoiceConsent(
  deps: VoiceConsentDeps,
  uid: string,
  agentId: string,
  input: StartConsentInput
): Promise<StartConsentResult> {
  if (!(await deps.agentExists(uid, agentId))) return { ok: false, error: 'agent_not_found' };
  const accountName = (await deps.accountName(uid))?.trim();
  if (!accountName) return { ok: false, error: 'account_name_needed' };
  const self = input.forWhom === 'self';
  const subjectName = self ? accountName : (input.subjectName ?? '').trim();
  if (!subjectName) return { ok: false, error: 'name_not_speakable' };

  const now = deps.now();
  let statement;
  try {
    statement = buildConsentStatement({
      subjectName,
      creatorName: self ? null : accountName,
      spokenDate: spokenDateFor(now, input.timeZone),
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    // The account's own name failing is a profile to fix, not a typo in the request
    const accountNameFails = self || !isBuildable(accountName);
    log.info({ uid, agentId, accountNameFails }, 'Voice consent refused: name is not speakable');
    return { ok: false, error: accountNameFails ? 'account_name_needed' : 'name_not_speakable' };
  }

  const consentId = deps.newId();
  const expiresAt = now + CONSENT_TTL_MS;
  await deps.store.create(uid, consentId, {
    agentId,
    forWhom: input.forWhom,
    status: 'pending',
    statement,
    creatorUid: uid,
    createdAt: now,
    expiresAt,
    attempts: 0,
  });
  log.info({ uid, agentId, consentId, forWhom: input.forWhom }, 'Voice consent started');
  return { ok: true, consentId, text: statement.text, expiresAt };
}

/** Whether a name on its own builds a statement (a twin of yourself, today, in UTC). */
function isBuildable(name: string): boolean {
  try {
    buildConsentStatement({ subjectName: name, creatorName: null, spokenDate: 'January 1, 2026' });
    return true;
  } catch {
    return false;
  }
}

export async function verifyVoiceConsent(
  deps: VoiceConsentDeps,
  uid: string,
  agentId: string,
  consentId: string,
  reading: { audio: Buffer; mimeType: string }
): Promise<VerifyConsentResult> {
  const claim = await deps.store.claimAttempt(
    uid,
    consentId,
    agentId,
    deps.now(),
    MAX_CONSENT_ATTEMPTS
  );
  if (!claim.ok) {
    log.info({ uid, agentId, consentId, reason: claim.reason }, 'Voice consent reading refused');
    return { ok: false, error: claim.reason };
  }

  const transcript = await deps.transcribe(reading.audio, reading.mimeType);
  if (transcript === null) return { ok: false, error: 'transcription_failed' };

  const score = scoreConsentTranscript(claim.record.statement, transcript);
  const attemptsLeft = MAX_CONSENT_ATTEMPTS - claim.record.attempts;
  if (!score.verified) {
    log.info(
      { uid, agentId, consentId, mismatch: score.mismatch, attemptsLeft },
      'Voice consent reading did not match'
    );
    return {
      ok: true,
      verified: false,
      readAgain: score.mismatch ?? 'the statement',
      attemptsLeft,
    };
  }

  // The samples will be matched against this print, so no print means no consent
  const print = deps.speakerPrint ? await deps.speakerPrint(reading.audio, reading.mimeType) : null;
  if (deps.speakerPrint && !isUsablePrint(print)) {
    log.warn({ uid, agentId, consentId }, 'Voice consent not verified: no speaker print');
    return { ok: false, error: 'speaker_check_unavailable' };
  }
  await deps.store.markVerified(uid, consentId, deps.now(), transcript, print ?? undefined);
  log.info({ uid, agentId, consentId }, 'Voice consent verified');
  return { ok: true, verified: true, consentId };
}
