/**
 * Who is calling on the phone, read from the SIP participant.
 *
 * Phone callers join as SIP participants. LiveKit puts the caller number in
 * `sip.phoneNumber` and, on a trunk that maps all headers, each SIP header in
 * `sip.h.<name>`. Twilio sends `X-Twilio-VerStat` with the STIR/SHAKEN
 * attestation of that number. The header can be forged while our trunks accept
 * any source, so a raw header is never trusted. The signed path: our Twilio
 * webhook mints a short-lived HMAC token (X-Ferni-Attest, mapped by the trunk
 * to `ferni.attest`), and its attestation counts only when the token verifies
 * against PHONE_ATTEST_SECRET for this caller's number. Caller recognition
 * (caller-recognition.ts) reads it.
 *
 * Header attributes sometimes land in a later attributes update rather than at
 * join, so the reader waits for updates instead of reading once.
 */
import { ParticipantKind } from '@livekit/rtc-node';
import { getLogger } from '../../utils/safe-logger.js';
import {
  PHONE_ATTEST_ATTRIBUTE,
  type PhoneAttestationResult,
  verifyPhoneAttestation,
} from '../../services/identity/phone-attestation.js';
import { maskPhone } from '../../utils/privacy/phone-mask.js';
import { notePhoneListener } from '../shared/performance/phone-voice-profile.js';
import { noteTtfwCaller } from '../shared/time-to-first-word-caller.js';

/** The caller's last two digits for logs; null when the trunk sent no number ("anonymous"). */
function maskedCaller(number: string | undefined): string | null {
  return /\d/.test(number ?? '') ? maskPhone(number, 2) : null;
}

export type SipAttestation = 'A' | 'B' | 'C' | 'failed' | 'none';

export interface SipCallerReading {
  isSip: boolean;
  /** Caller number with all but the last two digits hidden, or null. */
  phoneNumberMasked: string | null;
  attestation: SipAttestation;
  /**
   * Where `attestation` came from: 'signed' = our webhook's verified token,
   * 'header' = the raw (forgeable) X-Twilio-VerStat, 'none' = neither.
   */
  attestationSource: 'signed' | 'header' | 'none';
  /** The signed token's check: unsigned (none sent) | signed | invalid. */
  signedStatus: PhoneAttestationResult['status'];
  /** Why the token was refused, when signedStatus is 'invalid'. */
  signedReason?: string;
  /** Attribute names only — never their values. */
  attributeKeys: string[];
  waitedMs: number;
}

export interface SipParticipantLike {
  kind?: ParticipantKind;
  identity?: string;
  attributes?: Record<string, string>;
}

type AttributesChangedListener = (
  changed: Record<string, string>,
  participant: SipParticipantLike
) => void;

/** The room's attribute-update events (a LiveKit Room satisfies this). */
export interface AttributeUpdates {
  on: (event: 'participantAttributesChanged', listener: AttributesChangedListener) => unknown;
  off: (event: 'participantAttributesChanged', listener: AttributesChangedListener) => unknown;
}

const VERSTAT_KEYS = new Set(['sip.h.x-twilio-verstat', 'x-twilio-verstat']);
const ATTEST_KEYS = new Set([PHONE_ATTEST_ATTRIBUTE, 'sip.h.x-ferni-attest']);

function findAttribute(attributes: Record<string, string>, keys: Set<string>): string | undefined {
  for (const [key, value] of Object.entries(attributes)) {
    if (keys.has(key.toLowerCase())) return value;
  }
  return undefined;
}

const findVerStat = (attributes: Record<string, string>): string | undefined =>
  findAttribute(attributes, VERSTAT_KEYS);
const findAttest = (attributes: Record<string, string>): string | undefined =>
  findAttribute(attributes, ATTEST_KEYS);

/** Twilio's VerStat value as an attestation level. Missing or unknown is 'none'. */
export function parseVerStat(value: string | undefined): SipAttestation {
  const v = (value ?? '').trim().toLowerCase();
  if (v.startsWith('tn-validation-passed-a')) return 'A';
  if (v.startsWith('tn-validation-passed-b')) return 'B';
  if (v.startsWith('tn-validation-passed-c')) return 'C';
  if (v.startsWith('tn-validation-failed')) return 'failed';
  return 'none';
}

function hasSipAttributes(attributes: Record<string, string>): boolean {
  return Object.keys(attributes).some((k) => k.toLowerCase().startsWith('sip.'));
}

type Env = Record<string, string | undefined>;

