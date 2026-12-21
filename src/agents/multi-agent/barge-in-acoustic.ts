/** Live acoustic overlap signal extraction and full-duplex arbiter bridge (`barge-in-fastpath.ts`). */
import type { OverlapArbiterDecision, OverlapClass, OverlapSignal } from '../../speech/turn-taking/index.js'; // prettier-ignore

const ACOUSTIC_TTL_MS = 800;

interface AcousticOverlapState {
  vadSpeechProb?: number;
  snrDb?: number;
  onsetDurationMs?: number;
  modelInterruptProb?: number;
  primarySpeakerScore?: number;
  isSecondarySpeaker?: boolean;
  spatialAngleDeg?: number;
}

const finiteNum = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const nonNegMs = (v: unknown): number | undefined => {
  const n = finiteNum(v);
  return n !== undefined ? Math.max(0, Math.round(n)) : undefined;
};

function estimatePcmSnrDb(pcm: unknown): number | undefined {
  if (!(pcm instanceof Int16Array) || pcm.length === 0) return undefined;
  let sumSq = 0;
  for (const raw of pcm) sumSq += (raw / 32768) ** 2;
  const rms = Math.sqrt(sumSq / pcm.length);
  return rms <= 1e-6 ? -10 : Math.round(Math.min(40, Math.max(-10, 20 * Math.log10(rms) + 45)) * 10) / 10; // prettier-ignore
}

function extractAcousticFields(event: unknown): AcousticOverlapState {
  const ev = (event ?? {}) as Record<string, unknown>;
  const out: AcousticOverlapState = {};
  const set = <K extends keyof Omit<AcousticOverlapState, 'isSecondarySpeaker'>>(
    k: K,
    v: number | undefined
  ): void => {
    // prettier-ignore
    if (v !== undefined) out[k] = v;
  };
  set('vadSpeechProb', finiteNum(ev.vadSpeechProb) ?? finiteNum(ev.speechProb));
  set('snrDb', finiteNum(ev.snrDb) ?? estimatePcmSnrDb(ev.speechInput));
  const totalSec = finiteNum(ev.totalDurationInS);
  const fallbackOnset = totalSec !== undefined ? Math.max(0, Math.round(totalSec * 1000)) : nonNegMs(ev.speechDuration); // prettier-ignore
  set('onsetDurationMs', nonNegMs(ev.onsetDurationMs) ?? fallbackOnset);
  set('modelInterruptProb', finiteNum(ev.modelInterruptProb) ?? finiteNum(ev.probability));
  set('primarySpeakerScore', finiteNum(ev.primarySpeakerScore));
  set('spatialAngleDeg', finiteNum(ev.spatialAngleDeg));
  if (typeof ev.isSecondarySpeaker === 'boolean') out.isSecondarySpeaker = ev.isSecondarySpeaker;
  return out;
}

export interface AcousticBridgeHooks {
  readonly classify?: (signal: OverlapSignal) => OverlapArbiterDecision;
  readonly active: () => boolean;
  readonly snapshot: () => { spokenText: string; overlapStartedAt: number | undefined; pending: { heard: string } | undefined }; // prettier-ignore
  readonly wordCount: (t: string) => number;
  readonly decide: (outcome: 'interrupted' | 'resumed', fields: Record<string, unknown>) => void;
  readonly fire: (fields: Record<string, unknown>) => void;
  readonly onHoldFloor?: (decision: OverlapArbiterDecision) => void;
  readonly onInterruptBoundary: (decision?: OverlapArbiterDecision) => void;
}

export interface AcousticOverlapBridge {
  reset: () => void;
  onUserState: (event: unknown, callerSpeaking: boolean) => void;
  onVadSignal: (event: unknown, callerSpeaking: boolean, markOnset: () => void) => void;
  onOverlapDecision: (event: unknown) => void;
  onTranscript: (event: unknown, transcript: string) => boolean;
}

export function createAcousticOverlapBridge(hooks: AcousticBridgeHooks): AcousticOverlapBridge {
  let latest: AcousticOverlapState = {};
  let updatedAt: Partial<Record<keyof AcousticOverlapState, number>> = {};
  let latestTranscript = '';

  const pruneStale = (now: number): void => {
    for (const k of Object.keys(updatedAt) as Array<keyof AcousticOverlapState>) {
      if (now - (updatedAt[k] ?? 0) > ACOUSTIC_TTL_MS) {
        delete latest[k];
        delete updatedAt[k];
      }
    }
  };
  const merge = (event: unknown): boolean => {
    const now = Date.now();
    pruneStale(now);
    const inc = extractAcousticFields(event);
    const keys = Object.keys(inc) as Array<keyof AcousticOverlapState>;
    if (keys.length === 0) return false;
    latest = { ...latest, ...inc };
    for (const k of keys) updatedAt[k] = now;
    return true;
  };
  const evaluate = (transcript: string): void => {
    if (!hooks.classify) return;
    const now = Date.now();
    pruneStale(now);
    const { spokenText, overlapStartedAt, pending } = hooks.snapshot();
    const elapsed = overlapStartedAt !== undefined ? Math.max(0, now - overlapStartedAt) : 0;
    const effectiveOnsetMs = Math.max(elapsed, latest.onsetDurationMs ?? 0);
    const verdict = hooks.classify({
      ...latest,
      transcript,
      agentSpokenText: spokenText,
      overlapDurationMs: effectiveOnsetMs,
      onsetDurationMs: effectiveOnsetMs,
      elapsedSinceOnsetMs: effectiveOnsetMs,
    });
    const cls: OverlapClass = verdict.classification;
    if (verdict.shouldInterrupt) {
      hooks.onInterruptBoundary(verdict);
      if (pending) hooks.decide('interrupted', { why: cls, targetYieldMs: verdict.targetYieldMs });
      else hooks.fire({ reason: cls, words: hooks.wordCount(transcript), targetYieldMs: verdict.targetYieldMs }); // prettier-ignore
    } else {
      if (pending) pending.heard = cls;
      hooks.onHoldFloor?.(verdict);
    }
  };
  return {
    reset: () => {
      [latest, updatedAt, latestTranscript] = [{}, {}, ''];
    },
    onUserState: (event, callerSpeaking) => {
      if (merge(event) && callerSpeaking && hooks.active()) evaluate(latestTranscript);
    },
    onVadSignal: (event, callerSpeaking, markOnset) => {
      merge(event);
      if ((latest.vadSpeechProb ?? 0) >= 0.6 || callerSpeaking) markOnset();
      if (hooks.active()) evaluate(latestTranscript);
    },
    onOverlapDecision: (event) => {
      const ev = (event ?? {}) as { isInterruption?: boolean; agentEnded?: boolean };
      if (ev.agentEnded === true) return;
      merge(event);
      if (hooks.active()) evaluate(latestTranscript);
      else if (ev.isInterruption === true) hooks.decide('interrupted', { why: 'model' });
    },
    onTranscript: (event, transcript) => {
      if (!hooks.active()) return false;
      if (transcript.trim()) latestTranscript = transcript;
      merge(event);
      evaluate(transcript);
      return true;
    },
  };
}
