/**
 * How this caller likes Ferni to talk, as multipliers on the odds the turn
 * shaper already draws (turn-shape.ts, turn-extras.ts). 1 is the global
 * behaviour; a profile can make replies shorter or longer and laughs,
 * opinions and fillers rarer or more common, within 0.5x..1.5x. It never
 * turns on anything a global flag has off: the multiply sits inside each
 * flag's own branch.
 *
 * Read from bogle_users/{uid}/style_profile/current once per call, lazily:
 * the first turn starts the read and gets the neutral profile, later turns
 * get the loaded one, so a call never waits on it. Off unless
 * STYLE_PROFILE=on. Nothing writes profiles yet; the learner (fed by the
 * per-turn outcome log) comes separately, so every profile is neutral until then.
 *
 * @module agents/personas/style-profile
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import {
  createNeutralInteractionPolicy,
  inspectInteractionPolicy,
  isLearnerWriteBlocked,
  resetInteractionPolicy,
  type AccountSafetyStatus,
  type InspectedPolicyView,
  type InteractionPolicyProfile,
} from '../../intelligence/adaptation/index.js';
import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { safeSet } from '../../utils/safe-firestore.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'style-profile' });

export const STYLE_PROFILE_SUBCOLLECTION = 'style_profile';
export const STYLE_PROFILE_DOC_ID = 'current';
export const ENDPOINTING_DOC_ID = 'endpointing';

export interface StyleProfile {
  /** Above 1 favours fuller replies, below 1 shorter ones. */
  replyLength: number;
  laugh: number;
  opinion: number;
  filler: number;
}

export const NEUTRAL_STYLE: Readonly<StyleProfile> = Object.freeze({
  replyLength: 1,
  laugh: 1,
  opinion: 1,
  filler: 1,
});

export const MIN_MULTIPLIER = 0.5;
export const MAX_MULTIPLIER = 1.5;

export function isStyleProfileOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.STYLE_PROFILE === 'on';
}

function clampMultiplier(x: unknown): number {
  if (typeof x !== 'number' || !Number.isFinite(x)) return 1;
  return Math.min(MAX_MULTIPLIER, Math.max(MIN_MULTIPLIER, x));
}

/** A stored profile, with anything missing or out of range made safe. */
export function toStyleProfile(raw: unknown): StyleProfile {
  const r = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    replyLength: clampMultiplier(r.replyLength),
    laugh: clampMultiplier(r.laugh),
    opinion: clampMultiplier(r.opinion),
    filler: clampMultiplier(r.filler),
  };
}

/** A base probability scaled by a multiplier, kept a probability. */
export function scaled(p: number, multiplier: number): number {
  return Math.min(1, Math.max(0, p * multiplier));
}

const SHORT_SHAPES = new Set(['react', 'one']);

/**
 * Shape odds leaning longer (bias above 1) or shorter (below 1), renormalised.
 * A move with a single shape (a lookup always answers) is unchanged.
 */
export function biasShapeOdds<S extends string>(
  odds: ReadonlyArray<readonly [S, number]>,
  lengthBias: number
): Array<[S, number]> {
  const weighted = odds.map(([shape, p]): [S, number] => [
    shape,
    SHORT_SHAPES.has(shape) ? p / lengthBias : p * lengthBias,
  ]);
  const total = weighted.reduce((sum, [, p]) => sum + p, 0);
  return total > 0 ? weighted.map(([shape, p]): [S, number] => [shape, p / total]) : [...weighted];
}

type Loaded = { profile: StyleProfile } | { loading: Promise<void> };
const perSession = new WeakMap<object, Loaded>();

async function load(userId: string): Promise<StyleProfile> {
  const db = getFirestoreDb();
  if (!db) return NEUTRAL_STYLE;
  const doc = await db
    .collection('bogle_users')
    .doc(userId)
    .collection('style_profile')
    .doc('current')
    .get();
  return doc.exists ? toStyleProfile(doc.data()) : NEUTRAL_STYLE;
}

/**
 * This call's style profile. Neutral when the flag is off, there is no
 * caller id, or the read hasn't finished (or failed).
 */
