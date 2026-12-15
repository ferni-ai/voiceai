/**
 * Single-Mic Multi-Speaker Voiceprint Attribution & In-Call Enrollment (`VOICEPRINT_ROOM_ATTRIBUTION`).
 * Bridges ECAPA-TDNN ONNX embeddings + Rust `NativeSpeakerVerifier` into the LLM turn and consent gates.
 * Strictly gated behind `VOICEPRINT_ROOM_ATTRIBUTION` (off by default).
 *
 * @module agents/multi-agent/room-voiceprint-tracker
 */

import { flagOn, type Env } from '../../config/env-flag.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import {
  compareSpeakerEmbeddings,
  extractSpeakerEmbedding,
  type SpeakerEmbedding,
} from '../../services/voice-memory-enhanced.js';
// eslint-disable-next-line no-restricted-imports -- ESM NodeNext has no path aliases
import { identifyHouseholdSpeaker } from '../../services/voice/voice-household.js';
import { registerRoomVoiceprintEnroller } from '../../tools/registry/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { setSessionActiveSpeakerCue } from './frontier-voice-runtime.js';
import { loadPersistedHouseholdGallery, persistEnrolledVoiceprint } from './voiceprint-sync.js';

const log = createLogger({ module: 'RoomVoiceprintTracker' });

export function voiceprintRoomAttributionOn(env: Env = process.env): boolean {
  return flagOn('VOICEPRINT_ROOM_ATTRIBUTION', env);
}

const SAMPLE_RATE = 16_000;
const RING_SAMPLES = SAMPLE_RATE * 4; // 4.0 seconds @ 16 kHz
const MIN_EMBED_SAMPLES = SAMPLE_RATE; // >= 1.0 second of speech
const GALLERY_MATCH_THRESHOLD = 0.65;
const IDENTIFY_COOLDOWN_MS = 2500;

export interface EnrolledVoiceprint {
  readonly name: string;
  readonly relationship?: string;
  readonly embedding: SpeakerEmbedding;
  readonly isOwner: boolean;
}

export interface ActiveRoomSpeaker {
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
  activeSpeaker: ActiveRoomSpeaker | null;
  secondaryStreakMs: number;
  primaryStreakMs: number;
  lastIdentifyAt: number;
  identifying: boolean;
}

const trackersBySessionId = new Map<string, TrackerState>();
const sessionIdBySessionObj = new WeakMap<object, string>();

function readRecentAudio(state: TrackerState, maxSamples = RING_SAMPLES): Float32Array {
  const count = Math.min(state.filled, maxSamples);
  const out = new Float32Array(count);
  if (count === 0) return out;
  const start = (state.writePos - count + RING_SAMPLES) % RING_SAMPLES;
  if (start + count <= RING_SAMPLES) out.set(state.ring.subarray(start, start + count));
  else {
    const firstPart = RING_SAMPLES - start;
    out.set(state.ring.subarray(start), 0);
    out.set(state.ring.subarray(0, count - firstPart), firstPart);
  }
  return out;
}

function updateSpeakerCue(state: TrackerState, speaker: ActiveRoomSpeaker | null): void {
  state.activeSpeaker = speaker;
  if (!speaker) {
    setSessionActiveSpeakerCue(state.sessionId, null);
    return;
  }
  const pct = Math.round(speaker.confidence * 100);
  if (speaker.isOwner) {
    setSessionActiveSpeakerCue(state.sessionId, `${speaker.label} (account owner) is speaking.`);
  } else if (speaker.source === 'gallery_match' || speaker.source === 'household_match') {
    setSessionActiveSpeakerCue(
      state.sessionId,
      `Voiceprint match: ${speaker.label} (${pct}% confidence) is speaking on the shared mic — address them naturally, do not overwrite the account owner's profile, and require the account owner before sending messages or placing calls.`
    );
  } else {
    setSessionActiveSpeakerCue(
      state.sessionId,
      `A second unrecognized voice is speaking on the shared mic (not the account owner) — acknowledge naturally if appropriate, do not overwrite the account owner's profile, and require the account owner before sending messages or placing calls.`
    );
  }
}

