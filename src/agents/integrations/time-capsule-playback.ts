/**
 * Own-Voice Time Capsule playback bridge atop `future-letters.ts` and
 * `DirectClipTrack`, plus re-exports of the 20-second Celebratory Mini-Toast
 * and Friday/Sunday micro-ritual selectors.
 *
 * Strictly gated on `PERSONA_SIGNATURE_QUIRKS=on`, fail-closed `quirksAllowed()`
 * with `requireSoloOwner: true` (`audienceScope === 'solo_verified_owner'`),
 * and explicit caller confirmation before playing any voice capsule.
 * Zero new Firestore collections (all I/O flows through injected `AudioCapsulePort`),
 * zero module-level mutable state, and zero PII logged.
 *
 * @module agents/integrations/time-capsule-playback
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { DirectClipTrack } from './direct-clip-track.js';
import { quirksAllowed, type PlayfulGateSnapshot } from './quirk-gate.js';

export {
  MINI_TOAST_MAX_SEC,
  MINI_TOAST_MUSIC_SWELL_SEC,
  selectCelebratoryMiniToast,
  selectWeeklyMicroRitual,
} from './micro-ritual-selectors.js';

const log = createLogger({ module: 'TimeCapsulePlayback' });

const DAY_MS = 24 * 60 * 60 * 1_000;
const MIN_CAPSULE_MATURITY_DAYS = 30;
const SIX_MONTH_MATURITY_DAYS = 180;
export const CAPSULE_PLAYBACK_VOLUME = 0.92;

type CapsuleMaturityTier = 'thirty_day' | 'six_month';

/** Structural match for `future-letters.ts`'s `AudioCapsuleRef` (keeps layer boundaries clean). */
interface AudioCapsuleRef {
  readonly capsuleId: string;
  readonly durationSec: number;
  readonly codec: 'pcm_s16le_24k' | 'opus' | 'wav_24k';
  readonly recordedAt: string;
}

/** Minimal structural letter shape needed by time-capsule selection (satisfied by `FutureLetter`). */
interface TimeCapsuleLetter {
  readonly id: string;
  readonly writtenAt: string;
  readonly deliverAt: string;
  readonly audioCapsuleRef?: AudioCapsuleRef;
}

export interface AudioCapsulePort {
  readonly listSealed: (userId: string) => Promise<readonly TimeCapsuleLetter[]>;
  readonly fetchCapsulePcm: (userId: string, ref: AudioCapsuleRef) => Promise<ArrayBuffer | null>;
  readonly markDelivered: (
    userId: string,
    letterId: string,
    deliveredAtIso: string
  ) => Promise<void>;
}

export type CapsuleTrack = Pick<DirectClipTrack, 'play' | 'stop'>;

interface DueAudioCapsule {
  readonly letterId: string;
  readonly writtenAt: string;
  readonly deliverAt: string;
  readonly maturityDays: number;
  readonly maturityTier: CapsuleMaturityTier;
  readonly audioCapsuleRef: AudioCapsuleRef;
  readonly consentPrompt: string;
}

type CapsulePlaybackReason =
  | 'ok'
  | 'disabled'
  | 'gate_blocked'
  | 'consent_required'
  | 'no_due_capsule'
  | 'audio_unavailable'
  | 'track_busy'
  | 'port_error';

interface CapsuleOfferResult {
  readonly eligible: boolean;
  readonly reason: Exclude<
    CapsulePlaybackReason,
    'consent_required' | 'audio_unavailable' | 'track_busy'
  >;
  readonly capsule: DueAudioCapsule | null;
}

interface CapsulePlaybackResult {
  readonly played: boolean;
  readonly reason: CapsulePlaybackReason;
  readonly capsule: DueAudioCapsule | null;
}

export function timeCapsulePlaybackEnabled(env: Env = process.env): boolean {
  return flagOn('PERSONA_SIGNATURE_QUIRKS', env);
}

function durationPhrase(durationSec: number): string {
  const rounded = Math.max(1, Math.round(durationSec));
  return rounded === 30 ? 'thirty-second' : `${rounded}-second`;
}

function spokenMonthDay(iso: string, zone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'earlier';
  const fmt = (tz: string): string =>
    new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: tz,
    }).format(date);
  try {
    return fmt(zone);
  } catch {
    return fmt('UTC');
  }
}

function buildConsentPrompt(
  writtenAt: string,
  ref: AudioCapsuleRef,
  tier: CapsuleMaturityTier,
  zone: string
): string {
  const len = durationPhrase(ref.durationSec);
  if (tier === 'six_month') {
    return `Six-months-ago you left a ${len} voice note for today—want to hear it?`;
  }
  return `Past you left a ${len} voice note on ${spokenMonthDay(writtenAt, zone)}—want to hear it?`;
}

/**
 * Pure selector: picks the oldest due sealed letter carrying a valid
 * `audioCapsuleRef` that has matured for at least 30 days (>=180 days tagged `'six_month'`).
 */
