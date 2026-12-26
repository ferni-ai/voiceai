/** Single-Mic Multi-Speaker Voiceprint Attribution & Enrollment (`VOICEPRINT_ROOM_ATTRIBUTION`). */

import { setImmediate } from 'node:timers';
import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import {
  compareSpeakerEmbeddings,
  extractSpeakerEmbedding,
  type SpeakerEmbedding,
} from '../../services/voice-memory-enhanced.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { checkSpeakerModelConfig } from '../../services/voice/speaker-embedding-worker.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { identifyHouseholdSpeaker } from '../../services/voice/voice-household.js';
import { registerRoomVoiceprintEnroller } from '../../tools/registry/index.js';
import { agentAudible } from '../../utils/playing-through.js';
import { createLogger } from '../../utils/safe-logger.js';
import { setSessionActiveSpeakerCue } from './frontier-voice-runtime.js';
import {
  formatRoomSpeakerCue,
  readRingWindow,
  overlapStepDue,
  stepThrottledOverlap,
  tryCreateNativeMultiSpeakerTracker,
  tryCreateNativeMultiSpeakerTrackerAsync,
  type MultiSpeakerOverlapTracker,
  type OverlapStepResult,
} from './multi-speaker-overlap-bridge.js';
import { loadPersistedHouseholdGallery, persistEnrolledVoiceprint } from './voiceprint-sync.js';

const log = createLogger({ module: 'RoomVoiceprintTracker' });
const SAMPLE_RATE = 16_000;
const RING_SAMPLES = SAMPLE_RATE * 4;
const MIN_EMBED_SAMPLES = SAMPLE_RATE;
const GALLERY_MATCH_THRESHOLD = 0.65;
const IDENTIFY_COOLDOWN_MS = 2500;
/** Ferni's echo can trail his playout on the mic; keep that tail out too. */
const AGENT_TAIL_MS = 300;
/** Steps in a row that must hear a second voice before the room cue is set. */
const ROOM_CUE_CONFIRM_STEPS = 2;
/** Unvoiced audio this long ends a voice segment: whoever speaks next is a new voice. */
const SEGMENT_GAP_MS = 300;
const UNRECOGNIZED_GUEST = {
  label: 'Guest',
  isOwner: false,
  confidence: 0.7,
  source: 'unrecognized_guest',
} as const;

interface EnrolledVoiceprint {
  readonly name: string;
  readonly relationship?: string;
  readonly embedding: SpeakerEmbedding;
  readonly isOwner: boolean;
}

interface ActiveRoomSpeaker {
  readonly label: string;
  readonly isOwner: boolean;
  readonly confidence: number;
  readonly source: 'owner_verified' | 'gallery_match' | 'household_match' | 'unrecognized_guest';
}

interface TrackerState {
  readonly sessionId: string;
  readonly userId?: string;
  readonly ring: Float32Array;
  writePos: number;
  filled: number;
  /** Samples ever written to the ring; with segmentStart, how much audio the current voice has. */
  written: number;
  segmentStart: number;
  /** Bumped when a new voice segment starts; a match from an older segment is not this voice's. */
  segmentId: number;
  /** Segment in which activeSpeaker was set. */
  speakerSegmentId: number;
  unvoicedMs: number;
  readonly gallery: EnrolledVoiceprint[];
  overlapTracker: MultiSpeakerOverlapTracker | null;
  activeSpeaker: ActiveRoomSpeaker | null;
  secondaryStreakMs: number;
  primaryStreakMs: number;
  lastIdentifyAt: number;
  lastOverlapAt: number;
  lastLoggedSpeakerCount: number;
  identifying: boolean;
  agentHeardAt: number;
  stepPending: boolean;
  roomCueStreak: number;
  roomCueShown: boolean;
}

const trackersBySessionId = new Map<string, TrackerState>();
const sessionIdBySessionObj = new WeakMap<object, string>();

const readRecentAudio = (state: TrackerState, maxSamples = RING_SAMPLES): Float32Array =>
  readRingWindow(state.ring, state.writePos, state.filled, maxSamples);

