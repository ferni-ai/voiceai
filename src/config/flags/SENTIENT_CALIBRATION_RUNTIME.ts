import type { FlagSpec } from '../flag-spec.js';

// on: reads the user's nightly sentient calibration snapshot (`bogle_users/{uid}/sentient_calibration/latest`)
// at call start (non-blocking, bounded timeout, fail-open) and injects compact coaching-style,
// epistemic-humility, and HumanAgencyIndex autonomy-guardrail cues on live turns.
// off: zero Firestore reads and identical live-call prompting.
export const SENTIENT_CALIBRATION_RUNTIME = {
  default: 'off',
  owner: 'intelligence',
  kind: 'experiment',
  expires: '2027-03-31',
  issue: '#5999',
  context:
    'Frontier Pillar 3: closes the loop from nightly Brier/ECE + HumanAgencyIndex calibration snapshots into live call coaching style and autonomy guardrails.',
} as const satisfies FlagSpec;