export function findDueAudioCapsule(
  letters: readonly TimeCapsuleLetter[],
  now: Date = new Date(),
  zone = 'UTC'
): DueAudioCapsule | null {
  const nowMs = now.getTime();
  const candidates: Array<{
    letter: TimeCapsuleLetter;
    ref: AudioCapsuleRef;
    maturityDays: number;
  }> = [];

  for (const letter of letters) {
    if (!letter.audioCapsuleRef) continue;
    const writtenMs = Date.parse(letter.writtenAt);
    const deliverMs = Date.parse(letter.deliverAt);
    if (Number.isNaN(writtenMs) || Number.isNaN(deliverMs)) continue;
    if (deliverMs > nowMs) continue;
    const maturityDays = Math.floor((deliverMs - writtenMs) / DAY_MS);
    if (maturityDays < MIN_CAPSULE_MATURITY_DAYS) continue;
    candidates.push({ letter, ref: letter.audioCapsuleRef, maturityDays });
  }

  candidates.sort((a, b) => a.letter.deliverAt.localeCompare(b.letter.deliverAt));
  const hit = candidates[0];
  if (hit === undefined) return null;

  const maturityTier: CapsuleMaturityTier =
    hit.maturityDays >= SIX_MONTH_MATURITY_DAYS ? 'six_month' : 'thirty_day';
  return {
    letterId: hit.letter.id,
    writtenAt: hit.letter.writtenAt,
    deliverAt: hit.letter.deliverAt,
    maturityDays: hit.maturityDays,
    maturityTier,
    audioCapsuleRef: hit.ref,
    consentPrompt: buildConsentPrompt(hit.letter.writtenAt, hit.ref, maturityTier, zone),
  };
}

/**
 * Checks whether a matured audio capsule can be offered to the verified solo
 * owner on this call (never plays audio before caller confirmation).
 */
export async function findOfferableTimeCapsule(
  port: AudioCapsulePort,
  req: {
    readonly userId: string;
    readonly snapshot: PlayfulGateSnapshot | null | undefined;
    readonly now?: Date;
    readonly zone?: string;
    readonly env?: Env;
  }
): Promise<CapsuleOfferResult> {
  if (!timeCapsulePlaybackEnabled(req.env ?? process.env)) {
    return { eligible: false, reason: 'disabled', capsule: null };
  }
  if (!quirksAllowed(req.snapshot, { requireSoloOwner: true })) {
    return { eligible: false, reason: 'gate_blocked', capsule: null };
  }
  try {
    const sealed = await port.listSealed(req.userId);
    const capsule = findDueAudioCapsule(sealed, req.now ?? new Date(), req.zone ?? 'UTC');
    if (!capsule) return { eligible: false, reason: 'no_due_capsule', capsule: null };
    return { eligible: true, reason: 'ok', capsule };
  } catch {
    log.warn({ stage: 'list_sealed' }, 'TIME_CAPSULE_PORT_ERROR');
    return { eligible: false, reason: 'port_error', capsule: null };
  }
}

/**
 * Plays a due, matured Own-Voice Time Capsule on `DirectClipTrack` only after
 * explicit caller confirmation (`callerConfirmed === true`) and full
 * fail-closed gating (`quirksAllowed` + `solo_verified_owner`).
 */
export async function playDueTimeCapsule(
  port: AudioCapsulePort,
  track: CapsuleTrack,
  req: {
    readonly userId: string;
    readonly snapshot: PlayfulGateSnapshot | null | undefined;
    readonly callerConfirmed: boolean;
    readonly now?: Date;
    readonly zone?: string;
    readonly env?: Env;
  }
): Promise<CapsulePlaybackResult> {
  if (!timeCapsulePlaybackEnabled(req.env ?? process.env)) {
    return { played: false, reason: 'disabled', capsule: null };
  }
  if (!quirksAllowed(req.snapshot, { requireSoloOwner: true })) {
    return { played: false, reason: 'gate_blocked', capsule: null };
  }
  if (req.callerConfirmed !== true) {
    return { played: false, reason: 'consent_required', capsule: null };
  }

  const now = req.now ?? new Date();
  let capsule: DueAudioCapsule | null;
  try {
    const sealed = await port.listSealed(req.userId);
    capsule = findDueAudioCapsule(sealed, now, req.zone ?? 'UTC');
  } catch {
    log.warn({ stage: 'list_sealed' }, 'TIME_CAPSULE_PORT_ERROR');
    return { played: false, reason: 'port_error', capsule: null };
  }
  if (!capsule) return { played: false, reason: 'no_due_capsule', capsule: null };

  let pcm: ArrayBuffer | null;
  try {
    pcm = await port.fetchCapsulePcm(req.userId, capsule.audioCapsuleRef);
  } catch {
    log.warn({ stage: 'fetch_pcm', maturityTier: capsule.maturityTier }, 'TIME_CAPSULE_PORT_ERROR');
    return { played: false, reason: 'port_error', capsule };
  }
  if (!pcm || pcm.byteLength === 0) {
    return { played: false, reason: 'audio_unavailable', capsule };
  }

  const label = `time-capsule:${capsule.audioCapsuleRef.capsuleId}`;
  if (!track.play(pcm, CAPSULE_PLAYBACK_VOLUME, label)) {
    return { played: false, reason: 'track_busy', capsule };
  }

  try {
    await port.markDelivered(req.userId, capsule.letterId, now.toISOString());
  } catch {
    log.warn(
      { stage: 'mark_delivered', maturityTier: capsule.maturityTier },
      'TIME_CAPSULE_DELIVERY_MARK_FAILED'
    );
  }

  log.info(
    {
      capsuleId: capsule.audioCapsuleRef.capsuleId,
      maturityTier: capsule.maturityTier,
      maturityDays: capsule.maturityDays,
      durationSec: capsule.audioCapsuleRef.durationSec,
    },
    'TIME_CAPSULE_PLAYED'
  );
  return { played: true, reason: 'ok', capsule };
}
