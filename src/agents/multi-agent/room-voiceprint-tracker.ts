/** Single-Mic Multi-Speaker Voiceprint Attribution & Enrollment (`VOICEPRINT_ROOM_ATTRIBUTION`). */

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
import { createLogger } from '../../utils/safe-logger.js';
import { setSessionActiveSpeakerCue } from './frontier-voice-runtime.js';
import {
  formatRoomSpeakerCue,
  readRingWindow,
  stepThrottledOverlap,
  tryCreateNativeMultiSpeakerTracker,
  tryCreateNativeMultiSpeakerTrackerAsync,
  type MultiSpeakerOverlapTracker,
} from './multi-speaker-overlap-bridge.js';
import { loadPersistedHouseholdGallery, persistEnrolledVoiceprint } from './voiceprint-sync.js';

const log = createLogger({ module: 'RoomVoiceprintTracker' });
const SAMPLE_RATE = 16_000;
const RING_SAMPLES = SAMPLE_RATE * 4;
const MIN_EMBED_SAMPLES = SAMPLE_RATE;
const GALLERY_MATCH_THRESHOLD = 0.65;
const IDENTIFY_COOLDOWN_MS = 2500;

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
  readonly gallery: EnrolledVoiceprint[];
  overlapTracker: MultiSpeakerOverlapTracker | null;
  activeSpeaker: ActiveRoomSpeaker | null;
  secondaryStreakMs: number;
  primaryStreakMs: number;
  lastIdentifyAt: number;
  lastOverlapAt: number;
  lastLoggedSpeakerCount: number;
  identifying: boolean;
}

const trackersBySessionId = new Map<string, TrackerState>();
const sessionIdBySessionObj = new WeakMap<object, string>();

const readRecentAudio = (state: TrackerState, maxSamples = RING_SAMPLES): Float32Array =>
  readRingWindow(state.ring, state.writePos, state.filled, maxSamples);

function updateSpeakerCue(state: TrackerState, speaker: ActiveRoomSpeaker | null): void {
  state.activeSpeaker = speaker;
  setSessionActiveSpeakerCue(state.sessionId, speaker ? formatRoomSpeakerCue(speaker) : null);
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
    gallery: [],
    overlapTracker: initialOverlapTracker,
    activeSpeaker: null,
    secondaryStreakMs: 0,
    primaryStreakMs: 0,
    lastIdentifyAt: -Infinity,
    lastOverlapAt: -Infinity,
    lastLoggedSpeakerCount: 0,
    identifying: false,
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

async function identifyCurrentSpeaker(state: TrackerState): Promise<void> {
  if (state.identifying || state.filled < MIN_EMBED_SAMPLES) return;
  state.identifying = true;
  try {
    const audio = readRecentAudio(state, SAMPLE_RATE * 3);
    const matched =
      (await matchGallerySpeaker(state, audio)) ?? (await matchHouseholdSpeaker(state, audio));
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
    updateSpeakerCue(state, {
      label: 'Guest',
      isOwner: false,
      confidence: 0.7,
      source: 'unrecognized_guest',
    });
  } finally {
    state.identifying = false;
  }
}

function updateSpeakerStreaks(
  state: TrackerState,
  secondary: boolean,
  ms: number,
  nowMs: number
): void {
  if (secondary) {
    state.secondaryStreakMs += ms;
    state.primaryStreakMs = 0;
    if (
      state.secondaryStreakMs >= 500 &&
      state.filled >= MIN_EMBED_SAMPLES &&
      nowMs - state.lastIdentifyAt >= IDENTIFY_COOLDOWN_MS
    ) {
      state.lastIdentifyAt = nowMs;
      void identifyCurrentSpeaker(state);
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
  }
): void {
  const sid = sessionIdBySessionObj.get(session);
  const state = sid ? trackersBySessionId.get(sid) : undefined;
  if (!sid || !state || pcm16.length === 0) return;
  pushResampledToRing(state, pcm16, opts.sampleRate);
  if (!opts.hasVoiceActivity) return;
  const overlap =
    state.filled >= MIN_EMBED_SAMPLES
      ? stepThrottledOverlap(
          state.overlapTracker,
          () => readRecentAudio(state, SAMPLE_RATE),
          opts.nowMs,
          state
        )
      : null;
  if (overlap) {
    const prevCount = state.lastLoggedSpeakerCount;
    if (overlap.secondSpeakerDetected) {
      if (overlap.frame.speakerCount !== prevCount) {
        state.lastLoggedSpeakerCount = overlap.frame.speakerCount;
        log.info({ sessionId: sid, ...overlap.frame }, 'MULTI_SPEAKER_ROOM_CHANGE');
      }
      if (overlap.roomCue) setSessionActiveSpeakerCue(sid, overlap.roomCue);
    } else if (overlap.frame.speakerCount !== prevCount) {
      state.lastLoggedSpeakerCount = overlap.frame.speakerCount;
    }
  }
  updateSpeakerStreaks(
    state,
    opts.isSecondarySpeaker || Boolean(overlap?.secondSpeakerDetected),
    opts.frameDurationMs,
    opts.nowMs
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
