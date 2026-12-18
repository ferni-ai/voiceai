/**
 * Frontier v5 End-to-End Verification Suite:
 * 1. Sub-Second Preemptive Bridge (`PREEMPTIVE_SUBSECOND_BRIDGE`): pre-final clause tightening
 *    + trailing-tag false-start guard + zero chatCtx mutation.
 * 2. Breath-Valley Backchannel Arbiter (`RUST_BREATH_VALLEY_BACKCHANNEL`) + Human Micro-Speech
 *    Calibration (`HUMAN_MICRO_SPEECH_PROSODY`) + TurnBench Entrainment extraction.
 * 3. Audio-Native Rust Prosody Subtext Vector (`AUDIO_DIRECT_PROSODY_VECTOR`) wired through
 *    `withFrontierTurnNote` in `caller-turn.ts`.
 * 4. Full Frame Hub lifecycle + real side-track clip binding + strict flag-off no-op.
 */

import { llm } from '@livekit/agents';
import { describe, expect, it, vi } from 'vitest';
import type { PerceptionFrameReport } from '../../../speech/turn-taking/index.js';
import { withFrontierTurnNote } from '../../personas/caller-turn.js';
import {
  AudioProsodySubtextTracker,
  clearSessionProsodySubtext,
} from '../audio-prosody-subtext.js';
import { BreathValleyBackchannelArbiter } from '../breath-valley-backchannel.js';
import {
  attachFrontierV5FrameHub,
  bindBreathValleyClipPlayer,
  commitSessionProsodyTurn,
  feedFrontierV5Frame,
  getSessionRustTurnState,
} from '../frontier-v5-frame-hub.js';
import { getSessionRhythmCue, setSessionRhythmCue } from '../frontier-voice-runtime.js';
import { EventEmitter } from 'events';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { installPreemptiveSubsecondBridge } from '../preemptive-subsecond-bridge.js';
import { installSpeculativeTurnActuator } from '../speculative-turn-actuator.js';

function makePerceptionReport(
  overrides: Partial<PerceptionFrameReport> = {}
): PerceptionFrameReport {
  return {
    cleanedPcm: new Int16Array(320),
    pGenuine: 0.96,
    echoReturnLossDb: 28,
    lagMs: 24,
    isDoubleTalk: false,
    wouldSuppress: false,
    terminalF0SlopeHzPerS: -18,
    energyTrendDbPerS: -5.5,
    finalSyllableLengthening: 1.15,
    glottalCreakIndex: 0.12,
    hasTrailingInhale: false,
    silenceMs: 200,
    voicedMs: 2400,
    micProximityScore: 0.8,
    noiseFloorDb: -56,
    sceneEvent: null,
    entrainment: {
      tempoRatio: 1.0,
      gainTrimDb: 0,
      warmthShelfDb: 0,
      intimacyMode: false,
      callerEnergyDb: -22,
      callerSpeechRate: 2.7,
    },
    primarySpeakerScore: 0.92,
    isSecondarySpeaker: false,
    speakerEnrolled: true,
    ...overrides,
  };
}

