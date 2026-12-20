/**
 * Frontier v60:
 * 1. Sub-700 ms assertive floor-take barge-in (`duplex-fast-yield.ts`): tightens
 *    `ASSERTIVE_CONFIRM_MS` (220 -> 100 ms) guarded by `ASSERTIVE_MIN_VOICED_MS` (220 ms),
 *    so real interrupts ("Wait, sorry...") yield on Burst 1 (~380 ms) while brief <220 ms clicks
 *    and 420-520 ms backchannels ("Mm-hmm", "Yeah", "Uh-huh") still survive 100%.
 * 2. Consistent `TURN_OPENING_EARLY` under preemptive speculation (`turn-opening-sound.ts`):
 *    checks `replyTextSince(thinkingAt)` and `replyAudioSince(thinkingAt)` in early mode so
 *    stale pre-commit speculative tokens/audio generated while the caller was still talking
 *    never suppress `TURN_OPENING_EARLY`, while genuine post-commit fast replies stay quiet.
 * 3. Urgent single-caller barge-in speaker-verifier resilience (`rust-human-perception.ts`):
 *    lowers immediate secondary-speaker block threshold (0.45 -> 0.35) while keeping 2-window
 *    hysteresis for marginal 0.35-0.62 dips so an urgent caller interrupt never blinds barge-in.
 */
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachTurnOpeningSound } from '../../integrations/turn-opening-sound.js';
import { RustHumanPerceptionSession } from '../../../speech/turn-taking/rust-human-perception.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';