function showSpeakerCue(state: TrackerState): void {
  const speaker = state.activeSpeaker;
  setSessionActiveSpeakerCue(state.sessionId, speaker ? formatRoomSpeakerCue(speaker) : null);
}

/** Attribute the current segment's voice to `speaker`. */
function updateSpeakerCue(state: TrackerState, speaker: ActiveRoomSpeaker | null): void {
  state.activeSpeaker = speaker;
  state.speakerSegmentId = state.segmentId;
  showSpeakerCue(state);
}

/** A new voice segment starts at ring position `at`: only audio from there is this voice's. */
function startSegment(state: TrackerState, at: number): void {
  state.segmentStart = at;
  state.segmentId += 1;
}

/** Install a single-mic voiceprint tracker for a live call. Returns detach or null when off. */
export function installRoomVoiceprintTracker(
  session: object,
  sessionId: string,
  userId?: string,
  env: Env = process.env,
  overlapTracker?: MultiSpeakerOverlapTracker | null
): (() => void) | null {
  if (!flagOn('VOICEPRINT_ROOM_ATTRIBUTION', env)) return null;
  const initialOverlapTracker =
    overlapTracker !== undefined
      ? overlapTracker
      : tryCreateNativeMultiSpeakerTracker(undefined, env);
  const state: TrackerState = {
    sessionId,
    userId,
    ring: new Float32Array(RING_SAMPLES),
    writePos: 0,
    filled: 0,
    written: 0,
    segmentStart: 0,
    segmentId: 0,
    speakerSegmentId: 0,
    unvoicedMs: 0,
    gallery: [],
    overlapTracker: initialOverlapTracker,
    activeSpeaker: null,
    secondaryStreakMs: 0,
    primaryStreakMs: 0,
    lastIdentifyAt: -Infinity,
    lastOverlapAt: -Infinity,
    lastLoggedSpeakerCount: 0,
    identifying: false,
    agentHeardAt: -Infinity,
    stepPending: false,
    roomCueStreak: 0,
    roomCueShown: false,
  };
  trackersBySessionId.set(sessionId, state);
  sessionIdBySessionObj.set(session, sessionId);
  if (
    overlapTracker === undefined &&
    state.overlapTracker === null &&
    checkSpeakerModelConfig(env) === null
  ) {
    void tryCreateNativeMultiSpeakerTrackerAsync(env).then((resolved) => {
      if (!resolved) return;
      if (trackersBySessionId.get(sessionId) !== state) {
        resolved.reset();
        return;
      }
      state.overlapTracker = resolved;
    });
  }
  if (userId) {
    void loadPersistedHouseholdGallery(userId).then((saved) => {
      for (const e of saved) {
        if (!state.gallery.some((g) => g.name.toLowerCase() === e.name.toLowerCase()))
          state.gallery.push(e);
      }
    });
  }
  const unregisterPort = registerRoomVoiceprintEnroller(sessionId, async (p) =>
    enrollLiveRoomVoiceprint(sessionId, p)
  );
  return () => {
    unregisterPort();
    state.overlapTracker?.reset();
    if (trackersBySessionId.get(sessionId) === state) trackersBySessionId.delete(sessionId);
    setSessionActiveSpeakerCue(sessionId, null);
  };
}
export function isVoiceprintNonOwnerActive(sessionId: string): boolean {
  const active = trackersBySessionId.get(sessionId)?.activeSpeaker;
  return Boolean(active && !active.isOwner);
}
export function getActiveRoomSpeaker(sessionId: string): ActiveRoomSpeaker | null {
  return trackersBySessionId.get(sessionId)?.activeSpeaker ?? null;
}

async function matchGallerySpeaker(
  state: TrackerState,
  audio: Float32Array
): Promise<ActiveRoomSpeaker | null> {
  if (state.gallery.length === 0) return null;
  const embedding = await extractSpeakerEmbedding(audio);
  if (!embedding) return null;
  let best: { entry: EnrolledVoiceprint; score: number } | null = null;
  for (const entry of state.gallery) {
    // eslint-disable-next-line no-await-in-loop -- small in-memory gallery (<= 12 members)
    const score = await compareSpeakerEmbeddings(embedding, entry.embedding);
    if (!best || score > best.score) best = { entry, score };
  }
  if (!best || best.score < GALLERY_MATCH_THRESHOLD) return null;
  const { name: label, isOwner } = best.entry;
  return {
    label,
    isOwner,
    confidence: best.score,
    source: isOwner ? 'owner_verified' : 'gallery_match',
  };
}

