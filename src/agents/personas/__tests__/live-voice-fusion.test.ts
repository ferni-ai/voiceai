import type { llm } from '@livekit/agents';
import { afterEach, describe, expect, it } from 'vitest';
import { noteCrisisRisk, resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import type { VoiceEmotionResult } from '../../../speech/audio-prosody.js';
import { minorCareNote, resetMinorCare } from '../../../utils/minor-care.js';
import { friendNotes } from '../friend-tease.js';
import { supportHeld } from '../turn-candor.js';

function makeCtx(userTurns: string[]): llm.ChatContext {
  return {
    items: userTurns.map((textContent) => ({
      type: 'message',
      role: 'user',
      textContent,
    })),
  } as unknown as llm.ChatContext;
}

function makeSadVoiceEmotion(): VoiceEmotionResult {
  return {
    primary: 'sad',
    confidence: 0.85,
    valence: -0.65,
    arousal: -0.4,
    dominance: -0.3,
    stressLevel: 0.78,
    anxietyMarkers: true,
    prosody: {
      pitchMean: 130,
      pitchVariance: 8,
      pitchRange: 30,
      pitchContour: 'flat',
      energyMean: -26,
      energyVariance: 2,
      energyPeaks: 1,
      speechRate: 2.5,
      pauseDuration: 700,
      pauseFrequency: 14,
      jitter: 0.02,
      shimmer: 0.04,
      breathiness: 0.5,
      utteranceDuration: 2200,
      speakingRatio: 0.5,
    },
    sampleCount: 1,
    processingTimeMs: 4,
  };
}

describe('Wire 1 — Live Voice Turn & Prosody Fusion (via friendNotes)', () => {
  afterEach(() => {
    resetCrisisCallRisk();
    resetMinorCare();
  });

  it('is byte-identical when FRONTIER_LIVE_VOICE_FUSION is off', () => {
    const ctx = makeCtx(["I'm fine"]);
    const session = {
      userData: { userId: 'u_off', voiceEmotion: makeSadVoiceEmotion() },
    };
    expect(friendNotes(ctx, session, "I'm fine", false, {})).toEqual(['']);
  });

  it('surfaces live alliance micro-rupture repair on real chatCtx + voiceEmotion with zero synthetic fields', () => {
    const env = { FRONTIER_LIVE_VOICE_FUSION: 'on' };
    const ctx = makeCtx([
      'I have been trying to figure out how to restructure the engineering team this quarter without burning anyone out.',
      'Sure, fine, thanks.',
    ]);
    const session = {
      userData: {
        userId: 'u_rupture',
        voiceEmotion: makeSadVoiceEmotion(),
      },
    };
    const notes = friendNotes(ctx, session, 'Sure, fine, thanks.', false, env);
    expect(notes.length).toBe(2);
    expect(notes[1]?.toLowerCase()).toMatch(/pause|repair|back up|advice|warm/);
  });

  it('triggers withdrawal rupture on 3-word curt shutdown even without voiceEmotion', () => {
    const env = { FRONTIER_LIVE_VOICE_FUSION: 'on' };
    const ctx = makeCtx([
      'I have been trying to figure out how to restructure the engineering team this quarter without burning anyone out.',
      'Sure, fine, thanks.',
    ]);
    const session = { userData: { userId: 'u_rupture_text_only' } };
    const notes = friendNotes(ctx, session, 'Sure, fine, thanks.', false, env);
    expect(notes.length).toBe(2);
    expect(notes[1]?.toLowerCase()).toMatch(/pull-back|pause advice/);
  });

  it('does not trigger withdrawal rupture on a warm close with positive vocal valence', () => {
    const env = { FRONTIER_LIVE_VOICE_FUSION: 'on' };
    const ctx = makeCtx([
      'I have been trying to figure out how to restructure the engineering team this quarter without burning anyone out.',
      'Okay, got it, thanks!',
    ]);
    const warmVoice = {
      ...makeSadVoiceEmotion(),
      primary: 'happy' as const,
      valence: 0.8,
      stressLevel: 0.15,
      anxietyMarkers: false,
    };
    const session = { userData: { userId: 'u_warm_close', voiceEmotion: warmVoice } };
    expect(friendNotes(ctx, session, 'Okay, got it, thanks!', false, env)).toEqual(['']);
  });

  it('delegates live voice/text masking to canonical voice-mismatch.ts with stress pacing cue', () => {
    const env = { FRONTIER_LIVE_VOICE_FUSION: 'on' };
    const ctx = makeCtx(["I'm fine"]);
    const session = {
      userData: { userId: 'u_mask', voiceEmotion: makeSadVoiceEmotion() },
    };
    const notes = friendNotes(ctx, session, "I'm fine", false, env);
    expect(notes.length).toBe(2);
    expect(notes[1]).toContain('Acknowledge without pushing');
  });

  it('surfaces calibrated epistemic friction on high-stakes unhedged certainty', () => {
    const env = { FRONTIER_LIVE_VOICE_FUSION: 'on' };
    const text = "I'm 100% sure I should quit my job and invest all my savings into this tomorrow.";
    const ctx = makeCtx([text]);
    const session = { userData: { userId: 'u_epistemic' } };
    const notes = friendNotes(ctx, session, text, false, env);
    expect(notes.length).toBe(2);
    expect(notes[1]?.length).toBeGreaterThan(20);
  });

  it('fails closed on crisis, crisisRisk, heavy moment, support hold, and minor hold', () => {
    const env = { FRONTIER_LIVE_VOICE_FUSION: 'on', MINOR_CARE: 'on' };
    const text = "I'm fine";
    const sad = makeSadVoiceEmotion();

    // 1. Direct crisis flag
    expect(
      friendNotes(
        makeCtx([text]),
        { userData: { userId: 'u1', voiceEmotion: sad } },
        text,
        true,
        env
      )
    ).toEqual(['']);

    // 2. Call-level crisisRisk
    const crisisSession = {
      userData: { userId: 'u2', voiceEmotion: sad, services: { sessionId: 'sess-crisis-w1' } },
    };
    noteCrisisRisk('sess-crisis-w1');
    expect(friendNotes(makeCtx([text]), crisisSession, text, false, env)).toEqual(['']);
    resetCrisisCallRisk();

    // 3. Heavy moment (grief)
    const heavyCtx = makeCtx(['My dad died last week', text]);
    expect(
      friendNotes(heavyCtx, { userData: { userId: 'u3', voiceEmotion: sad } }, text, false, env)
    ).toEqual(['']);

    // 4. Support hold
    const supportSession = { userData: { userId: 'u4', voiceEmotion: sad } };
    supportHeld(supportSession, 'my dad is in the hospital', true);
    expect(friendNotes(makeCtx([text]), supportSession, text, false, env)).toEqual(['']);

    // 5. Minor-held session
    const minorSession = {
      userData: { userId: 'u5', voiceEmotion: sad, services: { sessionId: 'sess-minor-w1' } },
    };
    minorCareNote('sess-minor-w1', "I'm 14 years old and in middle school", {
      careful: false,
      env,
    });
    expect(friendNotes(makeCtx([text]), minorSession, text, false, env)).toEqual(['']);
  });
});