describe('frontier v60: sub-700ms assertive floor-take, speculative-safe early opener, and speaker resilience', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. assertive floor-take yields at 380 ms on Burst 1 ("Wait,") while backchannels and <220 ms clicks survive 100%', () => {
    const tracker = createFastYieldAcousticTracker();
    const tuning = { bargeInMinSpeechMs: 420, route: 'web' };

    // Brief 120 ms loud click/cough with high ZCR (< 220 ms voiced guard) -> MUST NOT yield!
    for (let t = 20; t <= 120; t += 20) {
      expect(tracker.observeSpeech(20, tuning, { rmsDb: -14, zcr: 0.14 }).shouldYield).toBe(false);
    }

    // Full 520 ms backchannel ("Uh-huh") with 1 brief 20 ms consonant blip -> MUST survive 100%!
    tracker.reset();
    for (let i = 0; i < 26; i++) {
      const zcr = i === 8 ? 0.18 : 0.05;
      const rmsDb = i === 8 ? -14 : -15;
      expect(tracker.observeSpeech(20, tuning, { rmsDb, zcr }).shouldYield).toBe(false);
    }

    // Real Burst 1 ("Wait,"): 280 ms voiced vowel + 100 ms assertive release (-14 dB, ZCR 0.11) -> yields at 380 ms!
    tracker.reset();
    let yieldedAt: number | null = null;
    let yieldReason = 'none';
    for (let t = 20; t <= 420; t += 20) {
      const assertive = t >= 300;
      const v = tracker.observeSpeech(20, tuning, {
        rmsDb: assertive ? -14 : -13.5,
        zcr: assertive ? 0.11 : 0.06,
      });
      if (v.shouldYield && yieldedAt === null) {
        yieldedAt = t;
        yieldReason = v.reason;
      }
    }
    expect(yieldedAt).toBe(380);
    expect(yieldReason).toBe('assertive_floor_take');

    // Speakerphone route stays immune to assertive fast-cut
    tracker.reset();
    for (let t = 20; t <= 420; t += 20) {
      const v = tracker.observeSpeech(
        20,
        { bargeInMinSpeechMs: 560, route: 'speakerphone' },
        { rmsDb: -14, zcr: 0.12 }
      );
      expect(v.shouldYield).toBe(false);
    }
  });

  it('2. TURN_OPENING_EARLY fires even when stale pre-commit speculative text/audio arrived before thinkingAt, and stays quiet on post-commit text', () => {
    vi.useFakeTimers({ now: 20_000 });
    const session = new EventEmitter();
    const played: string[] = [];
    const holds: number[] = [];
    let lastReplyTextAt = 0;
    let lastReplyAudioAt = 0;

    attachTurnOpeningSound(
      session,
      { playClip: (t) => (played.push(t), true), lastPlayedAt: () => 0 },
      () => 'I am pretty sure she looked me dead in the eye while she did it.',
      (since) => lastReplyAudioAt >= since,
      {
        waitMs: 60,
        replyTextSince: (since) => lastReplyTextAt >= since,
        clipMs: () => 400,
        holdReply: (ms) => holds.push(ms),
      }
    );

    // Caller speaks; pre-commit speculative generation emits text + audio BEFORE thinkingAt
    session.emit('user_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(1200);
    lastReplyTextAt = Date.now();
    lastReplyAudioAt = Date.now();
    vi.advanceTimersByTime(400);
    session.emit('user_state_changed', { newState: 'listening' });
    vi.advanceTimersByTime(250);

    // Turn commits -> thinkingAt is AFTER the stale speculative timestamps -> MUST fire TURN_OPENING_EARLY!
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(80);
    expect(played).toEqual(['Mm']);
    expect(holds).toEqual([400]);

    // Skip turn (playedLastTurn), then on Turn 3 a genuine post-commit reply text arrives at +30 ms -> MUST stay quiet!
    session.emit('agent_state_changed', { newState: 'speaking' });
    session.emit('user_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(1000);
    session.emit('user_state_changed', { newState: 'listening' });
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(80);
    session.emit('agent_state_changed', { newState: 'speaking' });

    session.emit('user_state_changed', { newState: 'speaking' });
    vi.advanceTimersByTime(1000);
    session.emit('user_state_changed', { newState: 'listening' });
    session.emit('agent_state_changed', { newState: 'thinking' });
    vi.advanceTimersByTime(30);
    lastReplyTextAt = Date.now(); // genuine post-commit text!
    vi.advanceTimersByTime(60);
    expect(played).toEqual(['Mm']);
  });

  it('3. RustHumanPerceptionSession does not blind barge-in on single-window 0.38 urgent-voice dip while still blocking unmistakable <0.35 or sustained side-talk', () => {
    const scores = [0.38, 0.89, 0.48, 0.46, 0.28];
    let idx = 0;
    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeSessionAudioPipeline: class {
          pushReference(): void {}
          setAecAggression(): void {}
          resetTurn(): void {}
          processMicFrame(pcm: Int16Array) {
            return {
              cleanedPcm: pcm,
              pGenuine: 0.95,
              echoReturnLossDb: 0,
              lagMs: undefined,
              isDoubleTalk: false,
              wouldSuppress: false,
              perception: {
                terminalF0SlopeHzPerS: 0,
                energyTrendDbPerS: 0,
                finalSyllableLengthening: 1,
                glottalCreakIndex: 0,
                hasTrailingInhale: false,
                silenceMs: 0,
                voicedMs: 500,
                micProximityScore: 0.9,
                noiseFloorDb: -60,
              },
              entrainment: {
                tempoRatio: 1,
                gainTrimDb: 0,
                warmthShelfDb: 0,
                intimacyMode: false,
                callerEnergyDb: -18,
                callerSpeechRate: 4,
              },
            };
          }
        },
        NativeSpeakerVerifier: class {
          enrollFrame(): boolean {
            return true;
          }
          scoreFrame() {
            const s = scores[idx++] ?? 0.9;
            return {
              primarySpeakerScore: s,
              isSecondarySpeaker: s < 0.62,
              enrolled: true,
              enrolledMs: 2000,
              usingOnnx: false,
            };
          }
          reset(): void {}
        },
      },
    });

    const chunk = new Int16Array(8000).fill(4000);
    // Enroll
    session.processMicFrame(chunk, 500);
    // Single-window urgent dip (0.38) -> MUST NOT blind barge-in!
    expect(session.processMicFrame(chunk, 1000).isSecondarySpeaker).toBe(false);
    // Primary returns -> resets streak
    expect(session.processMicFrame(chunk, 1500).isSecondarySpeaker).toBe(false);
    // Sustained 2-window side-talk (0.48, 0.46) -> blocked on window 2
    expect(session.processMicFrame(chunk, 2000).isSecondarySpeaker).toBe(false);
    expect(session.processMicFrame(chunk, 2500).isSecondarySpeaker).toBe(true);
    // Unmistakable secondary speaker (0.28 < 0.35) -> blocked immediately on window 1
    session.resetTurn();
    expect(session.processMicFrame(chunk, 3000).isSecondarySpeaker).toBe(true);
  });
});