function reading(
  participant: SipParticipantLike,
  attributes: Record<string, string>,
  waitedMs: number,
  env: Env
): SipCallerReading {
  const signed = verifyPhoneAttestation(findAttest(attributes), {
    secret: env.PHONE_ATTEST_SECRET,
    phoneNumber: attributes['sip.phoneNumber'],
  });
  const header = findVerStat(attributes);
  return {
    isSip: participant.kind === ParticipantKind.SIP || hasSipAttributes(attributes),
    phoneNumberMasked: maskedCaller(attributes['sip.phoneNumber']),
    attestation: parseVerStat(signed.status === 'signed' ? signed.claims.verstat : header),
    attestationSource:
      signed.status === 'signed' ? 'signed' : header !== undefined ? 'header' : 'none',
    signedStatus: signed.status,
    ...(signed.status === 'invalid' ? { signedReason: signed.reason } : {}),
    attributeKeys: Object.keys(attributes).sort(),
    waitedMs,
  };
}

/** Either identity header is enough to stop waiting for attribute updates. */
const hasIdentityHeader = (attributes: Record<string, string>): boolean =>
  findVerStat(attributes) !== undefined || findAttest(attributes) !== undefined;

/**
 * Read the caller's SIP identity, waiting up to `waitMs` for the VerStat header
 * to arrive in an attributes update. A participant that is not SIP returns at
 * once; a SIP caller without the header returns after `waitMs`.
 */
export async function readSipCaller(
  participant: SipParticipantLike,
  options: { updates?: AttributeUpdates; waitMs?: number; env?: Env } = {}
): Promise<SipCallerReading> {
  const { updates, waitMs = 1500, env = process.env } = options;
  const attributes = participant.attributes ?? {};
  if (participant.kind !== ParticipantKind.SIP && !hasSipAttributes(attributes)) {
    return reading(participant, { ...attributes }, 0, env);
  }
  const got = await collectAttributes(participant, hasIdentityHeader, updates, waitMs);
  return reading(participant, got.attributes, got.waitedMs, env);
}

/**
 * The attestation level of the signed token on this participant, verified
 * against PHONE_ATTEST_SECRET for exactly `e164`, or null. Waits up to
 * `waitMs` for the token to land in a later attributes update. The raw
 * X-Twilio-VerStat header is never read: a missing, malformed, expired,
 * forged or other-number token, or no secret, is null.
 */
export async function readSignedAttestation(
  participant: SipParticipantLike,
  e164: string,
  options: { updates?: AttributeUpdates; waitMs?: number; env?: Env } = {}
): Promise<SipAttestation | null> {
  const { updates, waitMs = 1500, env = process.env } = options;
  if (!env.PHONE_ATTEST_SECRET) {
    getLogger().warn({ signedReason: 'no-secret' }, 'CALLER_ATTESTATION');
    return null;
  }
  const hasToken = (a: Record<string, string>): boolean => findAttest(a) !== undefined;
  const { attributes, waitedMs } = await collectAttributes(participant, hasToken, updates, waitMs);
  const result = verifyPhoneAttestation(findAttest(attributes), {
    secret: env.PHONE_ATTEST_SECRET,
    phoneNumber: e164,
  });
  getLogger().info(
    {
      signedStatus: result.status,
      ...(result.status === 'invalid' ? { signedReason: result.reason } : {}),
      waitedMs,
    },
    'CALLER_ATTESTATION'
  );
  return result.status === 'signed' ? parseVerStat(result.claims.verstat) : null;
}

/**
 * The participant's attributes, folding in later attribute updates for up to
 * `waitMs` until `ready` holds. Returns at once when it already holds or
 * there are no updates to wait on.
 */
function collectAttributes(
  participant: SipParticipantLike,
  ready: (attributes: Record<string, string>) => boolean,
  updates: AttributeUpdates | undefined,
  waitMs: number
): Promise<{ attributes: Record<string, string>; waitedMs: number }> {
  const startedAt = Date.now();
  const attributes: Record<string, string> = { ...(participant.attributes ?? {}) };
  if (ready(attributes) || !updates || waitMs <= 0) {
    return Promise.resolve({ attributes, waitedMs: 0 });
  }
  return new Promise((resolve) => {
    const finish = (): void => {
      clearTimeout(timer);
      updates.off('participantAttributesChanged', onChanged);
      resolve({ attributes, waitedMs: Date.now() - startedAt });
    };
    const onChanged = (changed: Record<string, string>, who: SipParticipantLike): void => {
      const same =
        who === participant ||
        (who?.identity !== undefined && who.identity === participant.identity);
      if (!same) return;
      Object.assign(attributes, participant.attributes ?? {}, changed);
      if (ready(attributes)) finish();
    };
    const timer = setTimeout(finish, waitMs);
    updates.on('participantAttributesChanged', onChanged);
  });
}

/**
 * The caller joined: note whether Ferni's listener is on a phone (the
 * telephony audio profile, PHONE_VOICE_PROFILE) and tell the time-to-first-word
 * watch who the caller is (TTFW_METRIC).
 */
export function noteCallerJoined(input: {
  participant: SipParticipantLike;
  room: AttributeUpdates & object;
  sessionId: string;
}): void {
  notePhoneListener(input.sessionId, input.participant);
  noteTtfwCaller(input.room, input.sessionId, input.participant);
}