async function matchHouseholdSpeaker(
  state: TrackerState,
  audio: Float32Array
): Promise<ActiveRoomSpeaker | null> {
  if (!state.userId) return null;
  const hh = await identifyHouseholdSpeaker(state.userId, audio).catch(() => null);
  if (!hh?.identified || !hh.member?.displayName) return null;
  const isOwner = hh.member.userId === state.userId;
  return {
    label: hh.member.displayName,
    isOwner,
    confidence: hh.confidence,
    source: isOwner ? 'owner_verified' : 'household_match',
  };
}

/** Match only the current voice's own audio (`samples` since it started), never older audio. */
async function identifyCurrentSpeaker(state: TrackerState, samples: number): Promise<void> {
  if (state.identifying || samples < MIN_EMBED_SAMPLES) return;
  state.identifying = true;
  const { segmentId } = state;
  try {
    const audio = readRecentAudio(state, Math.min(samples, SAMPLE_RATE * 3));
    const matched =
      (await matchGallerySpeaker(state, audio)) ?? (await matchHouseholdSpeaker(state, audio));
    // A new voice started while this match ran: the result describes the old one.
    if (state.segmentId !== segmentId) return;
    if (matched) {
      updateSpeakerCue(state, matched);
      log.info(
        { sessionId: state.sessionId, speaker: matched.label, confidence: matched.confidence },
        matched.source === 'household_match'
          ? 'VOICEPRINT_HOUSEHOLD_MATCH'
          : 'VOICEPRINT_ROOM_MATCH'
      );
      return;
    }
    updateSpeakerCue(state, UNRECOGNIZED_GUEST);
  } finally {
    state.identifying = false;
  }
}

function updateSpeakerStreaks(
  state: TrackerState,
  secondary: boolean,
  ms: number,
  nowMs: number,
  /** Ring position where this frame's audio starts: the voice's first sample if it is new. */
  frameStart: number
): void {
  if (secondary) {
    if (state.secondaryStreakMs === 0) startSegment(state, frameStart);
    state.secondaryStreakMs += ms;
    state.primaryStreakMs = 0;
    // This voice is not the owner until its own audio matches: an owner match from an earlier
    // segment does not carry over, from its first frame and while the next match waits.
    const ownerFromEarlier =
      state.activeSpeaker?.isOwner === true && state.speakerSegmentId !== state.segmentId;
    if (ownerFromEarlier) updateSpeakerCue(state, UNRECOGNIZED_GUEST);
    if (state.secondaryStreakMs < 500) return;
    if (!state.activeSpeaker) updateSpeakerCue(state, UNRECOGNIZED_GUEST);
    const fresh = Math.min(state.written - state.segmentStart, state.filled);
    if (fresh < MIN_EMBED_SAMPLES) return;
    if (nowMs - state.lastIdentifyAt >= IDENTIFY_COOLDOWN_MS) {
      state.lastIdentifyAt = nowMs;
      void identifyCurrentSpeaker(state, fresh);
    }
    return;
  }
  state.primaryStreakMs += ms;
  state.secondaryStreakMs = 0;
  if (state.primaryStreakMs >= 700 && state.activeSpeaker && !state.activeSpeaker.isOwner) {
    updateSpeakerCue(state, {
      label: 'Owner',
      isOwner: true,
      confidence: 0.9,
      source: 'owner_verified',
    });
  }
}

