/**
 * The caller's voice emotion for the background turn-intelligence pass.
 *
 * The background pass (turn-intelligence.ts) builds its own turn user data, and
 * on main that data has no voiceEmotion, so the voice-vs-words read
 * (intelligence/detectors/voice-mismatch.ts) and the turn crisis read
 * (turn-processor/turn-crisis.ts) only ever see the caller's words there.
 * BACKGROUND_VOICE_EMOTION (default off) passes the voice through.
 *
 * It passes a measured-only view, not the analyzer result as is. The native
 * analyzer (speech/audio-prosody/analyzer.ts, mapNativeToJsFeatures) does not
 * measure jitter, shimmer or breathiness; it writes NATIVE_VOICE_QUALITY, and
 * the analyzer's stress level, anxiety markers, valence and emotion label are
 * computed from them. So those four are re-derived here with the three
 * voice-quality inputs HELD at NATIVE_VOICE_QUALITY, whatever the reading
 * carries, using the analyzer's own functions (emotion-mapping.ts): no decision
 * reads a voice-quality value, and on a native reading the view keeps the
 * analyzer's label. Zeroing them instead would be a real, different value: it
 * shifts valence and relabels sad or anxious voices as neutral or bored.
 * Arousal and dominance read no voice-quality input and pass through. Prosody
 * is left out, so readers keyed on the raw features (voice tremor from shimmer,
 * concern signals) stay as on main; every reader on the background path guards
 * prosody as optional.
 *
 * @module agents/multi-agent/background-voice-emotion
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import {
  getCachedVocalBaseline,
  getVocalBiomarkerSidecar,
  recordVocalBiomarkerObservation,
  removeVocalBiomarkerSidecar,
  vocalBiomarkerSidecarOn,
  type OpeningVocalRead,
  type VocalBiomarkerReading,
} from '../../intelligence/voice-biomarkers/index.js';
import { recordOpeningVocalObservation } from './frontier-voice-runtime.js';
import { SYLLABLES_PER_WORD } from './personal-vocal-baseline.js';
import {
  createFirestoreVocalBaselinePort,
  saveVocalBaseline,
} from '../../services/stores/vocal-baseline-store.js';
import {
  calculateStressLevel,
  classifyEmotion,
  detectAnxietyMarkers,
  getCallerProsodyTracker,
  mapToEmotionalDimensions,
  NATIVE_VOICE_QUALITY,
  registerCallerProsodyCleanup,
  rustParalinguisticDspOn,
  type ProsodyFeatures,
  type VoiceEmotionResult,
} from '../../speech/audio-prosody/index.js';
import {
  computeAcousticAffectVector,
  type AcousticAffectVector,
} from '../../services/emotion-analysis/index.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'BackgroundVoiceEmotion' });
const hydratedSessions = new Set<string>();
registerCallerProsodyCleanup((sessionId) => {
  hydratedSessions.delete(sessionId);
  removeVocalBiomarkerSidecar(sessionId);
});

/** The voice emotion the background pass hands its turn: no raw prosody, no unmeasured inputs. */
export type BackgroundVoiceEmotion = Omit<VoiceEmotionResult, 'prosody'>;

/** BACKGROUND_VOICE_EMOTION (config/flags/BACKGROUND_VOICE_EMOTION.ts). */
export function backgroundVoiceEmotionOn(env: Env = process.env): boolean {
  return flagOn('BACKGROUND_VOICE_EMOTION', env);
}

/**
 * Hold voice-quality inputs at NATIVE_VOICE_QUALITY when RUST_PARALINGUISTIC_DSP is off
 * or the reading was not measured by Rust DSP; pass real measured voice quality when on.
 */
function measuredOnly(prosody: ProsodyFeatures, env: Env = process.env): ProsodyFeatures {
  if (rustParalinguisticDspOn(env) && prosody.measuredVoiceQuality === true) {
    return prosody;
  }
  return { ...prosody, ...NATIVE_VOICE_QUALITY };
}

