import { afterEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => [] as Array<{ level: string; args: unknown[] }>);

vi.mock('../../../utils/safe-logger.js', () => ({
  createLogger: () => ({
    debug: (...args: unknown[]) => logCalls.push({ level: 'debug', args }),
    info: (...args: unknown[]) => logCalls.push({ level: 'info', args }),
    warn: (...args: unknown[]) => logCalls.push({ level: 'warn', args }),
    error: (...args: unknown[]) => logCalls.push({ level: 'error', args }),
  }),
}));

import { SIGNATURE_QUIRK_PERSONA_IDS } from '../../../personas/bundles/signature-quirks.js';
import { FERNI_MOTIF_SPEC, PERSONA_THINKING_TEXTURES } from '../../shared/reaction-clips.js';
import {
  createPresenceSignatureSelector,
  personaSignatureQuirksEnabled,
  tuneAudio,
} from '../presence-tune.js';
import type { PlayfulGateSnapshot } from '../quirk-gate.js';

const ENV_ON = { PERSONA_SIGNATURE_QUIRKS: 'on' } as const;
const ENV_OFF = { PERSONA_SIGNATURE_QUIRKS: 'off' } as const;

const OPEN_SNAPSHOT: PlayfulGateSnapshot = {
  state: 'none',
  suppressPlayfulSounds: false,
  suppressCelebrations: false,
  heavyCallSticky: false,
  sessionPlayfulness: 'subtle',
  audienceScope: 'solo_verified_owner',
};

const samplePcm = (): ArrayBuffer => new Int16Array(2400).fill(1200).buffer;

afterEach(() => {
  logCalls.length = 0;
});

