/**
 * IOS_EMOTIONAL_HAPTICS is the registry entry for the iOS felt-presence CoreHaptics cues
 * (apps/ios-native/Packages/FerniDesign/Sources/FerniDesign/Haptics.swift). The iOS app reads
 * Info.plist key `FerniEmotionalHaptics`, not the server registry, so nothing else fails if this
 * entry is deleted or changed: the flags:expiry check only looks at entries a change adds or edits.
 * This pins it: off, owned by voice, an experiment with an expiry, tracked by #4562.
 */
import { describe, expect, it } from 'vitest';
import { FLAG_MANIFEST } from '../flag-manifest.js';

describe('IOS_EMOTIONAL_HAPTICS registry entry', () => {
  it('is registered off, owned by voice, as an experiment tracked by #4562 with an expiry', () => {
    expect(FLAG_MANIFEST).toHaveProperty('IOS_EMOTIONAL_HAPTICS');
    expect(FLAG_MANIFEST.IOS_EMOTIONAL_HAPTICS).toMatchObject({
      default: 'off',
      owner: 'voice',
      kind: 'experiment',
      expires: '2027-03-10',
      issue: '#4562',
    });
  });
});
