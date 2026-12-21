import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBargeInFastPath } from '../barge-in-fastpath.js';
import { createFastYieldAcousticTracker } from '../duplex-fast-yield.js';
import { createMicBargeInActuator } from '../duplex-mixer-output.js';
import type { HumanAudioPlane } from '../human-audio-plane.js';

function fakePlane(
  route: 'web' | 'speakerphone' = 'web',
  bargeInMinSpeechMs = 460
): HumanAudioPlane {
  return {
    flags: {
      rustSubbandAec: true,
      duplexAudioMixer: true,
      rustAcousticEot: true,
      vocalEntrainment: false,
      airpodsHeadMotion: false,
      audioDirectTurn: false,
      rustVapProjection: false,
    },
    perception: null,
    vap: null,
    audioDirect: null,
    aec: null,
    mixer: null,
    telemetry: {
      getCurrentTuning: () => ({
        route,
        bargeInMinSpeechMs,
        webrtcRttMs: 40,
        jitterMs: 5,
        networkEndpointingBonusMs: 0,
        thinkingHoldBonusMs: 0,
        spatialAngleDeg: 0,
        headGesture: 'none',
        silentDisagreement: false,
        aecAggression: 1.0,
      }),
    },
    setOverlapState: vi.fn(),
  } as unknown as HumanAudioPlane;
}

describe('Frontier v16 — Sub-750ms Multi-Burst Acoustic Barge-In & Soft-Pause Guard', () => {
  const savedFastYield = process.env.DUPLEX_FAST_YIELD;
  const savedFastFlush = process.env.DUPLEX_FAST_BARGE_IN_FLUSH;

  afterEach(() => {
    vi.restoreAllMocks();
    if (savedFastYield === undefined) delete process.env.DUPLEX_FAST_YIELD;
    else process.env.DUPLEX_FAST_YIELD = savedFastYield;
    if (savedFastFlush === undefined) delete process.env.DUPLEX_FAST_BARGE_IN_FLUSH;
    else process.env.DUPLEX_FAST_BARGE_IN_FLUSH = savedFastFlush;
  });

  it('survives 100% of single-burst backchannels (420 ms, 460 ms, 552 ms) and yields on multi-burst "Wait, [280ms] sorry..." at 720 ms', () => {
    const tuning = { bargeInMinSpeechMs: 460, route: 'web' };

    // Single-burst backchannels from real talk-over PCM (420 ms "Yeah", 460 ms "Mm-hmm", 552 ms "Uh-huh")
    for (const durMs of [420, 460, 560]) {
      const tracker = createFastYieldAcousticTracker();
      for (let t = 20; t <= durMs; t += 20) {
        const v = tracker.observeSpeech(20, tuning);
        expect(v.shouldYield, `backchannel ${durMs}ms at t=${t}`).toBe(false);
      }
      // Followed by 500 ms silence resets cleanly
      let cleared = false;
      for (let q = 20; q <= 500; q += 20) {
        if (tracker.observeQuiet(20)) cleared = true;
      }
      expect(cleared).toBe(true);
    }

    // Real talk-over t5.pcm: Burst 1 (0..340 ms) + 280 ms comma pause + Burst 2 (620..720 ms)
    const tracker = createFastYieldAcousticTracker();
    let yieldedAtMs: number | null = null;
    let yieldReason = 'none';
    for (let t = 20; t <= 1000; t += 20) {
      const speaking = t <= 340 || t > 620;
      if (speaking) {
        const v = tracker.observeSpeech(20, tuning);
        if (v.shouldYield && yieldedAtMs === null) {
          yieldedAtMs = t;
          yieldReason = v.reason;
        }
      } else {
        tracker.observeQuiet(20);
      }
    }
    expect(yieldedAtMs).toBe(640);
    expect(yieldReason).toBe('multi_burst');
  });

  it('triggers createMicBargeInActuator via multi-burst at 720 ms while never cutting a 540 ms backchannel', () => {
    process.env.DUPLEX_FAST_YIELD = 'on';
    process.env.DUPLEX_FAST_BARGE_IN_FLUSH = 'on';

    const interrupt = vi.fn();
    const session = {
      agentState: 'speaking',
      _activity: { currentSpeech: { allowInterruptions: true, interrupted: false } },
      interrupt,
      output: { audio: null },
    };
    const actuator = createMicBargeInActuator(session, fakePlane('web', 460), 'sess-v16');

    // 540 ms single-burst backchannel followed by 600 ms silence -> must NOT interrupt
    let now = 1000;
    for (let t = 0; t < 540; t += 20) {
      now += 20;
      expect(
        actuator.onMicFrame({
          frameDurationMs: 20,
          pGenuine: 0.9,
          rmsDb: -22,
          hasVoiceActivity: true,
          wouldSuppress: false,
          isSecondarySpeaker: false,
          nowMs: now,
        })
      ).not.toBe('interrupted');
    }
    for (let q = 0; q < 600; q += 20) {
      now += 20;
      actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 0.9,
        rmsDb: -70,
        hasVoiceActivity: false,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: now,
      });
    }
    expect(interrupt).not.toHaveBeenCalled();

    // Multi-burst interruption: 340 ms ("Wait,") + 280 ms pause + 100 ms ("sorry,") -> interrupts at 720 ms
    let interruptedAt: number | null = null;
    for (let t = 20; t <= 1000; t += 20) {
      now += 20;
      const speaking = t <= 340 || t > 620;
      const out = actuator.onMicFrame({
        frameDurationMs: 20,
        pGenuine: 0.88,
        rmsDb: speaking ? -20 : -72,
        hasVoiceActivity: speaking,
        wouldSuppress: false,
        isSecondarySpeaker: false,
        nowMs: now,
      });
      if (out === 'interrupted') {
        interruptedAt = t;
        break;
      }
    }
    expect(interruptedAt).toBe(640);
    expect(interrupt).toHaveBeenCalledTimes(1);
    expect(interrupt).toHaveBeenCalledWith({ force: true });
  });

  it('never resumes soft-pause over a still-speaking caller when DUPLEX_FAST_YIELD=on', () => {
    process.env.DUPLEX_FAST_YIELD = 'on';
    // The confirm timer is armed for (pause start + confirmMs - now): hold the clock still,
    // or a millisecond tick between the two reads arms it for 1199 ms and the find below misses it.
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
    const interrupt = vi.fn(() => true);
    const softLog = vi.fn();
    const fp = createBargeInFastPath({
      interrupt,
      unlabel: (t) => t,
      sustainedSpeechMs: 950,
      setTimer: (fn, ms) => {
        const entry = { fn, ms, cleared: false };
        timers.push(entry);
        return entry as unknown as ReturnType<typeof setTimeout>;
      },
      clearTimer: (t) => {
        (t as unknown as { cleared: boolean }).cleared = true;
      },
      softPause: {
        pause: () => true,
        resume: vi.fn(),
        confirmMs: 1200,
        graceMs: 700,
        log: softLog,
      },
    });

    fp.onAgentState({ newState: 'speaking' });
    fp.onUserState({ newState: 'speaking' });
    // Fire sustainedSpeechMs timer -> enters softPause
    timers[0].fn();
    // Caller is STILL speaking when confirmMs (1200 ms) expires with no STT words yet -> confirm interrupt!
    const confirmTimer = timers.find((t) => !t.cleared && t.ms === 1200);
    expect(confirmTimer).toBeDefined();
    confirmTimer?.fn();

    expect(interrupt).toHaveBeenCalledTimes(1);
    expect(softLog).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'interrupted', why: 'sustained-active' })
    );
  });
});
