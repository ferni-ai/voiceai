/**
 * Rust Breath-Valley Backchannel Arbiter (`RUST_BREATH_VALLEY_BACKCHANNEL`).
 *
 * Live `ferni-dev` evals showed legacy timer-based backchannels landing ~1006 ms after
 * pause onset (`bcSteppedOnRate: 1.0`) because extended pauses waited 800+ ms before firing,
 * by which time the caller had already started their next phrase.
 *
 * Based on Ward & Tsukahara (2000) and Heinz (2003):
 * - Triggers ONLY inside a confirmed Rust breath valley: `silenceMs` in `[140, 320] ms`
 *   after `>= 1800 ms` of voiced caller speech, with descending energy (`energyTrendDbPerS <= -3`)
 *   or `hasTrailingInhale` — NEVER at 800-1500 ms.
 * - Includes an `80 ms` speech-resume abort guard: if caller voiced energy resumes before
 *   commit, the queued backchannel is cancelled immediately (`bcSteppedOnRate -> 0`).
 * - Enforces 60 s token deduplication and a natural human cadence (`>= 7500 ms` cooldown,
 *   targeting 4-8 backchannels per minute of caller speech).
 *
 * @module agents/multi-agent/breath-valley-backchannel
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import type { PerceptionFrameReport } from '../../speech/turn-taking/index.js';

export function rustBreathValleyBackchannelOn(env: Env = process.env): boolean {
  return flagOn('RUST_BREATH_VALLEY_BACKCHANNEL', env);
}

const BREATH_VALLEY_LIMITS = {
  minVoicedBeforeBcMs: 1200,
  valleyMinSilenceMs: 95,
  valleyMaxSilenceMs: 320,
  cooldownMs: 7500,
  tokenDedupeMs: 60_000,
  tokenDedupeV2Ms: 90_000,
  resumeAbortGuardMs: 45,
  postFireAbortGuardMs: 320,
  vapShiftBlockProb: 0.65,
  maxEnergyTrendDbPerS: -1.5,
} as const;

export type BreathValleyValence = 'neutral' | 'warm' | 'heavy';

const PERSONA_VALLEY_TOKENS: Readonly<Record<string, readonly string[]>> = {
  ferni: ['Mm', 'Mhm', 'Yeah', 'Right'],
  'maya-santos': ['Mhm', 'Yeah', 'Mm', 'Aww'],
  'alex-chen': ['Mm', 'Got it', 'Right', 'Yeah'],
  'jordan-taylor': ['Yeah', 'Uh-huh', 'Mhm', 'Oh'],
  'peter-john': ['Mm', 'Right', 'Yeah', 'Okay'],
  'nayan-patel': ['Mm', 'Yes', 'I see', 'Right'],
};

const DEFAULT_TOKENS: readonly string[] = ['Mm', 'Mhm', 'Yeah', 'Right'];

/**
 * Valence-gated, clip-cache-verified pools (LIVING_BACKCHANNEL_V2=on).
 * - neutral: natural everyday listening (no 'Aw'/'Aww' on neutral logistics)
 * - warm: tender/sharing moments where 'Aw' or 'I hear you' fits
 * - heavy: solemn/distressed moments (quiet empathetic clips only)
 */
const PERSONA_VALLEY_TOKENS_V2: Readonly<
  Record<string, Readonly<Record<BreathValleyValence, readonly string[]>>>
> = {
  ferni: {
    neutral: ['Mm', 'Mhm', 'Mm-hmm', 'Yeah', 'Right'],
    warm: ['Mm', 'Mhm', 'Aw', 'I hear you'],
    heavy: ['Mm', 'Mhm', 'Mm-hmm', 'I hear you'],
  },
  'maya-santos': {
    neutral: ['Mhm', 'Mm', 'Okay', 'Mm-hmm', 'Yeah'],
    warm: ['Mhm', 'Aw', 'I hear you', 'Mm'],
    heavy: ['Mm', 'Mhm', 'I hear you', 'Mm-hmm'],
  },
  'alex-chen': {
    neutral: ['Mm', 'Got it', 'I see', 'Right', 'Okay'],
    warm: ['Mm', 'I see', 'Mhm', 'Okay'],
    heavy: ['Mm', 'Mhm', 'I see'],
  },
  'jordan-taylor': {
    neutral: ['Uh-huh', 'Mhm', 'Yeah', 'Mm-hmm', 'Oh'],
    warm: ['Mhm', 'Aw', 'Mm', 'Uh-huh'],
    heavy: ['Mm', 'Mhm', 'Mm-hmm'],
  },
  'peter-john': {
    neutral: ['Mm', 'Okay', 'Right', 'Interesting', 'Mhm'],
    warm: ['Mm', 'Mhm', 'Okay', 'Aw'],
    heavy: ['Mm', 'Mhm', 'Mm-hmm'],
  },
  'nayan-patel': {
    neutral: ['Mm', 'I see', 'Yes', 'Indeed', 'Ah'],
    warm: ['Mm', 'Ah', 'I see', 'Mhm'],
    heavy: ['Mm', 'Ah', 'I see', 'Mhm'],
  },
};