describe('presence-tune: 4-Note Ferni Motif & Organic Persona Thinking Textures', () => {
  it('defines the real human-hummed 4-note C4-D4-G4-E4 motif at -20 dBFS with zero synthetic paths', () => {
    expect(FERNI_MOTIF_SPEC.notes).toEqual(['C4', 'D4', 'G4', 'E4']);
    expect(FERNI_MOTIF_SPEC.targetRmsDbfs).toBe(-20);
    expect(FERNI_MOTIF_SPEC.maxCallsInterval).toBe(10);
    expect(FERNI_MOTIF_SPEC.renderSource).toBe('human_hummed_voice');

    // Every canonical persona has an organic voice-rendered thinking texture (zero synthetic beeps).
    for (const personaId of SIGNATURE_QUIRK_PERSONA_IDS) {
      const texture = PERSONA_THINKING_TEXTURES[personaId];
      expect(texture, `missing thinking texture for ${personaId}`).toBeDefined();
      expect(['voice_rendered', 'recorded_foley']).toContain(texture?.renderSource);
      expect(texture?.takes.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('maintains byte-identical flag-off parity when PERSONA_SIGNATURE_QUIRKS is off or unset', () => {
    expect(personaSignatureQuirksEnabled({})).toBe(false);
    expect(personaSignatureQuirksEnabled(ENV_OFF)).toBe(false);
    expect(personaSignatureQuirksEnabled(ENV_ON)).toBe(true);

    const selector = createPresenceSignatureSelector();
    selector.beginCall();
    expect(
      selector.selectMotif({
        personaId: 'ferni',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_OFF,
      })
    ).toMatchObject({ played: false, reason: 'disabled', pcm: null });

    expect(
      selector.selectThinkingTexture({
        personaId: 'peter-john',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_OFF,
      })
    ).toMatchObject({ played: false, reason: 'disabled', pcm: null });

    expect(tuneAudio('motif:ferni-motif-4note', samplePcm, ENV_OFF)).toBeNull();
    expect(tuneAudio('motif:ferni-motif-4note', samplePcm, ENV_ON)).not.toBeNull();
    expect(logCalls).toHaveLength(0);
  });

  it('enforces 1-per-10-calls scarcity across 10 consecutive calls and re-enables on call 11', () => {
    const selector = createPresenceSignatureSelector();
    let playsInFirstTen = 0;

    for (let call = 1; call <= 10; call += 1) {
      selector.beginCall();
      const res = selector.selectMotif({
        personaId: 'ferni',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      });
      if (call === 1) {
        expect(res.played).toBe(true);
        expect(res.kind).toBe('ferni_motif');
        expect(res.notes).toEqual(['C4', 'D4', 'G4', 'E4']);
        expect(res.targetRmsDbfs).toBe(-20);
        expect(res.renderSource).toBe('human_hummed_voice');
        playsInFirstTen += 1;
      } else {
        expect(res.played).toBe(false);
        expect(res.reason).toBe('scarcity_cap');
      }
    }
    expect(playsInFirstTen).toBe(1);

    // Call 11 (10 calls after call 1) -> eligible again.
    selector.beginCall();
    const eleventh = selector.selectMotif({
      personaId: 'ferni',
      snapshot: OPEN_SNAPSHOT,
      getTake: samplePcm,
      env: ENV_ON,
    });
    expect(eleventh.played).toBe(true);
    expect(eleventh.reason).toBe('ok');
  });

  it('never synthesizes fallback oscillator/beep PCM when voice asset is missing', () => {
    const selector = createPresenceSignatureSelector();
    selector.beginCall();

    const missingMotif = selector.selectMotif({
      personaId: 'ferni',
      snapshot: OPEN_SNAPSHOT,
      getTake: () => null,
      env: ENV_ON,
    });
    expect(missingMotif).toMatchObject({ played: false, reason: 'asset_missing', pcm: null });

    const missingTexture = selector.selectThinkingTexture({
      personaId: 'alex-chen',
      snapshot: OPEN_SNAPSHOT,
      getTake: () => null,
      env: ENV_ON,
    });
    expect(missingTexture).toMatchObject({ played: false, reason: 'asset_missing', pcm: null });

    // Missing assets must not consume scarcity budget; once rendered, call 1 can still play.
    expect(
      selector.selectMotif({
        personaId: 'ferni',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).played
    ).toBe(true);
  });

  it('fails closed on non-none states, suppression flags, non-ferni motif requests, and isolates instances', () => {
    const a = createPresenceSignatureSelector();
    const b = createPresenceSignatureSelector();
    a.beginCall();
    b.beginCall();

    expect(
      a.selectMotif({
        personaId: 'alex-chen',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).reason
    ).toBe('persona_mismatch');

    const blockedSnapshots: ReadonlyArray<PlayfulGateSnapshot | null | undefined> = [
      undefined,
      null,
      { ...OPEN_SNAPSHOT, state: 'watch' },
      { ...OPEN_SNAPSHOT, state: 'acute' },
      { ...OPEN_SNAPSHOT, suppressPlayfulSounds: true },
      { ...OPEN_SNAPSHOT, heavyCallSticky: true },
      { ...OPEN_SNAPSHOT, sessionPlayfulness: 'quiet' },
    ];
    for (const snapshot of blockedSnapshots) {
      expect(
        a.selectMotif({ personaId: 'ferni', snapshot, getTake: samplePcm, env: ENV_ON }).reason
      ).toBe('gate_blocked');
      expect(
        a.selectThinkingTexture({
          personaId: 'peter-john',
          snapshot,
          getTake: samplePcm,
          env: ENV_ON,
        }).reason
      ).toBe('gate_blocked');
    }

    // Consuming on instance A must not affect instance B (zero module-level mutable state).
    expect(
      a.selectMotif({
        personaId: 'ferni',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).played
    ).toBe(true);
    expect(
      b.selectMotif({
        personaId: 'ferni',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).played
    ).toBe(true);
  });

  it('enforces persona thinking texture scarcity (max 1 per 5 calls) and logs zero PII', () => {
    const selector = createPresenceSignatureSelector();
    selector.beginCall();

    const first = selector.selectThinkingTexture({
      personaId: 'peter-john',
      snapshot: OPEN_SNAPSHOT,
      getTake: samplePcm,
      rng: () => 0,
      env: ENV_ON,
    });
    expect(first.played).toBe(true);
    expect(first.kind).toBe('persona_thinking_texture');
    expect(first.renderSource).toBe('voice_rendered');
    expect(first.label).toBe(PERSONA_THINKING_TEXTURES['peter-john']?.takes[0]);

    // Calls 2..5 blocked for peter-john, while maya-santos stays independently eligible.
    selector.beginCall();
    expect(
      selector.selectThinkingTexture({
        personaId: 'peter-john',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).reason
    ).toBe('scarcity_cap');
    expect(
      selector.selectThinkingTexture({
        personaId: 'maya-santos',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).played
    ).toBe(true);

    // Advance to call 6 (5 calls after call 1) -> peter-john eligible again.
    selector.beginCall(); // 3
    selector.beginCall(); // 4
    selector.beginCall(); // 5
    selector.beginCall(); // 6
    expect(
      selector.selectThinkingTexture({
        personaId: 'peter-john',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        env: ENV_ON,
      }).played
    ).toBe(true);

    // Logs contain only structured metadata (zero userId/transcript fields).
    const serialized = JSON.stringify(logCalls);
    expect(serialized).not.toContain('userId');
    expect(serialized).not.toContain('transcript');
  });

  it('fails closed when the caller explicitly asks for serious mode', () => {
    const selector = createPresenceSignatureSelector();
    selector.beginCall();
    expect(
      selector.selectMotif({
        personaId: 'ferni',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        lastUserUtterance: 'Let us stay in serious mode today',
        env: ENV_ON,
      })
    ).toMatchObject({ played: false, reason: 'gate_blocked' });
    expect(
      selector.selectThinkingTexture({
        personaId: 'maya-santos',
        snapshot: OPEN_SNAPSHOT,
        getTake: samplePcm,
        lastUserUtterance: 'No jokes today please',
        env: ENV_ON,
      })
    ).toMatchObject({ played: false, reason: 'gate_blocked' });
  });
});
