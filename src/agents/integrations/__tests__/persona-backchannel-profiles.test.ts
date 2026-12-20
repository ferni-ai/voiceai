import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioFrame } from '@livekit/rtc-node';

import {
  BACKCHANNEL_POLICY,
  decideBackchannel,
  NEUTRAL_BACKCHANNELS,
  personaBackchannelProfile,
  pickBackchannel,
  SOFT_BACKCHANNELS,
} from '../backchannel-policy.js';
import { initializeLiveBackchanneling } from '../live-backchanneling-integration.js';
import { PERSONA_BACKCHANNEL_PROFILES } from '../persona-backchannel-profiles.js';
import { backchannelsFor } from '../../shared/reaction-clips.js';

function synthFrame(loud: boolean, tick: number): AudioFrame {
  const data = new Int16Array(160);
  if (loud) {
    for (let i = 0; i < 160; i++) data[i] = Math.round(12000 * Math.sin((tick * 160 + i) / 6));
  }
  return new AudioFrame(data, 16000, 1, 160);
}

describe('personaBackchannelProfile & persona-native backchanneling', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  it('returns default Ferni cadence and pools when TEAM_VOICES is off', () => {
    for (const id of ['alex-chen', 'maya-santos', 'peter-john', 'jordan-taylor', 'nayan-patel']) {
      const profile = personaBackchannelProfile(id, { TEAM_VOICES: 'off' });
      expect(profile.policy).toEqual(BACKCHANNEL_POLICY);
      expect(profile.neutral).toEqual(NEUTRAL_BACKCHANNELS);
      expect(profile.soft).toEqual(SOFT_BACKCHANNELS);
    }
  });

  it('activates persona-specific clip pools when TEAM_VOICES=on', () => {
    const env = { TEAM_VOICES: 'on' };
    expect(pickBackchannel(false, null, () => 0, 'alex-chen', env)).toBe('Got it');
    expect(pickBackchannel(false, null, () => 0, 'peter-john', env)).toBe('Interesting');
    expect(pickBackchannel(false, null, () => 0, 'jordan-taylor', env)).toBe('Uh-huh');
    expect(pickBackchannel(false, 'Mm', () => 0, 'nayan-patel', env)).toBe('Yes');
    expect(pickBackchannel(true, 'Mm', () => 0.99, 'maya-santos', env)).toBe('I hear you');
  });

  it('gives Nayan a spacious cadence and Jordan a lively cadence under decideBackchannel', () => {
    const env = { TEAM_VOICES: 'on' };
    const nayan = personaBackchannelProfile('nayan-patel', env);
    const jordan = personaBackchannelProfile('jordan-taylor', env);

    const moment = {
      turnCount: 3,
      userSpeakingMs: 4000,
      sinceLastBackchannelMs: 6000,
      sinceAgentSpokeMs: 4000,
      agentSpeaking: false,
      partialTranscript: 'I was thinking about how the week went',
      emotional: false,
    };

    // At 6s since last backchannel (jittered at mid-point 0.5 -> 1.0x):
    // Nayan (9s min interval) holds space; Jordan (4.2s min interval) responds.
    expect(decideBackchannel(moment, () => 0.5, nayan.policy)).toEqual({
      play: false,
      reason: 'too_soon',
    });
    expect(decideBackchannel(moment, () => 0.5, jordan.policy)).toEqual({ play: true });
  });

  it('keeps every persona neutral and soft clip inside backchannelsFor(personaId)', () => {
    for (const [personaId, profile] of Object.entries(PERSONA_BACKCHANNEL_PROFILES)) {
      const rendered = new Set(backchannelsFor(personaId));
      for (const token of [...profile.neutral, ...profile.soft]) {
        expect(rendered.has(token), `${personaId} missing rendered clip "${token}"`).toBe(true);
      }
    }
  });

  it('keeps soft pools free of upbeat exclamations for emotional and heavy turns', () => {
    for (const [personaId, profile] of Object.entries(PERSONA_BACKCHANNEL_PROFILES)) {
      for (const token of profile.soft) {
        expect(token.includes('!'), `${personaId} soft clip "${token}" must not have !`).toBe(
          false
        );
      }
    }
  });

  it('plays Alex-specific clips through initializeLiveBackchanneling when TEAM_VOICES=on', () => {
    vi.useFakeTimers({ now: 2_000_000 });
    vi.stubEnv('TEAM_VOICES', 'on');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const played: string[] = [];
    const bc = initializeLiveBackchanneling(
      'alex-live-bc-test',
      'alex-chen',
      {} as never,
      () => false,
      { playClip: (text) => (played.push(text), true) }
    );
    bc.onNewTurn();
    for (let t = 0; t < 340; t++) {
      vi.advanceTimersByTime(10);
      bc.processAudioFrame(synthFrame(t < 300, t));
    }
    bc.cleanup();
    expect(played).toEqual(['Got it']);
  });
});
