/**
 * Fail-safe primary EOT predictor adapter for LiveKit Turn Detector v1 / v1-mini
 * (LIVEKIT_EOT_V1_1), with audio+semantic fusion and heuristic fallback.
 */
import { createLogger } from '../../utils/safe-logger.js';
import { isIncompleteMidThoughtClause } from './mid-thought-clause.js';
import { scoreLocalConditioned, type EotInput, type MultimodalEotPredictor } from './multimodal-eot.js'; // prettier-ignore

const log = createLogger({ module: 'MultimodalEOT' });

export interface LiveKitEotPredictionSnapshot {
  readonly probability: number;
  readonly createdAt: number;
  readonly threshold?: number;
}

interface LocalEotInferenceModule {
  initEot?: () => void;
  predict?: (pcm: Int16Array, turnSamples: number) => Promise<number>;
}

interface LiveKitEotPredictorOptions {
  readonly ensureLocalRunner?: () => boolean;
  readonly latestEotPrediction?: () => LiveKitEotPredictionSnapshot | undefined;
  readonly predictWithModel?: (input: EotInput, signal: AbortSignal) => Promise<number | { readonly probability: number } | null | undefined>; // prettier-ignore
  readonly audioContext?: () => { readonly pcm?: Int16Array; readonly turnSamples?: number } | undefined; // prettier-ignore
  readonly loadLocalInference?: () => Promise<LocalEotInferenceModule | null>;
  readonly predictionMaxAgeMs?: number;
  readonly audioWeight?: number;
  readonly now?: () => number;
}

const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

function fuseAudioAndSemantic(audioProb: number, input: EotInput, weight: number): number {
  const semantic = scoreLocalConditioned(input);
  const w = clamp01(weight);
  const fused = w * clamp01(audioProb) + (1 - w) * semantic.probability;
  const holdCue = semantic.reason === 'mid_thought_connector' || semantic.reason === 'waveform_continuation_cue'; // prettier-ignore
  const audioCeiling = isIncompleteMidThoughtClause(input.callerTranscript) ? 0.96 : 0.88;
  return round3(clamp01(holdCue && audioProb < audioCeiling ? Math.min(fused, 0.48) : fused));
}

async function defaultLoadLocalInference(): Promise<LocalEotInferenceModule | null> {
  try {
    const spec = '@livekit/local-inference';
    const mod = (await import(spec)) as LocalEotInferenceModule & { default?: LocalEotInferenceModule }; // prettier-ignore
    const resolved = typeof mod.predict === 'function' ? mod : mod.default;
    if (!resolved?.predict) return null;
    resolved.initEot?.();
    return resolved;
  } catch {
    return null;
  }
}

async function tryPredict(
  fn: () => Promise<number | { readonly probability: number } | null | undefined>,
  signal: AbortSignal,
  onFallback: () => void
): Promise<number | undefined> {
  try {
    const raw = await fn();
    if (signal.aborted) throw new Error('eot_v1_1_aborted');
    const p = typeof raw === 'number' ? raw : raw?.probability;
    return typeof p === 'number' && Number.isFinite(p) ? p : undefined;
  } catch (error) {
    if (signal.aborted) throw error;
    onFallback();
    return undefined;
  }
}

/** Fail-safe primary EOT predictor for LiveKit Turn Detector v1 / v1-mini with heuristic fallback. */
export function createLiveKitEotPredictor(
  options: LiveKitEotPredictorOptions = {}
): MultimodalEotPredictor {
  // prettier-ignore
  const [maxAgeMs, audioWeight, now] = [Math.max(100, options.predictionMaxAgeMs ?? 1500), options.audioWeight ?? 0.65, options.now ?? Date.now]; // prettier-ignore
  let [runnerChecked, loggedUnavailable] = [false, false];
  let localModPromise: Promise<LocalEotInferenceModule | null> | undefined;
  const logOnce = (sessionId: string | undefined, reason: string): void => {
    if (loggedUnavailable) return;
    loggedUnavailable = true;
    log.debug({ sessionId, reason }, 'MULTIMODAL_EOT_PREDICTOR_FALLBACK');
  };
  return async (input, signal) => {
    if (signal.aborted) throw new Error('eot_v1_1_aborted');
    if (!runnerChecked && options.ensureLocalRunner) {
      runnerChecked = true;
      try { options.ensureLocalRunner(); } catch { /* heuristic fallback */ } // prettier-ignore
    }
    const { predictWithModel } = options;
    if (predictWithModel) {
      const p = await tryPredict(async () => predictWithModel(input, signal), signal, () => log.debug({ sessionId: input.sessionId, reason: 'model_predictor_fallback' }, 'MULTIMODAL_EOT_PREDICTOR_FALLBACK')); // prettier-ignore
      if (p !== undefined) return { probability: round3(clamp01(p)) };
    }
    const snap = options.latestEotPrediction?.();
    if (snap && Number.isFinite(snap.probability) && now() - snap.createdAt <= maxAgeMs)
      return { probability: fuseAudioAndSemantic(snap.probability, input, audioWeight) };
    const audio = options.audioContext?.();
    if (audio?.pcm && audio.pcm.length > 0) {
      localModPromise ??= (options.loadLocalInference ?? defaultLoadLocalInference)().catch(() => null); // prettier-ignore
      const mod = await localModPromise;
      if (signal.aborted) throw new Error('eot_v1_1_aborted');
      if (!mod?.predict) logOnce(input.sessionId, 'local_weights_unavailable');
      else {
        const { predict } = mod;
        const { pcm } = audio;
        const p = await tryPredict(async () => predict(pcm, audio.turnSamples ?? pcm.length), signal, () => logOnce(input.sessionId, 'local_inference_failed')); // prettier-ignore
        if (p !== undefined) return { probability: fuseAudioAndSemantic(p, input, audioWeight) };
      }
    }
    return { probability: scoreLocalConditioned(input).probability };
  };
}
