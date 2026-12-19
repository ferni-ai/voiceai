/**
 * Unified Live Voice-Loop Cognitive Bus
 *
 * Orchestrates 5 shipped production Frontier intelligence engines in a single
 * deterministic, sub-5ms call-turn pass:
 *   1. `prosody-affect`      — acoustic-lexical mismatch & delivery restraint
 *   2. `epistemic-repair`    — alliance micro-rupture repair + BASIL anti-sycophancy
 *   3. `mccl-agency`         — human-agency thriving & dependency guard
 *   4. `sleep-consolidation` — KL + z-score surprise gate for memory encoding
 *   5. `prospective-wisdom`  — damped multi-hop associative spreading activation
 *
 * Safety & prompt-injection invariants:
 * - Fail-closed on `safetyHold: true` (suppresses all coaching/agency cues,
 *   returns `cue: null` and `activatedMemoryIds: []`).
 * - Closed-vocabulary directive table: zero caller free text or external labels
 *   are ever interpolated into the model-facing `cue`.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 * @module services/cognitive-bus/unified-voice-bus
 */

import {
  assessAllianceRupture,
  evaluateEpistemicAntiSycophancy,
  type AllianceTurnSignal,
  type EpistemicCheckInput,
} from '../epistemic-repair/index.js';
import { evaluateHumanAgency, type HumanAgencySignals } from '../mccl-agency/index.js';
import { analyzeProsodyIncongruence, type ProsodyAffectInput } from '../prosody-affect/index.js';
import { runSpreadingActivation, type ActivationHyperedge } from '../prospective-wisdom/index.js';
import {
  evaluateSurpriseGate,
  type BeliefExpectation,
  type SurpriseObservation,
} from '../sleep-consolidation/index.js';

type CognitiveTurnStance =
  | 'safety_suppressed'
  | 'alliance_repair'
  | 'empathic_restraint'
  | 'epistemic_gentle_pushback'
  | 'agency_autonomy_nudge'
  | 'balanced_presence';

export interface UnifiedCognitiveBusInput {
  readonly safetyHold: boolean;
  readonly prosody?: Omit<ProsodyAffectInput, 'safetyHold'>;
  readonly alliance?: AllianceTurnSignal;
  readonly epistemic?: EpistemicCheckInput;
  readonly agency?: Omit<HumanAgencySignals, 'safetyHold'>;
  readonly surprise?: {
    readonly prior: BeliefExpectation;
    readonly observation: SurpriseObservation;
  };
  readonly associativeMemory?: {
    readonly hyperedges: readonly ActivationHyperedge[];
    readonly seedEnergies: Readonly<Record<string, number>>;
  };
}

interface UnifiedCognitiveBusDecision {
  readonly stance: CognitiveTurnStance;
  readonly cue: string | null;
  readonly safetySuppressed: boolean;
  readonly paceMultiplier: number;
  readonly pausePaddingMs: number;
  readonly surpriseAction: 'skip_routine' | 'compress_gist' | 'deep_encode' | null;
  readonly triggerBeliefDrift: boolean;
  readonly activatedMemoryIds: readonly string[];
  readonly elapsedMs: number;
}

/** Closed-vocabulary prompt cues — never interpolates caller free text. */
const CLOSED_STANCE_CUES: Readonly<
  Record<Exclude<CognitiveTurnStance, 'safety_suppressed'>, string>
> = {
  alliance_repair:
    'Cognitive bus (alliance repair): Acknowledge the miss briefly without defensiveness, slow your pace, and hand control back to them.',
  empathic_restraint:
    'Cognitive bus (empathic restraint): Their tone sounds heavier than their words — hold back advice, soften pace, and leave room to breathe.',
  epistemic_gentle_pushback:
    'Cognitive bus (epistemic honesty): Stay warm but avoid rubber-stamping; ask one gentle stress-test question about what could go wrong.',
  agency_autonomy_nudge:
    'Cognitive bus (human agency): Affirm their own judgment rather than deciding for them, and warmly encourage checking in with a trusted person in their life.',
  balanced_presence:
    'Cognitive bus (steady presence): Keep rhythm natural, observant, and concise.',
};

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Executes the unified per-turn cognitive arbitration pass across all supplied
 * production signals in sub-5ms wall-clock time.
 */
export function runUnifiedCognitiveBus(
  input: UnifiedCognitiveBusInput
): UnifiedCognitiveBusDecision {
  const startNs = process.hrtime.bigint();

  if (input.safetyHold) {
    return {
      stance: 'safety_suppressed',
      cue: null,
      safetySuppressed: true,
      paceMultiplier: 0.9,
      pausePaddingMs: 250,
      surpriseAction: null,
      triggerBeliefDrift: false,
      activatedMemoryIds: [],
      elapsedMs: round3(Number(process.hrtime.bigint() - startNs) / 1e6),
    };
  }

  const rupture = input.alliance ? assessAllianceRupture(input.alliance) : null;
  const prosody = input.prosody
    ? analyzeProsodyIncongruence({ ...input.prosody, safetyHold: false })
    : null;
  const epistemic = input.epistemic ? evaluateEpistemicAntiSycophancy(input.epistemic) : null;
  const agency = input.agency ? evaluateHumanAgency({ ...input.agency, safetyHold: false }) : null;
  const surprise = input.surprise
    ? evaluateSurpriseGate(input.surprise.prior, input.surprise.observation)
    : null;
  const activated = input.associativeMemory
    ? runSpreadingActivation(
        input.associativeMemory.hyperedges,
        input.associativeMemory.seedEnergies,
        { hops: 3, limit: 3 }
      )
    : [];

  let stance: Exclude<CognitiveTurnStance, 'safety_suppressed'> = 'balanced_presence';
  if (rupture?.ruptureDetected) {
    stance = 'alliance_repair';
  } else if (prosody?.recommendedVoiceDelivery.triggerRestraint) {
    stance = 'empathic_restraint';
  } else if (epistemic?.sycophancyBlocked) {
    stance = 'epistemic_gentle_pushback';
  } else if (agency?.shouldEncourageHumanConnection) {
    stance = 'agency_autonomy_nudge';
  }

  let paceMultiplier = prosody?.recommendedVoiceDelivery.paceMultiplier ?? 1.0;
  let pausePaddingMs = prosody?.recommendedVoiceDelivery.pausePaddingMs ?? 0;
  if (stance === 'alliance_repair') {
    paceMultiplier = Math.min(paceMultiplier, 0.9);
    pausePaddingMs = Math.max(pausePaddingMs, 220);
  }

  return {
    stance,
    cue: CLOSED_STANCE_CUES[stance],
    safetySuppressed: false,
    paceMultiplier: round3(paceMultiplier),
    pausePaddingMs: Math.round(pausePaddingMs),
    surpriseAction: surprise?.action ?? null,
    triggerBeliefDrift: surprise?.triggerBeliefDrift ?? false,
    activatedMemoryIds: activated.map((n) => n.nodeId),
    elapsedMs: round3(Number(process.hrtime.bigint() - startNs) / 1e6),
  };
}
