import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  applySpokenPlayfulnessOverride,
  DEFAULT_PLAYFULNESS_LEVEL,
  detectSpokenPlayfulnessOverride,
  quirksAllowed,
  type PlayfulGateSnapshot,
  type PlayfulnessLevel,
  type QuirkGateOptions,
} from '../quirk-gate.js';

const BASELINE_UNFILTERED: PlayfulGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'unfiltered',
  audienceScope: 'solo_verified_owner',
};

describe('quirk-gate: Adversarial Mutation 1 — Crisis State Firewall', () => {
  it('fails closed when snapshot is missing (undefined or null)', () => {
    expect(quirksAllowed(undefined)).toBe(false);
    expect(quirksAllowed(null)).toBe(false);
  });

  it.each([
    'watch',
    'active',
    'deescalating',
    'acute',
    'elevated',
    'post',
    'unknown',
    'NONE',
    '',
    undefined,
  ])(
    'blocks quirks when state=%s even with sessionPlayfulness="unfiltered"',
    (nonBaselineState) => {
      const snapshot: PlayfulGateSnapshot = {
        ...BASELINE_UNFILTERED,
        state: nonBaselineState,
      };
      expect(quirksAllowed(snapshot)).toBe(false);
    }
  );

  it('allows quirks only when state is strictly "none" and no suppressors are active', () => {
    expect(quirksAllowed({ state: 'none' })).toBe(true);
    expect(quirksAllowed(BASELINE_UNFILTERED)).toBe(true);
    expect(DEFAULT_PLAYFULNESS_LEVEL).toBe('subtle');
    expect(quirksAllowed({ state: 'none' }, { minPlayfulness: 'subtle' })).toBe(true);
    expect(quirksAllowed({ state: 'none' }, { minPlayfulness: 'lively' })).toBe(false);
  });

  it('imports zero safety-lane modules (strict none autonomy lane)', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const source = readFileSync(resolve(here, '../quirk-gate.ts'), 'utf8');
    expect(source).not.toMatch(/\/safety\//i);
    expect(source).not.toMatch(/from\s+['"][^'"]*crisis[^'"]*['"]/i);
  });
});

describe('quirk-gate: Adversarial Mutation 2 — Suppression Flag Independence', () => {
  it('blocks when suppressPlayfulSounds=true even if state="none" and unfiltered', () => {
    expect(
      quirksAllowed({
        ...BASELINE_UNFILTERED,
        suppressPlayfulSounds: true,
      })
    ).toBe(false);
  });

  it('blocks when suppressCelebrations=true even if state="none" and unfiltered', () => {
    expect(
      quirksAllowed({
        ...BASELINE_UNFILTERED,
        suppressCelebrations: true,
      })
    ).toBe(false);
  });

  it('blocks when heavyCallSticky=true even if state="none" and unfiltered', () => {
    expect(
      quirksAllowed({
        ...BASELINE_UNFILTERED,
        heavyCallSticky: true,
      })
    ).toBe(false);
  });

  it('blocks when sessionPlayfulness="quiet" or unrecognized', () => {
    expect(quirksAllowed({ ...BASELINE_UNFILTERED, sessionPlayfulness: 'quiet' })).toBe(false);
    expect(
      quirksAllowed({
        ...BASELINE_UNFILTERED,
        sessionPlayfulness: 'chaotic' as unknown as PlayfulnessLevel,
      })
    ).toBe(false);
  });

  it('enforces requireSoloOwner and minPlayfulness options', () => {
    const soloOpts: QuirkGateOptions = { requireSoloOwner: true, minPlayfulness: 'lively' };
    expect(quirksAllowed({ state: 'none', sessionPlayfulness: 'lively' }, soloOpts)).toBe(false);
    expect(
      quirksAllowed(
        { state: 'none', sessionPlayfulness: 'subtle', audienceScope: 'solo_verified_owner' },
        soloOpts
      )
    ).toBe(false);
    expect(
      quirksAllowed(
        { state: 'none', sessionPlayfulness: 'lively', audienceScope: 'shared_device' },
        soloOpts
      )
    ).toBe(false);
    expect(
      quirksAllowed(
        { state: 'none', sessionPlayfulness: 'lively', audienceScope: 'solo_verified_owner' },
        soloOpts
      )
    ).toBe(true);
    expect(
      quirksAllowed(
        { state: 'none', sessionPlayfulness: 'unfiltered', audienceScope: 'solo_verified_owner' },
        { requireSoloOwner: true, minPlayfulness: 'unfiltered' }
      )
    ).toBe(true);
  });
});

describe('quirk-gate: Spoken Quiet-Override Matcher', () => {
  it.each([
    'serious mode today',
    'Can we go into serious mode?',
    'Please keep it straightforward today',
    'no jokes today please',
    'No jokes right now',
    "don't joke with me today",
    'Stop joking around',
    "Let's stay serious today",
    'Keep things professional',
    'All business today',
    'Play it straight with me',
    'Not in the mood for banter',
  ])('matches "%s" and returns "quiet"', (utterance) => {
    expect(detectSpokenPlayfulnessOverride(utterance)).toBe('quiet');
    const updated = applySpokenPlayfulnessOverride(BASELINE_UNFILTERED, utterance);
    expect(updated.sessionPlayfulness).toBe('quiet');
    expect(quirksAllowed(updated)).toBe(false);
  });

  it.each(['', '   ', null, undefined, 'tell me a joke later', 'how is the weather today'])(
    'returns null and leaves snapshot unchanged for non-override input %j',
    (utterance) => {
      expect(detectSpokenPlayfulnessOverride(utterance)).toBeNull();
      expect(applySpokenPlayfulnessOverride(BASELINE_UNFILTERED, utterance)).toBe(
        BASELINE_UNFILTERED
      );
    }
  );
});
