import type { FlagSpec } from '../flag-spec.js';

// on: attaches baseline-calibrated AcousticAffectVector (services/emotion-analysis/domain/acoustic-affect-vector.ts)
// to BackgroundTurnVoice in agents/multi-agent/background-voice-emotion.ts.
// off: existing BackgroundTurnVoice output with no acousticAffect vector.
export const MULTIMODAL_AFFECT_ATTUNEMENT = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6036',
} as const satisfies FlagSpec;
