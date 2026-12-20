/**
 * Audio-Native Rust Prosody Subtext Vector (`AUDIO_DIRECT_PROSODY_VECTOR`).
 *
 * Bridges low-level Rust acoustic perception (`PerceptionFrameReport`) into a concrete,
 * structured paralinguistic subtext read for Gemini alongside `AUDIO_DIRECT_TURN`:
 * - Tracks rolling per-turn F0 slope, glottal creak, energy (dBFS), speech rate, trailing
 *   inhale, mic proximity, and non-speech acoustic scene events (`laughter_burst`,
 *   `sniffle_or_cry`).
 * - Detects acoustic-vs-literal incongruence (e.g. "I'm fine" spoken with flat pitch, low
 *   energy, or creaky voice), smiling/amused delivery, heavy exhaustion, or quiet intimacy.
 * - Formats a compact developer subtext vector for `caller-turn.ts` (since `@livekit/agents`
 *   `provider_format/google.ts` serializes non-image `ChatContent` objects as JSON text) while
 *   keeping the base64 16 kHz WAV `GeminiInlineAudioPart` ready for direct audio endpoints.
 *
 * @module agents/multi-agent/audio-prosody-subtext
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { AcousticSceneCue, PerceptionFrameReport } from '../../speech/turn-taking/index.js';
import {
  evaluatePersonalVocalDelta,
  updatePersonalVocalBaseline,
  type PersonalBaselineDelta,
} from './personal-vocal-baseline.js';

export function audioDirectProsodyVectorOn(env: Env = process.env): boolean {
  return flagOn('AUDIO_DIRECT_PROSODY_VECTOR', env);
}

const DISMISSIVE_TEXT_RE =
  /^(?:i'?m\s+fine|i\s+am\s+fine|fine|whatever|it'?s\s+fine|all\s+good|no\s+big\s+deal|nothing|i\s+guess|okay|ok)[.!?,\s]*$/i;

export interface ProsodySubtextProfile {
  readonly label:
    | 'incongruent_guarded'
    | 'amused_smiling'
    | 'heavy_exhausted'
    | 'hesitant_mid_thought'
    | 'quiet_intimate'
    | 'neutral';
  readonly f0SlopeHzPerS: number;
  readonly glottalCreak: number;
  readonly energyDb: number;
  readonly speechRateWps: number;
  readonly sceneEvent: AcousticSceneCue['kind'] | null;
  readonly summary: string;
}

export interface ProsodyWindowSample {
  readonly f0SlopeHzPerS: number;
  readonly glottalCreakIndex: number;
  readonly callerEnergyDb: number;
  readonly callerSpeechRate: number;
  readonly hasTrailingInhale: boolean;
  readonly micProximityScore: number;
  readonly sceneEvent: AcousticSceneCue['kind'] | null;
}

interface ProsodySignals {
  readonly transcript: string;
  readonly f0Slope: number;
  readonly creak: number;
  readonly energyDb: number;
  readonly rate: number;
  readonly prox: number;
  readonly trailingInhale: boolean;
  readonly scene: AcousticSceneCue['kind'] | null;
  readonly personalDelta?: PersonalBaselineDelta | null;
}

function isGuardedDelivery(p: ProsodySignals): boolean {
  if (p.scene === 'sniffle_or_cry') return true;
  if (!DISMISSIVE_TEXT_RE.test(p.transcript.trim())) return false;
  if (p.personalDelta?.calibrated) {
    if (
      p.personalDelta.personalEnergyDrop ||
      p.personalDelta.personalCreakRise ||
      p.personalDelta.personalSlowdown
    ) {
      return true;
    }
  }
  const flatOrFalling = p.f0Slope <= -12 || Math.abs(p.f0Slope) <= 6;
  return p.energyDb <= -26 || p.creak >= 0.32 || flatOrFalling;
}

function classifyPersonalDelta(
  delta: PersonalBaselineDelta
): { readonly label: ProsodySubtextProfile['label']; readonly read: string } | null {
  const personalDepleted =
    (delta.personalEnergyDrop && (delta.personalSlowdown || delta.personalCreakRise)) ||
    (delta.personalSlowdown && delta.personalCreakRise);
  if (personalDepleted) {
    return {
      label: 'heavy_exhausted',
      read: 'noticeably lower energy and slower pacing than their usual voice — keep tone warm, calm, and unhurried without mentioning voice metrics or volume',
    };
  }
  const withinSoftNormal =
    delta.isNaturallySoft &&
    !delta.personalEnergyDrop &&
    !delta.personalSlowdown &&
    !delta.personalCreakRise;
  return withinSoftNormal
    ? { label: 'neutral', read: 'steady conversational vocal delivery' }
    : null;
}

function classifyProsodyLabel(p: ProsodySignals): {
  readonly label: ProsodySubtextProfile['label'];
  readonly read: string;
} {
  const delta = p.personalDelta?.calibrated ? p.personalDelta : null;
  if (isGuardedDelivery(p)) {
    const suffix = delta
      ? ' — quieter or tighter than their usual voice; soften pace and respond gently without interrogating or mentioning how their voice sounds'
      : ' — respond gently without interrogating';
    return {
      label: 'incongruent_guarded',
      read: `vocal delivery sounds tight, low-energy, or guarded despite brief/dismissive phrasing${suffix}`,
    };
  }
  if (p.scene === 'laughter_burst' || (p.f0Slope >= 20 && p.rate >= 2.8)) {
    return {
      label: 'amused_smiling',
      read: 'bright rising pitch / audible amusement in caller voice — match the playful warmth',
    };
  }
  const personalRead = delta ? classifyPersonalDelta(delta) : null;
  if (personalRead) return personalRead;
  const slow = p.rate > 0 && p.rate <= 2.3;
  if (p.creak >= 0.35 && slow && p.energyDb <= -26) {
    return {
      label: 'heavy_exhausted',
      read: 'slow, creaky, low-energy vocal delivery signaling fatigue — keep tone warm, calm, and unhurried',
    };
  }
  if (p.trailingInhale && slow) {
    return {
      label: 'hesitant_mid_thought',
      read: 'hesitant pacing with breath intake — leave room and avoid rushing',
    };
  }
  if (p.energyDb <= -26 && p.prox >= 0.78) {
    return {
      label: 'quiet_intimate',
      read: 'soft close-mic voice — keep response gentle and low-key',
    };
  }
  return { label: 'neutral', read: 'steady conversational vocal delivery' };
}

/**
 * Rolling per-turn accumulator of Rust acoustic perception frames, producing a grounded
 * `ProsodySubtextProfile` on turn commit.
 */