function pushResampledToRing(state: TrackerState, pcm16: Int16Array, sampleRate?: number): void {
  const sr = typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : SAMPLE_RATE;
  if (sr === SAMPLE_RATE) {
    for (const sample of pcm16) {
      state.ring[state.writePos] = sample / 32768;
      state.writePos = (state.writePos + 1) % RING_SAMPLES;
    }
    state.filled = Math.min(RING_SAMPLES, state.filled + pcm16.length);
    state.written += pcm16.length;
    return;
  }
  const ratio = sr / SAMPLE_RATE;
  const outLen = Math.max(1, Math.round(pcm16.length / ratio));
  for (let i = 0; i < outLen; i++) {
    const src = i * ratio;
    const idx = Math.min(pcm16.length - 1, Math.floor(src));
    const next = Math.min(pcm16.length - 1, idx + 1);
    const frac = src - idx;
    const val = ((pcm16[idx] ?? 0) * (1 - frac) + (pcm16[next] ?? 0) * frac) / 32768;
    state.ring[state.writePos] = val;
    state.writePos = (state.writePos + 1) % RING_SAMPLES;
  }
  state.filled = Math.min(RING_SAMPLES, state.filled + outLen);
  state.written += outLen;
}

function applyOverlapStep(state: TrackerState, overlap: OverlapStepResult): void {
  const prevCount = state.lastLoggedSpeakerCount;
  state.lastLoggedSpeakerCount = overlap.frame.speakerCount;
  if (!overlap.secondSpeakerDetected) {
    state.roomCueStreak = 0;
    // One voice again: drop the room cue and fall back to the speaker attribution, if any.
    if (state.roomCueShown) {
      state.roomCueShown = false;
      showSpeakerCue(state);
    }
    return;
  }
  if (overlap.frame.speakerCount !== prevCount) {
    log.info({ sessionId: state.sessionId, ...overlap.frame }, 'MULTI_SPEAKER_ROOM_CHANGE');
  }
  state.roomCueStreak += 1;
  // One window that splits a lone caller into two clusters is not a second person.
  if (overlap.roomCue && state.roomCueStreak >= ROOM_CUE_CONFIRM_STEPS) {
    state.roomCueShown = true;
    setSessionActiveSpeakerCue(state.sessionId, overlap.roomCue);
  }
}

/** One diarizer step, run after the mic frame has moved on and skipped once Ferni speaks again. */
function runOverlapStep(state: TrackerState, frameDurationMs: number, nowMs: number): void {
  state.stepPending = false;
  if (trackersBySessionId.get(state.sessionId) !== state || state.agentHeardAt > nowMs) return;
  let overlap: OverlapStepResult | null;
  try {
    overlap = stepThrottledOverlap(
      state.overlapTracker,
      () => readRecentAudio(state, SAMPLE_RATE),
      nowMs,
      state
    );
  } catch (error) {
    const errorName = error instanceof Error ? error.name : typeof error;
    log.warn({ sessionId: state.sessionId, errorName }, 'MULTI_SPEAKER_STEP_FAILED');
    return;
  }
  if (!overlap) return;
  applyOverlapStep(state, overlap);
  if (overlap.secondSpeakerDetected) {
    updateSpeakerStreaks(state, true, frameDurationMs, nowMs, state.written);
  }
}

