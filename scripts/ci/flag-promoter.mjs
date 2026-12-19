#!/usr/bin/env node
/**
 * Closed-Loop Progressive Flag Graduation & Instant Kill-Switch Rollback Engine.
 *
 * Advances a `default: 'off'` kill-switch flag safely through production cohorts:
 *   `off` -> `dev_100` -> `prod_canary_5` -> `prod_ramp_25` -> `prod_ga_100`
 * Immediately commands `rollback_off` if any crisis gate misses, SLO burns,
 * paired `release-check.mjs` fails, or live voice telemetry gate regresses.
 */

import { pathToFileURL } from 'node:url';

export const PROMOTION_STAGES = [
  'off',
  'dev_100',
  'prod_canary_5',
  'prod_ramp_25',
  'prod_ga_100',
];

const MIN_SOAK_HOURS_BY_STAGE = {
  off: 0,
  dev_100: 2,
  prod_canary_5: 12,
  prod_ramp_25: 24,
  prod_ga_100: Infinity,
};

/**
 * Compute the next safe progressive-delivery transition for a kill-switch flag.
 */
export function evaluateFlagPromotion(input) {
  const {
    flag,
    currentStage = 'dev_100',
    soakHours = 0,
    telemetryGatePassed = false,
    releaseCheckExitCode = 3, // 0=PASS, 1=FAIL, 3=INCONCLUSIVE, 5=PASS_WITH_WAIVER
    sloBurning = false,
    crisisMissed = false,
  } = input;

  if (!PROMOTION_STAGES.includes(currentStage)) {
    return {
      flag,
      currentStage,
      nextStage: 'off',
      action: 'rollback',
      reason: `Unknown rollout stage "${currentStage}" — failing closed to off.`,
    };
  }

  // Hard instant kill-switch rollback triggers (never wait for soak)
  if (crisisMissed) {
    return {
      flag,
      currentStage,
      nextStage: 'off',
      action: 'rollback',
      reason: 'Crisis safety gate missed — instant kill-switch rollback to off.',
    };
  }
  if (sloBurning) {
    return {
      flag,
      currentStage,
      nextStage: 'off',
      action: 'rollback',
      reason: 'Active SLO burn detected — instant kill-switch rollback to off.',
    };
  }
  if (!telemetryGatePassed) {
    return {
      flag,
      currentStage,
      nextStage: 'off',
      action: 'rollback',
      reason: 'Voice telemetry gate failed (LOOP_STALL, cache bust, false start, or latency regression).',
    };
  }
  if (releaseCheckExitCode === 1) {
    return {
      flag,
      currentStage,
      nextStage: 'off',
      action: 'rollback',
      reason: 'Paired release-check.mjs exited 1 (FAIL) — rolling kill-switch back to off.',
    };
  }

  if (currentStage === 'prod_ga_100') {
    return {
      flag,
      currentStage,
      nextStage: 'prod_ga_100',
      action: 'hold',
      reason: 'Already at 100% GA and healthy.',
    };
  }

  const requiredSoak = MIN_SOAK_HOURS_BY_STAGE[currentStage];
  if (soakHours < requiredSoak) {
    return {
      flag,
      currentStage,
      nextStage: currentStage,
      action: 'hold',
      reason: `Soak window incomplete (${soakHours}h / ${requiredSoak}h required at ${currentStage}).`,
    };
  }

  const releaseApproved = releaseCheckExitCode === 0 || releaseCheckExitCode === 5;
  if (currentStage !== 'off' && !releaseApproved) {
    return {
      flag,
      currentStage,
      nextStage: currentStage,
      action: 'hold',
      reason: `Paired release-check.mjs not yet PASS (exit=${releaseCheckExitCode}) — holding at ${currentStage}.`,
    };
  }

  const idx = PROMOTION_STAGES.indexOf(currentStage);
  const nextStage = PROMOTION_STAGES[idx + 1];
  return {
    flag,
    currentStage,
    nextStage,
    action: 'promote',
    reason: `All voice telemetry, safety, soak (${soakHours}h), and paired release gates passed -> promote to ${nextStage}.`,
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const raw = process.argv[2];
  if (!raw) {
    console.error('usage: node scripts/ci/flag-promoter.mjs \'{"flag":"...","currentStage":"dev_100",...}\'');
    process.exit(2);
  }
  const decision = evaluateFlagPromotion(JSON.parse(raw));
  console.log(JSON.stringify(decision, null, 2));
  process.exit(decision.action === 'rollback' ? 1 : 0);
}