/**
 * The measured-only view of an analyzer result, or undefined when there is no
 * result or it carries no prosody to re-derive from.
 */
export function backgroundVoiceEmotion(
  voiceEmotion: VoiceEmotionResult | undefined,
  env: Env = process.env
): BackgroundVoiceEmotion | undefined {
  if (!voiceEmotion?.prosody) return undefined;
  const prosody = measuredOnly(voiceEmotion.prosody, env);
  // Valence does not read the baseline (emotion-mapping.ts), so an empty one is exact here.
  const { valence } = mapToEmotionalDimensions(prosody, { pitch: 0, energy: 0, rate: 0 }, false);
  const dimensions = { valence, arousal: voiceEmotion.arousal, dominance: voiceEmotion.dominance };
  const { emotion, confidence } = classifyEmotion(dimensions, prosody);
  return {
    primary: emotion,
    confidence,
    ...dimensions,
    stressLevel: calculateStressLevel(prosody, dimensions),
    anxietyMarkers: detectAnxietyMarkers(prosody),
    sampleCount: voiceEmotion.sampleCount,
    processingTimeMs: voiceEmotion.processingTimeMs,
  };
}

/** What the background turn context gets under the flag. */
export interface BackgroundTurnVoice {
  /** For the turn user data, read by the voice-vs-words reader. */
  view: BackgroundVoiceEmotion;
  /** The context's top-level voice emotion: arousal and valence from measured fields. */
  summary: Pick<BackgroundVoiceEmotion, 'primary' | 'confidence' | 'arousal' | 'valence'>;
  /** Optional 5-15s caller-relative vocal biomarker deltas when VOCAL_BIOMARKER_SIDECAR=on. */
  biomarkers?: VocalBiomarkerReading;
  /** Optional Turn-1 longitudinal baseline shift when LONGITUDINAL_ACOUSTIC_MEMORY=on. */
  openingVocalRead?: OpeningVocalRead;
  /** Optional baseline-calibrated acoustic affect vector when MULTIMODAL_AFFECT_ATTUNEMENT=on. */
  acousticAffect?: AcousticAffectVector;
}

export interface BackgroundTurnVoiceOptions {
  sessionId?: string;
  userId?: string;
  textValence?: number;
  nowMs?: number;
  crisisActive?: boolean;
}

function recordTurnBiomarkers(
  sessionId: string,
  userId: string | undefined,
  p: ProsodyFeatures,
  valence: number,
  opts: BackgroundTurnVoiceOptions | undefined,
  env: Env,
  out: BackgroundTurnVoice
): void {
  const obs = {
    timestampMs: opts?.nowMs ?? Date.now(),
    voicedMs: Math.max(0, p.utteranceDuration * Math.max(0, Math.min(1, p.speakingRatio))),
    pitchHz: p.pitchMean,
    energyDb: p.energyMean,
    speechRateWps: p.speechRate > 0 ? p.speechRate / SYLLABLES_PER_WORD : undefined,
    jitter: p.jitter,
    shimmer: p.shimmer,
    breathiness: p.breathiness,
    hnrDb: p.hnrDb,
    f0TremorDepth: p.f0TremorDepth,
    spectralTiltDb: p.spectralTiltDb,
    textValence: opts?.textValence,
    vocalValence: valence,
    paralinguisticEvents: p.paralinguisticEvents?.map((e) => e.kind),
  };
  const biomarkers = recordVocalBiomarkerObservation(sessionId, obs, userId, env);
  const cachedBaseline = userId
    ? (getCachedVocalBaseline(userId) ?? getVocalBiomarkerSidecar(sessionId, userId).getBaseline())
    : null;
  const openingRead = recordOpeningVocalObservation(sessionId, obs, cachedBaseline, env);
  if (openingRead) out.openingVocalRead = openingRead;
  if (!biomarkers) return;

  out.biomarkers = biomarkers;
  log.debug(
    { windowMs: biomarkers.windowMs, observationCount: biomarkers.observationCount },
    'Recorded background vocal biomarker reading'
  );
  if (userId) {
    const latestBaseline = getVocalBiomarkerSidecar(sessionId, userId).getBaseline();
    if (latestBaseline) {
      void saveVocalBaseline(userId, latestBaseline).catch((error: unknown) => {
        log.warn({ error: String(error) }, 'Failed to persist rolling vocal baseline');
      });
    }
  }
}

