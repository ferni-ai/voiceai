import type { FlagSpec } from '../flag-spec.js';

// on: enables the 4 iOS felt-presence CoreHaptics cues (warmthSwell, earnedWinPop, groundingBreath, whisperTick) in Haptics.swift and CallFeedback.swift with >=45s cooldown, Reduce Motion, and fail-closed safety/suppression gating (mirrored on iOS by EmotionalHapticsFlag / Info.plist FerniEmotionalHaptics). Off: only the 7 utility cues fire.
export const IOS_EMOTIONAL_HAPTICS = {
  default: 'off',
  owner: 'voice',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: '#4562',
} as const satisfies FlagSpec;