/** Install a single-mic voiceprint tracker for a live call. Returns detach or null when off. */
export function installRoomVoiceprintTracker(
  session: object,
  sessionId: string,
  userId?: string,
  env: Env = process.env
): (() => void) | null {
  if (!voiceprintRoomAttributionOn(env)) return null;
  const state: TrackerState = {
    sessionId,
    userId,
    ring: new Float32Array(RING_SAMPLES),
    writePos: 0,
    filled: 0,
    gallery: [],
    activeSpeaker: null,
    secondaryStreakMs: 0,
    primaryStreakMs: 0,
    lastIdentifyAt: -Infinity,
    identifying: false,
  };
  trackersBySessionId.set(sessionId, state);
  sessionIdBySessionObj.set(session, sessionId);
  if (userId) {
    void loadPersistedHouseholdGallery(userId).then((saved) => {
      for (const e of saved) {
        if (!state.gallery.some((g) => g.name.toLowerCase() === e.name.toLowerCase())) {
          state.gallery.push(e);
        }
      }
    });
  }
  const unregisterPort = registerRoomVoiceprintEnroller(sessionId, async (p) =>
    enrollLiveRoomVoiceprint(sessionId, p)
  );
  return () => {
    unregisterPort();
    if (trackersBySessionId.get(sessionId) === state) trackersBySessionId.delete(sessionId);
    setSessionActiveSpeakerCue(sessionId, null);
  };
}

/** True when a non-owner speaker voiceprint is currently active on this single-mic session. */
export function isVoiceprintNonOwnerActive(sessionId: string): boolean {
  const active = trackersBySessionId.get(sessionId)?.activeSpeaker;
  return Boolean(active && !active.isOwner);
}

/** Current attributed speaker on the shared mic, if detected. */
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
  return {
    label: best.entry.name,
    isOwner: best.entry.isOwner,
    confidence: best.score,
    source: best.entry.isOwner ? 'owner_verified' : 'gallery_match',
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

/** Feed one echo-cleaned 16 kHz PCM frame + Rust verifier verdict into the room voiceprint tracker. */
export function feedRoomVoiceprintFrame(
  session: object,
  pcm16: Int16Array,
  opts: {
    readonly isSecondarySpeaker: boolean;
    readonly hasVoiceActivity: boolean;
    readonly frameDurationMs: number;
    readonly nowMs: number;
  }
): void {
  const sid = sessionIdBySessionObj.get(session);
  if (!sid) return;
  const state = trackersBySessionId.get(sid);
  if (!state || pcm16.length === 0) return;

  for (const sample of pcm16) {
    state.ring[state.writePos] = sample / 32768;
    state.writePos = (state.writePos + 1) % RING_SAMPLES;
  }
  state.filled = Math.min(RING_SAMPLES, state.filled + pcm16.length);

  if (!opts.hasVoiceActivity) return;

  if (opts.isSecondarySpeaker) {
    state.secondaryStreakMs += opts.frameDurationMs;
    state.primaryStreakMs = 0;
    if (
      state.secondaryStreakMs >= 500 &&
      state.filled >= MIN_EMBED_SAMPLES &&
      opts.nowMs - state.lastIdentifyAt >= IDENTIFY_COOLDOWN_MS
    ) {
      state.lastIdentifyAt = opts.nowMs;
      void identifyCurrentSpeaker(state);
    }
  } else {
    state.primaryStreakMs += opts.frameDurationMs;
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
}

/** Enroll a named room speaker's voiceprint from the active call's recent audio. */
export async function enrollLiveRoomVoiceprint(
  sessionId: string,
  params: { readonly name: string; readonly relationship?: string; readonly isOwner?: boolean }
): Promise<{ readonly enrolled: boolean; readonly method?: string; readonly reason?: string }> {
  const state = trackersBySessionId.get(sessionId);
  if (!state) return { enrolled: false, reason: 'voiceprint_tracking_inactive' };
  if (state.filled < MIN_EMBED_SAMPLES) return { enrolled: false, reason: 'not_enough_audio' };
  const embedding = await extractSpeakerEmbedding(readRecentAudio(state, SAMPLE_RATE * 4));
  if (!embedding) return { enrolled: false, reason: 'embedding_unavailable' };
  const cleanName = params.name.trim().slice(0, 48);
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