export class AudioProsodySubtextTracker {
  private readonly samples: ProsodyWindowSample[] = [];
  private lastSceneEvent: AcousticSceneCue['kind'] | null = null;
  private readonly maxSamples = 64;
  private readonly userId?: string;

  constructor(userId?: string) {
    this.userId = userId;
  }

  observeReport(report: PerceptionFrameReport): void {
    if (report.wouldSuppress) return;
    const kind = report.sceneEvent?.kind ?? null;
    if (kind === 'laughter_burst' || kind === 'sniffle_or_cry') {
      this.lastSceneEvent = kind;
    }
    this.samples.push({
      f0SlopeHzPerS: report.terminalF0SlopeHzPerS,
      glottalCreakIndex: report.glottalCreakIndex,
      callerEnergyDb: report.entrainment.callerEnergyDb,
      callerSpeechRate: report.entrainment.callerSpeechRate,
      hasTrailingInhale: report.hasTrailingInhale,
      micProximityScore: report.micProximityScore,
      sceneEvent: kind,
    });
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
  }

  summarize(
    transcript: string,
    env: Env = process.env,
    skipBaselineUpdate = false
  ): ProsodySubtextProfile | null {
    if (!audioDirectProsodyVectorOn(env) || this.samples.length === 0) return null;

    const n = this.samples.length;
    const avg = (pick: (s: ProsodyWindowSample) => number): number =>
      this.samples.reduce((acc, s) => acc + pick(s), 0) / n;

    const f0Slope = Math.round(avg((s) => s.f0SlopeHzPerS) * 10) / 10;
    const creak = Math.round(avg((s) => s.glottalCreakIndex) * 100) / 100;
    const energyDb = Math.round(avg((s) => s.callerEnergyDb) * 10) / 10;
    const rate = Math.round(avg((s) => s.callerSpeechRate) * 100) / 100;
    const prox = avg((s) => s.micProximityScore);
    const trailingInhale = this.samples[n - 1]?.hasTrailingInhale ?? false;
    const scene = this.lastSceneEvent;

    const scalars = { energyDb, speechRateWps: rate, glottalCreak: creak };
    const personalDelta = skipBaselineUpdate
      ? null
      : evaluatePersonalVocalDelta(this.userId, scalars, env);

    const { label, read } = classifyProsodyLabel({
      transcript,
      f0Slope,
      creak,
      energyDb,
      rate,
      prox,
      trailingInhale,
      scene,
      personalDelta,
    });

    // Fold only clean, non-distressed owner turns into the caller's rolling baseline
    const isDistressed =
      scene === 'sniffle_or_cry' || label === 'incongruent_guarded' || label === 'heavy_exhausted';
    updatePersonalVocalBaseline(this.userId, scalars, skipBaselineUpdate || isDistressed, env);

    const summary =
      `Acoustic prosody (${label}: F0 slope ${f0Slope} Hz/s, creak ${creak}, ${energyDb} dBFS, ` +
      `${rate} wps${scene ? `, event=${scene}` : ''}): ${read}.`;

    return {
      label,
      f0SlopeHzPerS: f0Slope,
      glottalCreak: creak,
      energyDb,
      speechRateWps: rate,
      sceneEvent: scene,
      summary,
    };
  }

  resetTurn(): void {
    this.samples.length = 0;
    this.lastSceneEvent = null;
  }
}

const sessionSubtext = new Map<string, string>();
const MAX_SUBTEXT_SESSIONS = 256;

export function recordSessionProsodySubtext(sessionId: string, summary: string | null): void {
  if (!summary) {
    sessionSubtext.delete(sessionId);
    return;
  }
  if (sessionSubtext.size >= MAX_SUBTEXT_SESSIONS && !sessionSubtext.has(sessionId)) {
    const oldest = sessionSubtext.keys().next().value;
    if (oldest !== undefined) sessionSubtext.delete(oldest);
  }
  sessionSubtext.set(sessionId, summary);
}

export function consumeSessionProsodySubtext(sessionId: string): string | null {
  const val = sessionSubtext.get(sessionId) ?? null;
  if (val !== null) sessionSubtext.delete(sessionId);
  return val;
}

export function clearSessionProsodySubtext(sessionId: string): void {
  sessionSubtext.delete(sessionId);
}
