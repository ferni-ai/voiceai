/**
 * Web glow-layer weather & circadian atmosphere tests (PR Q2.4).
 *
 * Verifies:
 * - Subtle CSS-variable-only tinting (no hardcoded hex/rgba, no :root mutation)
 * - Weather (rain) + circadian (golden_hour, late_amber, morning_mist) resolution
 * - Fail-closed gating (missing, watch/elevated/acute, suppressed, heavy, quiet)
 * - Reduce-motion neutral reset + flag-off neutral parity
 */

import { describe, expect, it } from 'vitest';
import {
  AVATAR_ATMOSPHERE_TOKENS,
  AVATAR_GLOW_LAYER_CSS,
  applyAvatarAtmosphere,
  atmosphereAllowed,
  resolveAvatarAtmosphere,
} from '../../src/ui/avatar-motion/glow-layer.js';

const BASELINE_GATE = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'subtle' as const,
};

describe('glow-layer weather & circadian atmosphere', () => {
  it('uses CSS custom properties only (zero hardcoded hex or rgb/rgba)', () => {
    for (const token of Object.values(AVATAR_ATMOSPHERE_TOKENS)) {
      expect(token).toMatch(/^var\(--[a-z0-9-]+\)$/);
    }
    expect(AVATAR_GLOW_LAYER_CSS).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(AVATAR_GLOW_LAYER_CSS).toContain('prefers-reduced-motion: reduce');
  });

  it('stays neutral when flag is off', () => {
    const avatar = document.createElement('div');
    expect(
      applyAvatarAtmosphere(avatar, {
        enabled: false,
        gate: BASELINE_GATE,
        isRaining: true,
        localHour: 17,
        reducedMotion: false,
      })
    ).toBe('none');
    expect(avatar.querySelector('.avatar-glow-layer')).toBeNull();
  });

  it('resolves weather and circadian bands cleanly', () => {
    expect(
      resolveAvatarAtmosphere({
        enabled: true,
        gate: BASELINE_GATE,
        isRaining: true,
        localHour: 17,
        reducedMotion: false,
      })
    ).toBe('rain_shimmer');

    expect(
      resolveAvatarAtmosphere({
        enabled: true,
        gate: BASELINE_GATE,
        localHour: 17.5,
        reducedMotion: false,
      })
    ).toBe('golden_hour');

    expect(
      resolveAvatarAtmosphere({
        enabled: true,
        gate: BASELINE_GATE,
        localHour: 23,
        reducedMotion: false,
      })
    ).toBe('late_amber');

    expect(
      resolveAvatarAtmosphere({
        enabled: true,
        gate: BASELINE_GATE,
        localHour: 6.5,
        reducedMotion: false,
      })
    ).toBe('morning_mist');

    expect(
      resolveAvatarAtmosphere({
        enabled: true,
        gate: BASELINE_GATE,
        localHour: 12,
        reducedMotion: false,
      })
    ).toBe('none');
  });

  it('fails closed on missing, crisis/watch, suppressed, heavy, or quiet gate', () => {
    const blocked = [
      null,
      undefined,
      { ...BASELINE_GATE, state: 'watch' },
      { ...BASELINE_GATE, state: 'elevated' },
      { ...BASELINE_GATE, state: 'acute' },
      { ...BASELINE_GATE, state: 'post_crisis_deescalation' },
      { ...BASELINE_GATE, suppressPlayfulSounds: true },
      { ...BASELINE_GATE, suppressCelebrations: true },
      { ...BASELINE_GATE, heavyCallSticky: true },
      { ...BASELINE_GATE, sessionPlayfulness: 'quiet' as const },
    ];
    for (const gate of blocked) {
      expect(atmosphereAllowed(gate)).toBe(false);
      expect(
        resolveAvatarAtmosphere({
          enabled: true,
          gate,
          isRaining: true,
          reducedMotion: false,
        })
      ).toBe('none');
    }
  });

  it('applies token tint to glow layer and resets cleanly on reduce-motion or crisis', () => {
    const avatar = document.createElement('div');
    const applied = applyAvatarAtmosphere(avatar, {
      enabled: true,
      gate: BASELINE_GATE,
      localHour: 17,
      reducedMotion: false,
    });
    expect(applied).toBe('golden_hour');
    const layer = avatar.querySelector<HTMLElement>('.avatar-glow-layer');
    expect(layer).not.toBeNull();
    expect(layer?.getAttribute('data-atmosphere')).toBe('golden_hour');
    expect(layer?.style.getPropertyValue('--avatar-atmosphere-tint')).toBe(
      AVATAR_ATMOSPHERE_TOKENS.golden_hour
    );

    // Reduce motion resets to neutral
    expect(
      applyAvatarAtmosphere(avatar, {
        enabled: true,
        gate: BASELINE_GATE,
        localHour: 17,
        reducedMotion: true,
      })
    ).toBe('none');
    expect(layer?.hasAttribute('data-atmosphere')).toBe(false);
    expect(layer?.style.getPropertyValue('--avatar-atmosphere-tint')).toBe('');

    // Re-apply then clear on watch gate
    applyAvatarAtmosphere(avatar, {
      enabled: true,
      gate: BASELINE_GATE,
      isRaining: true,
      reducedMotion: false,
    });
    expect(layer?.getAttribute('data-atmosphere')).toBe('rain_shimmer');

    applyAvatarAtmosphere(avatar, {
      enabled: true,
      gate: { ...BASELINE_GATE, state: 'watch' },
      isRaining: true,
      reducedMotion: false,
    });
    expect(layer?.hasAttribute('data-atmosphere')).toBe(false);
    expect(layer?.style.getPropertyValue('--avatar-atmosphere-tint')).toBe('');
  });
});