function hydrateSessionBaseline(sessionId: string, userId: string): void {
  if (hydratedSessions.has(sessionId)) return;
  if (hydratedSessions.size >= 500) hydratedSessions.clear();
  hydratedSessions.add(sessionId);
  const cached = getCachedVocalBaseline(userId);
  if (cached) {
    getCallerProsodyTracker(sessionId).seedBaseline({
      pitchSt: cached.pitchSt,
      energyDb: cached.energyDb,
      rate: cached.speechRateWps ?? undefined,
    });
    return;
  }
  const port = createFirestoreVocalBaselinePort();
  void port
    .load(userId)
    .then((persisted) => {
      if (!persisted) return;
      getCallerProsodyTracker(sessionId).seedBaseline({
        pitchSt: persisted.pitchSt,
        energyDb: persisted.energyDb,
        rate: persisted.speechRateWps ?? undefined,
      });
      getVocalBiomarkerSidecar(sessionId, userId).seedBaseline(persisted);
    })
    .catch((error: unknown) => {
      log.warn({ error: String(error) }, 'Failed to hydrate persisted vocal baseline');
    });
}

/**
 * The caller's voice for the background turn context, or undefined when the flag
 * is off or there is no reading with prosody. The turn user data types the
 * reading loosely; it is what AudioProsodyAnalyzer.analyze() returns.
 */
export function backgroundTurnVoice(
  reading: unknown,
  env: Env = process.env,
  opts?: BackgroundTurnVoiceOptions
): BackgroundTurnVoice | undefined {
  if (!backgroundVoiceEmotionOn(env)) return undefined;
  const result = reading as VoiceEmotionResult | undefined;
  const view = backgroundVoiceEmotion(result, env);
  if (!view) return undefined;
  const { primary, confidence, arousal, valence } = view;
  const out: BackgroundTurnVoice = {
    view,
    summary: { primary, confidence, arousal, valence },
  };
  if (vocalBiomarkerSidecarOn(env) && result?.prosody) {
    const sessionId = opts?.sessionId ?? 'background-turn';
    const userId = opts?.userId;
    if (userId) hydrateSessionBaseline(sessionId, userId);
    recordTurnBiomarkers(sessionId, userId, result.prosody, valence, opts, env, out);
  }
  if (flagOn('MULTIMODAL_AFFECT_ATTUNEMENT', env) && result?.prosody) {
    const sessionId = opts?.sessionId ?? 'background-turn';
    const p = result.prosody;
    const tracked = getCallerProsodyTracker(sessionId).readTurn();
    const voicedMs =
      tracked?.voicedMs ??
      Math.max(0, p.utteranceDuration * Math.max(0, Math.min(1, p.speakingRatio)));
    const pitchRelSt =
      tracked?.pitchRelSt ?? (p.pitchMean > 0 ? 12 * Math.log2(p.pitchMean / 165) : 0);
    const energyRelDb = tracked?.energyRelDb ?? p.energyMean + 20;
    const rateRel = tracked?.rateRel ?? (p.speechRate > 0 ? p.speechRate / 4.0 : 1);
    const contourSlope = p.pitchContour === 'falling' ? -2 : p.pitchContour === 'rising' ? 2 : 0;
    out.acousticAffect = computeAcousticAffectVector({
      pitchRelSt,
      energyRelDb,
      rateRel,
      pitchSlopeStPerS: tracked?.pitchSlopeStPerS ?? contourSlope,
      voicedMs,
      confidence: tracked?.confidence ?? confidence,
      vocalValence: valence,
      vocalArousal: arousal,
      stressLevel: view.stressLevel,
      textValence: opts?.textValence,
      crisisActive: opts?.crisisActive,
    });
  }
  return out;
}
