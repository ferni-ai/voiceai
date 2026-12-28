import type { FlagSpec } from '../flag-spec.js';

// What the LATENCY_ARM_PERCENT treatment arm sets for its calls: space-separated FLAG=value words, each a COHORT_FLAGS name and one of its values ("PREEMPT_STABLE_CONTEXT=defer CALLER_SELF_REPAIR=on"). off (or unset): PREEMPT_STABLE_CONTEXT=on, as before (services/platform/latency-arm.ts).
export const LATENCY_ARM_FLAGS = {
  default: 'off',
  owner: 'voice',
  kind: 'config',
} as const satisfies FlagSpec;