export function getStyleProfile(
  session: object,
  env: Record<string, string | undefined> = process.env
): StyleProfile {
  if (!isStyleProfileOn(env)) return NEUTRAL_STYLE;
  const known = perSession.get(session);
  if (known && 'profile' in known) return known.profile;
  if (known) return NEUTRAL_STYLE;
  const userId = (session as { userData?: { userId?: unknown } }).userData?.userId;
  if (typeof userId !== 'string' || !userId) return NEUTRAL_STYLE;
  const loading = load(userId)
    .then((profile) => {
      perSession.set(session, { profile });
      log.info({ ...profile }, 'STYLE_PROFILE applied');
    })
    .catch((error: unknown) => {
      perSession.set(session, { profile: NEUTRAL_STYLE });
      log.warn({ error: String(error) }, 'Style profile not loaded; using neutral');
    });
  perSession.set(session, { loading });
  return NEUTRAL_STYLE;
}

export function isStyleProfileLearnerOn(
  env: Record<string, string | undefined> = process.env
): boolean {
  return flagOn('STYLE_PROFILE_LEARNER', env);
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function isFutureIso(value: unknown, nowMs: number): boolean {
  if (typeof value !== 'string' || !value) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > nowMs;
}

/**
 * Reads caller minor-hold and active-crisis state fail-closed.
 * Any unreadable Firestore handle or error returns `guardReadable: false`.
 */
export async function readCallerSafetyStatus(
  userId: string,
  firestore?: FirebaseFirestore.Firestore | null,
  nowMs = Date.now()
): Promise<AccountSafetyStatus> {
  const db = firestore ?? getFirestoreDb();
  if (!db || !userId) {
    return { minorHeld: false, activeCrisis: false, guardReadable: false };
  }
  try {
    const [holdSnap, userSnap] = await Promise.all([
      db.collection('minor_care_holds').doc(userId).get(),
      db.collection('bogle_users').doc(userId).get(),
    ]);
    const holdData = holdSnap.exists ? asRecord(holdSnap.data()) : {};
    const userData = userSnap.exists ? asRecord(userSnap.data()) : {};
    const safetyHold = asRecord(userData.safetyHold);

    const minorHeld =
      (holdSnap.exists &&
        (holdData.active === true ||
          isFutureIso(holdData.heldUntil, nowMs) ||
          holdData.heldUntil === '1')) ||
      userData.minorHeld === true ||
      userData.isMinorHeld === true;

    const activeCrisis =
      userData.activeCrisis === true ||
      userData.crisisActive === true ||
      userData.crisisStatus === 'active' ||
      safetyHold.active === true;

    return { minorHeld, activeCrisis, guardReadable: true };
  } catch (error: unknown) {
    log.warn({ error: String(error) }, 'Safety status unreadable; failing closed');
    return { minorHeld: false, activeCrisis: false, guardReadable: false };
  }
}

export interface StyleProfileWriteOptions {
  readonly firestore?: FirebaseFirestore.Firestore | null;
  readonly env?: Record<string, string | undefined>;
  readonly safety?: AccountSafetyStatus;
  readonly writeEndpointing?: boolean;
}

export interface StyleProfileWriteResult {
  readonly wrote: boolean;
  readonly reason: string;
}

/**
 * Closes the writer gap for `bogle_users/{uid}/style_profile/current`.
 * No-ops when STYLE_PROFILE_LEARNER is off and fails closed on minorHeld/crisis/unreadable guards.
 */
export async function writeStyleProfile(
  userId: string,
  profile: InteractionPolicyProfile,
  options: StyleProfileWriteOptions = {}
): Promise<StyleProfileWriteResult> {
  const env = options.env ?? process.env;
  if (!isStyleProfileLearnerOn(env)) {
    return { wrote: false, reason: 'flag_off' };
  }
  const db = options.firestore ?? getFirestoreDb();
  if (!db || !userId) {
    return { wrote: false, reason: 'firestore_unavailable' };
  }
  const safety = options.safety ?? (await readCallerSafetyStatus(userId, db));
  const block = isLearnerWriteBlocked(safety);
  if (block.blocked) {
    log.warn({ reason: block.reason }, 'Refused style_profile write (fail-closed)');
    return { wrote: false, reason: block.reason ?? 'blocked' };
  }

  const col = db.collection('bogle_users').doc(userId).collection(STYLE_PROFILE_SUBCOLLECTION);
  await safeSet(col.doc(STYLE_PROFILE_DOC_ID), { ...profile }, { merge: true });
  if (options.writeEndpointing) {
    await safeSet(col.doc(ENDPOINTING_DOC_ID), { ...profile.endpointing }, { merge: true });
  }
  log.info(
    {
      callsObserved: profile.callsObserved,
      converged: profile.converged,
      writeEndpointing: Boolean(options.writeEndpointing),
    },
    'Persisted learned style_profile'
  );
  return { wrote: true, reason: 'updated' };
}

/** Reads and parses the stored InteractionPolicyProfile (returns null if missing or legacy). */
export async function readInteractionPolicyProfile(
  userId: string,
  firestore?: FirebaseFirestore.Firestore | null
): Promise<InteractionPolicyProfile | null> {
  const db = firestore ?? getFirestoreDb();
  if (!db || !userId) return null;
  const snap = await db
    .collection('bogle_users')
    .doc(userId)
    .collection(STYLE_PROFILE_SUBCOLLECTION)
    .doc(STYLE_PROFILE_DOC_ID)
    .get();
  if (!snap.exists) return null;
  const raw = asRecord(snap.data());
  if (raw.v !== 2 || typeof raw.dimensions !== 'object' || raw.dimensions === null) return null;
  const base = createNeutralInteractionPolicy();
  const dims = asRecord(raw.dimensions);
  const unc = asRecord(raw.uncertainty);
  const circ = asRecord(raw.circadianOutreachWindow);
  return {
    ...base,
    ...toStyleProfile(raw),
    dimensions: {
      directness:
        typeof dims.directness === 'number' ? dims.directness : base.dimensions.directness,
      challenge_tolerance:
        typeof dims.challenge_tolerance === 'number'
          ? dims.challenge_tolerance
          : base.dimensions.challenge_tolerance,
      utterance_brevity:
        typeof dims.utterance_brevity === 'number'
          ? dims.utterance_brevity
          : base.dimensions.utterance_brevity,
      socratic_vs_directive:
        typeof dims.socratic_vs_directive === 'number'
          ? dims.socratic_vs_directive
          : base.dimensions.socratic_vs_directive,
      humor_density:
        typeof dims.humor_density === 'number' ? dims.humor_density : base.dimensions.humor_density,
    },
    uncertainty: {
      directness: typeof unc.directness === 'number' ? unc.directness : base.uncertainty.directness,
      challenge_tolerance:
        typeof unc.challenge_tolerance === 'number'
          ? unc.challenge_tolerance
          : base.uncertainty.challenge_tolerance,
      utterance_brevity:
        typeof unc.utterance_brevity === 'number'
          ? unc.utterance_brevity
          : base.uncertainty.utterance_brevity,
      socratic_vs_directive:
        typeof unc.socratic_vs_directive === 'number'
          ? unc.socratic_vs_directive
          : base.uncertainty.socratic_vs_directive,
      humor_density:
        typeof unc.humor_density === 'number' ? unc.humor_density : base.uncertainty.humor_density,
    },
    circadianOutreachWindow: {
      startHour:
        typeof circ.startHour === 'number'
          ? circ.startHour
          : base.circadianOutreachWindow.startHour,
      endHour:
        typeof circ.endHour === 'number' ? circ.endHour : base.circadianOutreachWindow.endHour,
      confidence:
        typeof circ.confidence === 'number'
          ? circ.confidence
          : base.circadianOutreachWindow.confidence,
    },
    endpointing:
      typeof raw.endpointing === 'object' && raw.endpointing !== null
        ? { ...base.endpointing, ...asRecord(raw.endpointing) }
        : base.endpointing,
    callsObserved: typeof raw.callsObserved === 'number' ? raw.callsObserved : 0,
    lastRewardScore: typeof raw.lastRewardScore === 'number' ? raw.lastRewardScore : 0,
    lastDrift: typeof raw.lastDrift === 'number' ? raw.lastDrift : 0,
    converged: raw.converged === true,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

/** 100% caller-inspectable view of their learned style profile. */
export async function inspectCallerStyleProfile(
  userId: string,
  firestore?: FirebaseFirestore.Firestore | null
): Promise<InspectedPolicyView> {
  const existing = await readInteractionPolicyProfile(userId, firestore);
  return inspectInteractionPolicy(existing ?? createNeutralInteractionPolicy());
}

/** Instant caller-triggered reset back to neutral style and endpointing defaults. */
export async function resetCallerStyleProfile(
  userId: string,
  firestore?: FirebaseFirestore.Firestore | null,
  nowIso = new Date().toISOString()
): Promise<InteractionPolicyProfile> {
  const reset = resetInteractionPolicy(nowIso);
  const db = firestore ?? getFirestoreDb();
  if (db && userId) {
    const col = db.collection('bogle_users').doc(userId).collection(STYLE_PROFILE_SUBCOLLECTION);
    await safeSet(col.doc(STYLE_PROFILE_DOC_ID), { ...reset });
    await safeSet(col.doc(ENDPOINTING_DOC_ID), { ...reset.endpointing });
    log.info({ reset: true }, 'Reset persisted caller style_profile to neutral');
  }
  return reset;
}

export interface StyleProfilePatch {
  replyLength?: number;
  laugh?: number;
  opinion?: number;
  filler?: number;
  source?: 'nightly_dream' | 'wave11_learner';
  updatedAtIso?: string;
}

export type StyleProfileUpdateHook = (
  userId: string,
  merged: StyleProfile,
  patch: StyleProfilePatch
) => Promise<void>;

export interface StyleProfileHookResult {
  applied: boolean;
  reason?: 'flag_off' | 'minor_held' | 'active_crisis' | 'guard_unreadable' | 'no_store';
  profile?: StyleProfile;
}

/** Merge a nightly/learner patch into a base style profile, clamped to [0.5, 1.5]. */
function mergeStyleProfilePatch(
  base: Readonly<StyleProfile>,
  patch: StyleProfilePatch
): StyleProfile {
  return {
    replyLength:
      patch.replyLength !== undefined ? clampMultiplier(patch.replyLength) : base.replyLength,
    laugh: patch.laugh !== undefined ? clampMultiplier(patch.laugh) : base.laugh,
    opinion: patch.opinion !== undefined ? clampMultiplier(patch.opinion) : base.opinion,
    filler: patch.filler !== undefined ? clampMultiplier(patch.filler) : base.filler,
  };
}

/**
 * Wire 4 (ONTOLOGY_COMPOUNDING_WIRES=on): Nightly Dream -> style_profile update
 * hook ready for Wave 11 delayed-outcome learner. Returns a no-op when the flag is
 * off. Fails closed through the same guard as writeStyleProfile: no write for a
 * minor-held account, an active crisis, or a safety status it cannot read.
 */
export async function applyNightlyStyleProfileHook(
  userId: string,
  patch: StyleProfilePatch,
  opts: {
    minorHeld?: boolean;
    /** Caller safety status; read from Firestore (fail closed) when absent. */
    safety?: AccountSafetyStatus;
    baseProfile?: Readonly<StyleProfile>;
    hook?: StyleProfileUpdateHook;
  } = {},
  env: Env = process.env
): Promise<StyleProfileHookResult> {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env)) {
    return { applied: false, reason: 'flag_off' };
  }
  if (opts.minorHeld) {
    log.info({ event: 'STYLE_PROFILE_HOOK_SKIPPED', reason: 'minor_held' }, 'Style hook skipped');
    return { applied: false, reason: 'minor_held' };
  }
  const block = isLearnerWriteBlocked(opts.safety ?? (await readCallerSafetyStatus(userId)));
  if (block.blocked) {
    const reason = block.reason ?? 'guard_unreadable';
    log.info({ event: 'STYLE_PROFILE_HOOK_SKIPPED', reason }, 'Style hook skipped');
    return { applied: false, reason };
  }

  const current = opts.baseProfile ?? (await load(userId));
  const merged = mergeStyleProfilePatch(current, patch);

  if (opts.hook) {
    await opts.hook(userId, merged, patch);
  } else {
    const db = getFirestoreDb();
    if (!db) return { applied: false, reason: 'no_store' };
    const ref = db.collection('bogle_users').doc(userId).collection('style_profile').doc('current');
    await safeSet(
      ref,
      {
        ...merged,
        source: patch.source ?? 'nightly_dream',
        updatedAt: patch.updatedAtIso ?? new Date().toISOString(),
      },
      { merge: true }
    );
  }

  log.info(
    {
      event: 'STYLE_PROFILE_HOOK_APPLIED',
      source: patch.source ?? 'nightly_dream',
      ...merged,
    },
    'Nightly style profile hook applied'
  );

  return { applied: true, profile: merged };
}