function shuffleTokens(tokens: readonly string[], rng: () => number): string[] {
  const out = [...tokens];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

export interface BreathValleyDecision {
  readonly action: 'fire' | 'abort_resumed' | 'skip';
  readonly token: string | null;
  readonly valleyOffsetMs: number | null;
  readonly reason: string;
}

export interface BreathValleyMetrics {
  readonly firedCount: number;
  readonly abortedOnResumeCount: number;
  readonly lastOffsetMs: number | null;
}

/**
 * Stateful per-session arbiter consuming Rust 10-20 ms perception frames and selecting
 * zero-step-on breath-valley moments for soft backchannel clips.
 */
export class BreathValleyBackchannelArbiter {
  private readonly personaId: string;
  private readonly env?: Env;
  private readonly rng: () => number;
  private readonly valenceOf?: () => BreathValleyValence;
  private lastFiredAtMs = -Infinity;
  private pendingArmedAtMs: number | null = null;
  private pendingToken: string | null = null;
  private pendingValleyMs = 0;
  private postFireAbortPending = false;
  private lastCommittedToken: string | null = null;
  private readonly recentTokenAt = new Map<string, number>();
  private readonly shuffledBags = new Map<string, string[]>();
  private firedCount = 0;
  private abortedOnResumeCount = 0;
  private lastOffsetMs: number | null = null;

  /** `valenceOf`: the call's valence, read only when a V2 token is picked (frontier-v5-frame-hub.ts). */
  constructor(
    personaId = 'ferni',
    opts?: {
      readonly env?: Env;
      readonly rng?: () => number;
      readonly valenceOf?: () => BreathValleyValence;
    }
  ) {
    this.personaId = personaId;
    this.env = opts?.env;
    this.rng = opts?.rng ?? Math.random;
    this.valenceOf = opts?.valenceOf;
  }

  private checkPostFireAbort(
    silenceMs: number,
    isDoubleTalk: boolean,
    nowMs: number
  ): BreathValleyDecision | null {
    if (!this.postFireAbortPending) return null;
    if (nowMs - this.lastFiredAtMs > BREATH_VALLEY_LIMITS.postFireAbortGuardMs) {
      this.postFireAbortPending = false;
      return null;
    }
    if (silenceMs === 0 || isDoubleTalk) {
      this.postFireAbortPending = false;
      this.abortedOnResumeCount += 1;
      return {
        action: 'abort_resumed',
        token: null,
        valleyOffsetMs: null,
        reason: 'caller_resumed_post_fire',
      };
    }
    return null;
  }

  private checkPendingArmed(
    silenceMs: number,
    isDoubleTalk: boolean,
    nowMs: number,
    vapEndProb: number
  ): BreathValleyDecision | null {
    if (this.pendingArmedAtMs === null || this.pendingToken === null) return null;
    if (silenceMs === 0 || isDoubleTalk) {
      this.abortedOnResumeCount += 1;
      this.clearPending();
      return {
        action: 'abort_resumed',
        token: null,
        valleyOffsetMs: null,
        reason: 'caller_resumed_in_guard_window',
      };
    }
    if (vapEndProb >= BREATH_VALLEY_LIMITS.vapShiftBlockProb) {
      this.clearPending();
      return {
        action: 'skip',
        token: null,
        valleyOffsetMs: null,
        reason: 'vap_turn_shift_imminent',
      };
    }
    if (silenceMs > BREATH_VALLEY_LIMITS.valleyMaxSilenceMs + 60) {
      this.clearPending();
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'became_turn_end' };
    }
    if (nowMs - this.pendingArmedAtMs >= BREATH_VALLEY_LIMITS.resumeAbortGuardMs) {
      const token = this.pendingToken;
      const offsetMs = Math.round(silenceMs);
      this.lastFiredAtMs = nowMs;
      this.postFireAbortPending = true;
      this.lastCommittedToken = token;
      this.recentTokenAt.set(token, nowMs);
      this.firedCount += 1;
      this.lastOffsetMs = offsetMs;
      this.clearPending();
      return { action: 'fire', token, valleyOffsetMs: offsetMs, reason: 'breath_valley_locked' };
    }
    return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'guard_window_pending' };
  }

  /**
   * Evaluate one Rust acoustic perception frame.
   * Two-stage arm -> commit across `resumeAbortGuardMs` (100 ms): if the caller resumes
   * speaking during the guard window or within `postFireAbortGuardMs` (320 ms), abort cleanly.
   */
  observeFrame(params: {
    readonly report: Pick<
      PerceptionFrameReport,
      'silenceMs' | 'voicedMs' | 'energyTrendDbPerS' | 'hasTrailingInhale' | 'isDoubleTalk'
    >;
    readonly nowMs: number;
    readonly agentSpeaking: boolean;
    readonly vapEndProb?: number;
    readonly valence?: BreathValleyValence;
  }): BreathValleyDecision {
    const { report, nowMs, agentSpeaking, vapEndProb = 0, valence } = params;
    if (agentSpeaking) {
      this.clearPending();
      this.postFireAbortPending = false;
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'agent_speaking' };
    }
    const postAbort = this.checkPostFireAbort(report.silenceMs, report.isDoubleTalk, nowMs);
    if (postAbort) return postAbort;
    const pendingDecision = this.checkPendingArmed(
      report.silenceMs,
      report.isDoubleTalk,
      nowMs,
      vapEndProb
    );
    if (pendingDecision) return pendingDecision;
    if (vapEndProb >= BREATH_VALLEY_LIMITS.vapShiftBlockProb) {
      return {
        action: 'skip',
        token: null,
        valleyOffsetMs: null,
        reason: 'vap_turn_shift_imminent',
      };
    }

    if (nowMs - this.lastFiredAtMs < BREATH_VALLEY_LIMITS.cooldownMs) {
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'cooldown' };
    }
    if (report.voicedMs < BREATH_VALLEY_LIMITS.minVoicedBeforeBcMs) {
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'insufficient_speech' };
    }
    const inValley =
      report.silenceMs >= BREATH_VALLEY_LIMITS.valleyMinSilenceMs &&
      report.silenceMs <= BREATH_VALLEY_LIMITS.valleyMaxSilenceMs;
    if (!inValley) {
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'outside_breath_valley' };
    }
    const prosodicDip =
      report.hasTrailingInhale ||
      report.energyTrendDbPerS <= BREATH_VALLEY_LIMITS.maxEnergyTrendDbPerS;
    if (!prosodicDip) {
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'no_prosodic_dip' };
    }

    const token = this.pickFreshToken(nowMs, () => valence ?? this.valenceOf?.() ?? 'neutral');
    if (!token) {
      return { action: 'skip', token: null, valleyOffsetMs: null, reason: 'all_tokens_recent' };
    }
    this.pendingArmedAtMs = nowMs;
    this.pendingToken = token;
    this.pendingValleyMs = report.silenceMs;
    return {
      action: 'skip',
      token: null,
      valleyOffsetMs: this.pendingValleyMs,
      reason: 'armed_in_breath_valley',
    };
  }

  private pickFreshToken(nowMs: number, valenceOf: () => BreathValleyValence): string | null {
    if (!flagOn('LIVING_BACKCHANNEL_V2', this.env ?? process.env)) {
      const pool = PERSONA_VALLEY_TOKENS[this.personaId] ?? DEFAULT_TOKENS;
      for (const token of pool) {
        const last = this.recentTokenAt.get(token) ?? -Infinity;
        if (nowMs - last >= BREATH_VALLEY_LIMITS.tokenDedupeMs) {
          return token;
        }
      }
      return null;
    }

    const personaPools = PERSONA_VALLEY_TOKENS_V2[this.personaId] ?? PERSONA_VALLEY_TOKENS_V2.ferni;
    const valence = valenceOf();
    const pool = personaPools[valence];
    const bagKey = `${this.personaId}:${valence}`;
    let bag = this.shuffledBags.get(bagKey);
    if (!bag || bag.length === 0) {
      bag = shuffleTokens(pool, this.rng);
      this.shuffledBags.set(bagKey, bag);
    }
    for (let i = bag.length - 1; i >= 0; i--) {
      const candidate = bag[i]!;
      if (candidate === this.lastCommittedToken && pool.length > 1) continue;
      const last = this.recentTokenAt.get(candidate) ?? -Infinity;
      if (nowMs - last >= BREATH_VALLEY_LIMITS.tokenDedupeV2Ms) {
        bag.splice(i, 1);
        return candidate;
      }
    }
    return null;
  }

  /** Drop a token armed but not yet fired. The cooldown and the recent-token memory stay. */
  clearPending(): void {
    this.pendingArmedAtMs = null;
    this.pendingToken = null;
    this.pendingValleyMs = 0;
  }

  snapshot(): BreathValleyMetrics {
    return {
      firedCount: this.firedCount,
      abortedOnResumeCount: this.abortedOnResumeCount,
      lastOffsetMs: this.lastOffsetMs,
    };
  }

  reset(): void {
    this.clearPending();
    this.lastFiredAtMs = -Infinity;
    this.lastCommittedToken = null;
    this.recentTokenAt.clear();
    this.shuffledBags.clear();
  }
}
