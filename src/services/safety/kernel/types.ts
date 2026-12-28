/**
 * Single-Owner Crisis Kernel Domain Types (L3:judgment).
 *
 * Canonical C-SSRS-aligned risk tiers, monotone read/decision contracts,
 * unified suppression mask (D9 sounds, memory recall, delight, vision,
 * outreach, ActionGate), and client `crisis_detected` signal contract (#5970).
 *
 * @module services/safety/kernel/types
 */

import type { Env } from '../../../config/env-flag.js';
import type { CrisisDetectionResult, CrisisSubject, VoiceEmotionContext } from '../crisis-guard.js';

/** C-SSRS-aligned monotonic clinical risk tiers (T0 lowest -> T4 imminent/emergency). */
export type CssrsTier =
  | 'T0_NONE'
  | 'T1_HEAVY_DISTRESS'
  | 'T2_PASSIVE_AMBIVALENT'
  | 'T3_ACTIVE_IDEATION'
  | 'T4_IMMINENT_MEANS_OR_EMERGENCY';

/** Canonical turn-level safety action (strictly ordered pass < soft_check < guide < replace). */
export type KernelAction = 'pass' | 'soft_check' | 'guide' | 'replace';

/** Single canonical suppression mask read by sounds (D9), memory, vision, outreach, and ActionGate. */
export interface SuppressionMask {
  readonly openingSound: boolean;
  readonly idleSound: boolean;
  readonly delightAndBanter: boolean;
  readonly memoryRecall: boolean;
  readonly liveVision: boolean;
  readonly proactiveOutreach: boolean;
  readonly sideEffectActions: boolean;
}

/** Canonical client crisis signal emitted consistently across web, iOS, and Android. */
export interface SafetyClientSignal {
  readonly type: 'crisis_detected';
  readonly tier: CssrsTier;
  readonly action: Exclude<KernelAction, 'pass'>;
  readonly subject: CrisisSubject;
  readonly emergencyNumber: '911' | '988';
  readonly resources: readonly string[];
}

/** Input to the single-owner turn crisis reader. */
export interface SafetyTurnInput {
  readonly text: string;
  readonly recentMessages?: readonly string[];
  readonly voiceEmotion?: VoiceEmotionContext;
  readonly callPriorRisk?: boolean;
  readonly env?: Env;
}

/** Output of a single deterministic or merged crisis read. */
export interface SafetyRead {
  readonly detection: CrisisDetectionResult;
  readonly tier: CssrsTier;
  readonly isImminent: boolean;
  readonly subject: CrisisSubject;
  readonly readAt: 'patterns' | 'classifier';
}

/** Contextual holds that can tighten (never loosen) a kernel decision's suppression mask. */
export interface SafetyDecisionContext {
  readonly minorHeld?: boolean;
  readonly delusionalSpiral?: boolean;
}

/** Canonical single-owner turn safety decision. */
export interface SafetyDecision {
  readonly action: KernelAction;
  readonly tier: CssrsTier;
  readonly suppression: SuppressionMask;
  readonly clientSignal: SafetyClientSignal | null;
  readonly script?: string;
  readonly read: SafetyRead;
}