/** Feed one echo-cleaned PCM frame (auto-resampled to 16 kHz) + Rust verifier verdict into the room voiceprint tracker. */
export function feedRoomVoiceprintFrame(
  session: object,
  pcm16: Int16Array,
  opts: {
    readonly isSecondarySpeaker: boolean;
    readonly hasVoiceActivity: boolean;
    readonly frameDurationMs: number;
    readonly sampleRate?: number;
    readonly nowMs: number;
    /** The plane judged this frame to be Ferni's echo, not double-talk. */
    readonly echoSuppressed?: boolean;
  }
): void {
  const sid = sessionIdBySessionObj.get(session);
  const state = sid ? trackersBySessionId.get(sid) : undefined;
  if (!sid || !state || pcm16.length === 0) return;
  // Ferni's own voice (and its echo tail) is never a room speaker: it stays out of the ring
  // and the diarizer, and only audio after it can be matched to a voiceprint.
  if (agentAudible(session as { agentState?: string })) {
    state.agentHeardAt = opts.nowMs;
    startSegment(state, state.written);
  }
  if (opts.nowMs - state.agentHeardAt < AGENT_TAIL_MS) {
    // A second voice the plane did not take for his echo still counts toward non-owner
    // (never toward owner) while he is audible.
    if (opts.hasVoiceActivity && opts.isSecondarySpeaker && opts.echoSuppressed !== true) {
      updateSpeakerStreaks(state, true, opts.frameDurationMs, opts.nowMs, state.written);
    }
    return;
  }
  const frameStart = state.written;
  pushResampledToRing(state, pcm16, opts.sampleRate);
  if (!opts.hasVoiceActivity) {
    state.unvoicedMs += opts.frameDurationMs;
    if (state.unvoicedMs >= SEGMENT_GAP_MS) {
      // A pause long enough to change speakers: the next voice starts its own segment. The
      // second-voice count runs on across pauses (only the main voice clears it), so a guest
      // who talks in short phrases still adds up to a non-owner.
      state.primaryStreakMs = 0;
      startSegment(state, state.written);
    }
    return;
  }
  state.unvoicedMs = 0;
  if (
    !state.stepPending &&
    state.filled >= MIN_EMBED_SAMPLES &&
    overlapStepDue(state.overlapTracker, opts.nowMs, state)
  ) {
    // processWindow is a synchronous native call: never run it inside the mic frame callback.
    state.stepPending = true;
    const { frameDurationMs, nowMs } = opts;
    setImmediate(() => runOverlapStep(state, frameDurationMs, nowMs));
  }
  updateSpeakerStreaks(
    state,
    opts.isSecondarySpeaker,
    opts.frameDurationMs,
    opts.nowMs,
    frameStart
  );
}

/** Enroll a named room speaker's voiceprint from the active call's recent audio. */
async function enrollLiveRoomVoiceprint(
  sessionId: string,
  params: { readonly name: string; readonly relationship?: string; readonly isOwner?: boolean }
): Promise<{ readonly enrolled: boolean; readonly method?: string; readonly reason?: string }> {
  const state = trackersBySessionId.get(sessionId);
  if (!state) return { enrolled: false, reason: 'voiceprint_tracking_inactive' };
  if (state.filled < MIN_EMBED_SAMPLES) return { enrolled: false, reason: 'not_enough_audio' };
  const enrollAudio = readRecentAudio(state, SAMPLE_RATE * 4);
  const embedding = await extractSpeakerEmbedding(enrollAudio);
  if (!embedding) return { enrolled: false, reason: 'embedding_unavailable' };
  // Guard against owner self-lockout: when the owner says "Remember Sarah's voice", the ring
  // holds the owner's own speech, not the guest's. Refuse to enroll the owner as a non-owner.
  if (params.isOwner !== true) {
    const ownerEntry = state.gallery.find((g) => g.isOwner);
    if (ownerEntry && (await compareSpeakerEmbeddings(embedding, ownerEntry.embedding)) >= 0.78) {
      log.warn({ sessionId, name: params.name }, 'VOICEPRINT_ENROLL_BLOCKED_OWNER_VOICE');
      return { enrolled: false, reason: 'owner_voice_detected_have_guest_speak' };
    }
  }
  const cleanName = params.name.trim().slice(0, 48);
  state.overlapTracker?.enrollSpeaker(cleanName, enrollAudio);
  const idx = state.gallery.findIndex((g) => g.name.toLowerCase() === cleanName.toLowerCase());
  const entry: EnrolledVoiceprint = {
    name: cleanName,
    relationship: params.relationship,
    embedding,
    isOwner: params.isOwner === true,
  };
  if (idx >= 0) state.gallery[idx] = entry;
  else state.gallery.push(entry);
  void persistEnrolledVoiceprint(state.userId, entry);
  updateSpeakerCue(state, {
    label: cleanName,
    isOwner: entry.isOwner,
    confidence: embedding.confidence,
    source: entry.isOwner ? 'owner_verified' : 'gallery_match',
  });
  log.info({ sessionId, name: cleanName, method: embedding.method }, 'VOICEPRINT_ENROLLED_IN_CALL');
  return { enrolled: true, method: embedding.method };
}
