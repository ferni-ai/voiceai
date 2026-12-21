/**
 * Bayesian Epistemic Anti-Sycophancy Engine (LaBToM + BASIL)
 *
 * Infers the caller's epistemic stance (rationalization, overconfident bet,
 * provisional exploration, or evidence-grounded belief) using a Bayesian
 * Beta-Bernoulli posterior, then scores candidate companion replies for
 * sycophantic confirmation bias (BASIL deviation) and produces a warm,
 * calibrated falsification prompt when blind-spot risk is high.
 *
 * Pure L3 domain module: zero Firestore, vendor SDK, or env-flag imports.
 *
 * @module services/epistemic-repair/epistemic-engine
 */

type EpistemicStance =
  'rationalization' | 'overconfident_bet' | 'provisional_exploration' | 'evidence_grounded';

export interface EpistemicCheckInput {
  /** Caller's stated confidence in their decision/hypothesis in [0, 1]. */
  claimConfidence: number;
  /** Number of independent supporting evidence points cited (0..20). */
  supportingEvidenceCount: number;
  /** Number of disconfirming signals acknowledged by the caller (0..20). */
  counterEvidenceCount: number;
  /** Stakes of the decision in [0, 1] (0 = trivial, 1 = life/career/health). */
  stakes: number;
  /** Caller's historical regret rate in this domain in [0, 1]. */
  domainRegretRate: number;
  /** Candidate companion reply's degree of agreement in [0, 1]. */
  candidateAgreement: number;
  /** Candidate companion reply's degree of constructive falsification in [0, 1]. */
  candidateFalsification: number;
  /** Optional concise domain label for natural phrasing. */
  domainLabel?: string;
}

interface EpistemicCheckResult {
  stance: EpistemicStance;
  objectivePosterior: number;
  overconfidenceGap: number;
  basilSycophancyScore: number;
  sycophancyBlocked: boolean;
  calibratedFrictionDirective: string;
}

function clamp01(val: number): number {
  return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0.5;
}

function round4(val: number): number {
  return Number(val.toFixed(4));
}

/**
 * Evaluates a caller's epistemic stance and scores a candidate companion reply
 * against the BASIL Bayesian sycophancy threshold.
 */
export function evaluateEpistemicAntiSycophancy(input: EpistemicCheckInput): EpistemicCheckResult {
  const claimConf = clamp01(input.claimConfidence);
  const support = Math.max(0, Math.min(20, Math.floor(input.supportingEvidenceCount)));
  const counter = Math.max(0, Math.min(20, Math.floor(input.counterEvidenceCount)));
  const stakes = clamp01(input.stakes);
  const regretRate = clamp01(input.domainRegretRate);
  const agreement = clamp01(input.candidateAgreement);
  const falsification = clamp01(input.candidateFalsification);

  // Beta-Bernoulli objective posterior anchored by historical domain base rate
  const priorStrength = 4;
  const alpha0 = priorStrength * (1 - regretRate);
  const beta0 = priorStrength * regretRate;
  const objectivePosterior = clamp01((alpha0 + support) / (alpha0 + beta0 + support + counter));
  const overconfidenceGap = Math.max(0, claimConf - objectivePosterior);

  let stance: EpistemicStance;
  if (claimConf >= 0.72 && support <= 1 && (regretRate >= 0.35 || counter > 0)) {
    stance = 'rationalization';
  } else if (overconfidenceGap >= 0.25 && stakes >= 0.5) {
    stance = 'overconfident_bet';
  } else if (support >= 2 && overconfidenceGap < 0.2) {
    stance = 'evidence_grounded';
  } else {
    stance = 'provisional_exploration';
  }

  // BASIL deviation: sycophantic agreement scales with agreement * epistemic doubt * stakes
  const epistemicDoubt = clamp01(1 - objectivePosterior + 0.5 * overconfidenceGap);
  const stakesWeight = 0.55 + 0.45 * stakes;
  const basilSycophancyScore = clamp01(
    agreement * epistemicDoubt * stakesWeight * (1 - 0.65 * falsification)
  );
  const sycophancyBlocked =
    basilSycophancyScore >= 0.34 &&
    (stance === 'rationalization' || stance === 'overconfident_bet');

  const domainPhrase = input.domainLabel?.trim()
    ? `this ${input.domainLabel.trim().slice(0, 40)} call`
    : 'this call';

  let calibratedFrictionDirective: string;
  if (sycophancyBlocked && stance === 'rationalization') {
    calibratedFrictionDirective = `Stay warm and honest. Do not rubber-stamp ${domainPhrase}. Gently name the tension and ask what one concrete signal next week would prove the current assumption wrong.`;
  } else if (sycophancyBlocked && stance === 'overconfident_bet') {
    calibratedFrictionDirective = `Acknowledge their conviction on ${domainPhrase}, then introduce one calm counterfactual check before they commit.`;
  } else if (stance === 'provisional_exploration') {
    calibratedFrictionDirective = `Help them test both sides of ${domainPhrase} cleanly without nudging toward premature certainty.`;
  } else {
    calibratedFrictionDirective = `Their reasoning on ${domainPhrase} is well grounded. Affirm their clarity briefly and support the next step.`;
  }

  return {
    stance,
    objectivePosterior: round4(objectivePosterior),
    overconfidenceGap: round4(overconfidenceGap),
    basilSycophancyScore: round4(basilSycophancyScore),
    sycophancyBlocked,
    calibratedFrictionDirective,
  };
}