describe('Frontier v5 Sub-Second Latency, Breath-Valley Presence & Rust Prosody E2E', () => {
  it('E2E 1: pre-tightens endpointing on stable punctuated interim BEFORE isFinal while holding setup clauses against 1-word false starts', () => {
    const emitter = new EventEmitter();
    const updates: unknown[] = [];
    const evals: Array<{ action: string; appliedMinDelayMs: number | null; reason: string }> = [];
    let lastSnap = { preTightenCount: 0, tagHoldCount: 0, resetCount: 0 };
    let nowMs = 1000;
    let rustState = { hasTrailingInhale: false, vapEndProb: 0.5 };
    const session: Parameters<typeof installPreemptiveSubsecondBridge>[0]['session'] =
      Object.assign(Object.create(null), {
        agentState: 'listening',
        updateOptions: (o: unknown) => updates.push(o),
      });
    const detach = installPreemptiveSubsecondBridge(
      {
        session,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId: 'sess-v5-bridge',
        userId: 'owner-1',
        cleanupFunctions: [],
      },
      () => rustState,
      { PREEMPTIVE_SUBSECOND_BRIDGE: 'on' },
      {
        now: () => nowMs,
        onEval: (ev, snap) => {
          evals.push(ev);
          lastSnap = snap;
        },
      }
    );
    expect(detach).not.toBeNull();

    // 1. Setup clause ("...onto my keyboard.") holds at 380 ms so trailing punchline ("Again.") does not cause false-start caption
    emitter.emit('user_input_transcribed', {
      transcript: 'Okay so my cat knocked water onto my keyboard.',
      isFinal: false,
    });
    expect(evals.at(-1)?.action).toBe('hold_for_tag');
    expect(evals.at(-1)?.appliedMinDelayMs).toBe(380);

    // 2. Trailing inhale from Rust also holds against premature cut
    emitter.emit('agent_state_changed', { newState: 'speaking' });
    nowMs = 2000;
    rustState = { hasTrailingInhale: true, vapEndProb: 0.5 };
    emitter.emit('user_input_transcribed', {
      transcript: 'I think we should probably head out soon.',
      isFinal: false,
    });
    expect(evals.at(-1)?.action).toBe('hold_for_tag');
    expect(evals.at(-1)?.reason).toBe('rust_trailing_inhale');

    // 3. Stable punctuated casual interim (>= 5 words, stable across >= 110 ms) pre-tightens to 120 ms BEFORE isFinal
    emitter.emit('agent_state_changed', { newState: 'speaking' });
    nowMs = 3000;
    rustState = { hasTrailingInhale: false, vapEndProb: 0.5 };
    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye while she did it.',
      isFinal: false,
    });
    expect(evals.at(-1)?.action).toBe('wait');

    nowMs = 3140;
    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye while she did it.',
      isFinal: false,
    });
    expect(evals.at(-1)?.action).toBe('pre_tighten');
    expect(evals.at(-1)?.appliedMinDelayMs).toBe(120);
    expect(lastSnap.preTightenCount).toBe(1);
    expect(lastSnap.tagHoldCount).toBe(2);
    detach?.();
  });

  it('E2E 2: locks backchannels strictly to 140-320 ms Rust breath valleys, aborts on speech resume within 80 ms, and calibrates persona micro-speech', () => {
    const arbiter = new BreathValleyBackchannelArbiter('ferni');

    // Never fires at legacy 900 ms extended pause (that caused bcSteppedOnRate: 1.0)
    const tooLate = arbiter.observeFrame({
      report: makePerceptionReport({ silenceMs: 920, voicedMs: 3200 }),
      nowMs: 10_000,
      agentSpeaking: false,
    });
    expect(tooLate.action).toBe('skip');

    // Arms inside 140-320 ms valley, then aborts if caller resumes within 80 ms guard window
    const armed1 = arbiter.observeFrame({
      report: makePerceptionReport({ silenceMs: 180, voicedMs: 2500, energyTrendDbPerS: -4.2 }),
      nowMs: 11_000,
      agentSpeaking: false,
    });
    expect(armed1.reason).toBe('armed_in_breath_valley');

    const aborted = arbiter.observeFrame({
      report: makePerceptionReport({ silenceMs: 0, voicedMs: 2600 }),
      nowMs: 11_040,
      agentSpeaking: false,
    });
    expect(aborted.action).toBe('abort_resumed');
    expect(arbiter.snapshot().abortedOnResumeCount).toBe(1);

    // Arms again in a true breath valley and fires after 80 ms guard window at ~260 ms offset
    arbiter.observeFrame({
      report: makePerceptionReport({ silenceMs: 180, voicedMs: 2800, hasTrailingInhale: true }),
      nowMs: 12_000,
      agentSpeaking: false,
    });
    const fired = arbiter.observeFrame({
      report: makePerceptionReport({ silenceMs: 260, voicedMs: 2800, hasTrailingInhale: true }),
      nowMs: 12_110,
      agentSpeaking: false,
    });
    expect(fired.action).toBe('fire');
    expect(fired.token).toBe('Mm');
    expect(fired.valleyOffsetMs).toBe(260);

    // Micro-speech directive steers playful moment to 12-22 words with natural [laughter] permission, skips lists
    const playful = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'My cat knocked a full glass of water onto my keyboard.',
      turnIndex: 2,
      env: { HUMAN_MICRO_SPEECH_PROSODY: 'on' },
    });
    expect(playful?.mood).toBe('playful');
    expect(playful?.allowLaughterTag).toBe(true);
    expect(playful?.cue).toContain('[laughter]');
    expect(playful?.cue).toContain('12-20');

    const detail = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: 'Give me three gift ideas for my sister.',
      turnIndex: 1,
      env: { HUMAN_MICRO_SPEECH_PROSODY: 'on' },
    });
    expect(detail).toBeNull();

    // Wired into speculative turn actuator when both flags on
    const updates: unknown[] = [];
    const specEmitter = new EventEmitter();
    const shapes: Array<{ minDelayMs: number | null; brevityApplied: boolean }> = [];
    const microSession: Parameters<typeof installSpeculativeTurnActuator>[0]['session'] =
      Object.assign(Object.create(null), {
        userData: { personaId: 'ferni' },
        updateOptions: (o: unknown) => updates.push(o),
      });
    installSpeculativeTurnActuator(
      {
        session: microSession,
        sessionWithEvents: specEmitter,
        sessionEventHandlers: [],
        sessionId: 'sess-v5-micro',
        userId: 'owner-1',
        cleanupFunctions: [],
      },
      { SPECULATIVE_PREWARM_ACTUATOR: 'on', HUMAN_MICRO_SPEECH_PROSODY: 'on' },
      (s) => shapes.push(s)
    );
    specEmitter.emit('user_input_transcribed', { transcript: 'Hey Ferni!', isFinal: true });
    specEmitter.emit('user_input_transcribed', {
      transcript: 'Biscuit chewed up my phone charger this morning.',
      isFinal: true,
    });
    expect(shapes.at(-1)?.brevityApplied).toBe(true);
    expect(getSessionRhythmCue('sess-v5-micro')).toContain('12-20');
    setSessionRhythmCue('sess-v5-micro', null);
  });

  it('E2E 3: extracts structured Rust prosody subtext (incongruent guarded vs amused) and injects it into caller-turn ChatContext', () => {
    const tracker = new AudioProsodySubtextTracker();
    // "I'm fine." spoken with flat F0, elevated creak, and quiet -30 dBFS energy
    for (let i = 0; i < 4; i++) {
      tracker.observeReport(
        makePerceptionReport({
          terminalF0SlopeHzPerS: -2,
          glottalCreakIndex: 0.44,
          entrainment: {
            tempoRatio: 0.88,
            gainTrimDb: -2,
            warmthShelfDb: 2,
            intimacyMode: true,
            callerEnergyDb: -30,
            callerSpeechRate: 1.9,
          },
        })
      );
    }
    const guarded = tracker.summarize("I'm fine.", { AUDIO_DIRECT_PROSODY_VECTOR: 'on' });
    expect(guarded?.label).toBe('incongruent_guarded');
    expect(guarded?.summary).toContain('incongruent_guarded');
    expect(guarded?.summary).toContain('-30 dBFS');

    // Flag off returns null
    expect(tracker.summarize("I'm fine.", {})).toBeNull();
  });

  it('E2E 4: full Frontier v5 Frame Hub binds live Rust frames -> clip playback + prosody turn injection + clean teardown', () => {
    const session = { id: 'live-sess-v5' };
    const sessionId = 'frontier-v5-hub-test';
    const played: string[] = [];
    const cancelClip = vi.fn();

    const detach = attachFrontierV5FrameHub({
      session,
      sessionId,
      personaId: 'maya-santos',
      env: {
        RUST_BREATH_VALLEY_BACKCHANNEL: 'on',
        AUDIO_DIRECT_PROSODY_VECTOR: 'on',
      },
    });
    bindBreathValleyClipPlayer(
      session,
      (token) => {
        played.push(token);
        return true;
      },
      cancelClip
    );

    // Stream Rust frames with laughter_burst + breath valley
    feedFrontierV5Frame(
      session,
      makePerceptionReport({
        silenceMs: 170,
        voicedMs: 2600,
        terminalF0SlopeHzPerS: 28,
        hasTrailingInhale: true,
        sceneEvent: {
          kind: 'laughter_burst',
          confidence: 0.88,
          timestampMs: 1000,
          durationMs: 240,
        },
        entrainment: {
          tempoRatio: 1.08,
          gainTrimDb: 1,
          warmthShelfDb: 0,
          intimacyMode: false,
          callerEnergyDb: -18,
          callerSpeechRate: 3.2,
        },
      }),
      0.35,
      false,
      20_000
    );
    feedFrontierV5Frame(
      session,
      makePerceptionReport({ silenceMs: 260, voicedMs: 2600, hasTrailingInhale: true }),
      0.42,
      false,
      20_110
    );

    expect(played).toEqual(['Mhm']);
    expect(getSessionRustTurnState(session)).toEqual({
      hasTrailingInhale: true,
      vapEndProb: 0.42,
      callerLaughterDetected: true,
    });

    // Commit turn prosody -> injected directly into caller-turn ChatContext
    commitSessionProsodyTurn(session, 'She knocked the whole mug over!', {
      AUDIO_DIRECT_PROSODY_VECTOR: 'on',
    });
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: 'She knocked the whole mug over!' });
    const enriched = withFrontierTurnNote(ctx, sessionId);
    const devText = enriched.items
      .filter((i) => i.type === 'message' && i.role === 'developer')
      .map((i) => (i.type === 'message' ? i.textContent : ''))
      .join('\n');
    expect(devText).toContain('amused_smiling');
    expect(devText).toContain('laughter_burst');

    detach();
    clearSessionProsodySubtext(sessionId);
    expect(getSessionRustTurnState(session).vapEndProb).toBe(0);
  });
});
