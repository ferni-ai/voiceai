import { EventEmitter } from 'events';
import { describe, expect, it } from 'vitest';
import { PREEMPTIVE_SUBSECOND_BRIDGE } from '../../../config/flags/PREEMPTIVE_SUBSECOND_BRIDGE.js';
import { attachPauseHold, pauseHoldHolding } from '../../../speech/output-control/pause-hold.js';
import { setPlayingThrough } from '../../../utils/playing-through.js';
import { installPreemptiveSubsecondBridge } from '../preemptive-subsecond-bridge.js';
import { attachSmartTurnVadEot, isSmartTurnHoldActive } from '../smart-turn-vad-eot.js';

interface RecordedEval {
  readonly action: string;
  readonly appliedMinDelayMs: number | null;
  readonly reason: string;
}

function makeBridgeHarness(opts?: {
  readonly initialMinDelay?: number;
  readonly env?: Record<string, string | undefined>;
  readonly rust?: { hasTrailingInhale: boolean; vapEndProb: number };
  readonly sessionId?: string;
}) {
  const emitter = new EventEmitter();
  const appliedDelays: number[] = [];
  const evals: RecordedEval[] = [];
  let nowMs = 10_000;
  let rustState = opts?.rust ?? { hasTrailingInhale: false, vapEndProb: 0 };
  const sessionId = opts?.sessionId ?? 'sess-preemptive-bridge-test';
  const session: Parameters<typeof installPreemptiveSubsecondBridge>[0]['session'] = Object.assign(
    Object.create(null),
    {
      agentState: 'listening',
      ...(opts?.initialMinDelay !== undefined && {
        sessionOptions: {
          turnHandling: { endpointing: { minDelay: opts.initialMinDelay } },
        },
      }),
      updateOptions: (o: { turnHandling?: { endpointing?: { minDelay?: number } } }) => {
        const d = o.turnHandling?.endpointing?.minDelay;
        if (typeof d === 'number') appliedDelays.push(d);
      },
    }
  );
  const env = opts?.env ?? { PREEMPTIVE_SUBSECOND_BRIDGE: 'on' };
  const detach = installPreemptiveSubsecondBridge(
    {
      session,
      sessionWithEvents: emitter,
      sessionEventHandlers: [],
      sessionId,
      userId: 'owner-1',
      cleanupFunctions: [],
    },
    () => rustState,
    env,
    {
      now: () => nowMs,
      onEval: (ev) => evals.push(ev),
    }
  );
  return {
    emitter,
    session,
    sessionId,
    appliedDelays,
    evals,
    setNow: (ms: number) => {
      nowMs = ms;
    },
    setRust: (next: { hasTrailingInhale: boolean; vapEndProb: number }) => {
      rustState = next;
    },
    detach,
  };
}

describe('preemptive-subsecond-bridge latency & punchline regression fixes', () => {
  it('keeps PREEMPTIVE_SUBSECOND_BRIDGE default off and installs nothing when off', () => {
    expect(PREEMPTIVE_SUBSECOND_BRIDGE.default).toBe('off');
    const h = makeBridgeHarness({ env: {} });
    expect(h.detach).toBeNull();
  });

  it('preserves the session initial minDelay baseline instead of inflating to 420/450 ms on speaking', () => {
    const h = makeBridgeHarness({ initialMinDelay: 240 });
    expect(h.detach).not.toBeNull();

    // Greeting / unmodified turn: agent speaking MUST NOT inflate or touch minDelay
    h.emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(h.appliedDelays).toEqual([]);

    // Turn 1 pre-tightens to 60 ms (v26 floor), then restores exact 240 ms session baseline (never 420/450 ms)
    h.emitter.emit('user_input_transcribed', {
      transcript: "Hey Ferni, it's been kind of a long day.",
      isFinal: false,
    });
    h.setNow(10_080);
    h.emitter.emit('user_input_transcribed', {
      transcript: "Hey Ferni, it's been kind of a long day.",
      isFinal: false,
    });
    expect(h.appliedDelays).toEqual([60]);

    h.emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(h.appliedDelays).toEqual([60, 240]);
    expect(h.appliedDelays).not.toContain(420);
    expect(h.appliedDelays).not.toContain(450);

    // Subsequent unmodified turn stays at 240 ms without redundant writes
    h.emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(h.appliedDelays).toEqual([60, 240]);
    h.detach?.();
  });

  it('falls back to endpointingDelays(env) (300 ms default / env override) and never inflates sub-60 ms baselines', () => {
    const defaultH = makeBridgeHarness();
    defaultH.emitter.emit('user_input_transcribed', {
      transcript: "Yeah, honestly, I don't even know where to start with it.",
      isFinal: true,
    });
    defaultH.emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(defaultH.appliedDelays).toEqual([60, 300]);
    defaultH.detach?.();

    const envOverrideH = makeBridgeHarness({
      env: { PREEMPTIVE_SUBSECOND_BRIDGE: 'on', CASCADE_MIN_ENDPOINTING_MS: '210' },
    });
    envOverrideH.emitter.emit('user_input_transcribed', {
      transcript: "Yeah, honestly, I don't even know where to start with it.",
      isFinal: true,
    });
    envOverrideH.emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(envOverrideH.appliedDelays).toEqual([60, 210]);
    envOverrideH.detach?.();

    const fastBaseH = makeBridgeHarness({ initialMinDelay: 50 });
    fastBaseH.emitter.emit('user_input_transcribed', {
      transcript: "Yeah, honestly, I don't even know where to start with it.",
      isFinal: true,
    });
    expect(fastBaseH.appliedDelays).toEqual([50]);
    fastBaseH.detach?.();
  });

  it('restores baseline on T2 mid-turn continuation and pre-tightens crisply on VAD silence for T2 and T3', () => {
    const h = makeBridgeHarness({ initialMinDelay: 300 });

    // T2 sentence 1 ("Work was just a lot.") never pre-tightens mid-speech while caller is speaking (v48)
    h.emitter.emit('user_state_changed', { newState: 'speaking' });
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Work was just a lot.',
      isFinal: false,
    });
    h.setNow(10_100);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Work was just a lot.',
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'wait',
      appliedMinDelayMs: null,
      reason: 'caller_speaking',
    });
    expect(h.appliedDelays).toEqual([]);

    // Brief VAD pause after sentence 1 pre-tightens to 60 ms, then caller resumes mid-turn
    h.setNow(10_200);
    h.emitter.emit('user_state_changed', { newState: 'listening' });
    expect(h.evals.at(-1)).toMatchObject({ action: 'pre_tighten', appliedMinDelayMs: 60 });

    // Caller continues into sentence 2 -> immediately unwinds back to 300 ms baseline
    h.setNow(10_500);
    h.emitter.emit('user_state_changed', { newState: 'speaking' });
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Work was just a lot. My',
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'restore_base',
      appliedMinDelayMs: 300,
      reason: 'continuation_after_tighten',
    });

    // T2 sentence 2 finishes, repeats only 4 ms later (< 50 ms), then VAD ends -> immediate 60 ms pre-tighten
    h.setNow(11_147);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Work was just a lot. My manager moved a big deadline up to Friday.',
      isFinal: false,
    });
    h.setNow(11_151);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Work was just a lot. My manager moved a big deadline up to Friday.',
      isFinal: false,
    });
    expect(h.evals.at(-1)?.action).toBe('wait');

    h.setNow(11_155);
    h.emitter.emit('user_state_changed', { newState: 'listening' });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'pre_tighten',
      appliedMinDelayMs: 60,
      reason: 'vad_ended_punctuated_clause',
    });
    expect(h.appliedDelays).toEqual([60, 300, 60]);

    // Agent speaks T2 reply -> restores exact 300 ms baseline
    h.emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(h.appliedDelays).toEqual([60, 300, 60, 300]);

    // T3: VAD ends slightly BEFORE Ink-2 adds the period -> still pre-tightens immediately when period lands
    h.emitter.emit('agent_state_changed', { newState: 'listening' });
    h.emitter.emit('user_state_changed', { newState: 'speaking' });
    h.setNow(20_000);
    h.emitter.emit('user_input_transcribed', {
      transcript: "Yeah, honestly, I don't even know where to start with it",
      isFinal: false,
    });
    h.setNow(20_100);
    h.emitter.emit('user_state_changed', { newState: 'listening' });
    expect(h.evals.at(-1)?.action).toBe('wait');

    h.setNow(20_120);
    h.emitter.emit('user_input_transcribed', {
      transcript: "Yeah, honestly, I don't even know where to start with it.",
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'pre_tighten',
      appliedMinDelayMs: 60,
      reason: 'vad_ended_punctuated_clause',
    });
    expect(h.appliedDelays).toEqual([60, 300, 60, 300, 60]);
    h.detach?.();
  });

  it('strictly holds T4 mid-story pause after "this morning." (interim, VAD end, and final) then releases crisply on 4-word "So, that was fun."', async () => {
    const sessionId = 'sess-t4-biscuit-punchline';
    const env = {
      PAUSE_HOLD: 'on',
      PREEMPTIVE_SUBSECOND_BRIDGE: 'on',
      SONIC_CLAUSE_STREAM_FLUSH: 'on',
    };
    // Register bridge BEFORE attachPauseHold to match production agent-setup.ts listener order!
    const h = makeBridgeHarness({ initialMinDelay: 300, env, sessionId });
    const detachHold = attachPauseHold(h.emitter, sessionId, env);
    expect(detachHold).not.toBeNull();

    // 1. Mid-story setup clause ("...this morning.") holds on interim
    h.emitter.emit('user_state_changed', { newState: 'speaking' });
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'hold_for_tag',
      appliedMinDelayMs: 380,
      reason: 'setup_clause_tag_guard',
    });

    // 2. During the 700 ms pause: VAD ends AND Ink-2 emits isFinal=true -> MUST STILL HOLD (zero false starts!)
    h.setNow(10_350);
    h.emitter.emit('user_state_changed', { newState: 'listening' });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'hold_for_tag',
      appliedMinDelayMs: 380,
      reason: 'setup_clause_tag_guard',
    });

    h.setNow(10_550);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
      isFinal: true,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'hold_for_tag',
      appliedMinDelayMs: 380,
      reason: 'setup_clause_tag_guard',
    });

    // LiveKit starts thinking during the 700 ms pause -> PAUSE_HOLD MUST stay armed!
    h.emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 100 },
    });
    h.emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sessionId)).toBe(true);

    // 3. After the 700 ms pause: partial fragments must NOT release early
    h.emitter.emit('user_state_changed', { newState: 'speaking' });
    h.setNow(11_200);
    h.emitter.emit('user_input_transcribed', { transcript: 'So', isFinal: false });
    expect(h.evals.at(-1)?.action).toBe('wait');
    expect(pauseHoldHolding(sessionId)).toBe(true);

    h.setNow(11_230);
    h.emitter.emit('user_input_transcribed', { transcript: 'So, that was', isFinal: false });
    expect(h.evals.at(-1)?.action).toBe('wait');
    expect(pauseHoldHolding(sessionId)).toBe(true);

    // 1-2 word fragments ("Oh,", "Again.") also must NOT release
    h.setNow(11_250);
    h.emitter.emit('user_input_transcribed', { transcript: 'Again.', isFinal: true });
    expect(h.evals.at(-1)?.action).toBe('wait');
    expect(pauseHoldHolding(sessionId)).toBe(true);

    // 4. Complete 4-word closing punchline ("So, that was fun.") arrives -> releases on VAD end!
    h.setNow(11_300);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'So, that was fun.',
      isFinal: false,
    });
    expect(h.evals.at(-1)?.action).toBe('wait');

    h.setNow(11_360);
    h.emitter.emit('user_state_changed', { newState: 'listening' });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'pre_tighten',
      appliedMinDelayMs: 60,
      reason: 'post_hold_punchline',
    });
    expect(h.appliedDelays).toEqual([380, 60]);

    // Flush microtask so bridge-before-pauseHold listener order releases PAUSE_HOLD cleanly
    await Promise.resolve();
    expect(pauseHoldHolding(sessionId)).toBe(false);

    detachHold?.();
    h.detach?.();
  });

  it('releases a 3-word sentence-final post-hold punchline ("That was fun.") on v46 stability (50 ms) or isFinal while preserving v46 VAP threshold (0.56)', () => {
    const h = makeBridgeHarness({ initialMinDelay: 300 });

    // Standalone 3-word utterance without a prior hold stays below MIN_STABLE_WORDS (4)
    h.emitter.emit('user_input_transcribed', {
      transcript: 'That was fun.',
      isFinal: true,
    });
    expect(h.evals.at(-1)?.action).toBe('wait');

    // After a trailing-tag hold, 3-word sentence-final punchline releases at 60 ms
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Okay so my cat knocked water onto my keyboard.',
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({ action: 'hold_for_tag', appliedMinDelayMs: 380 });

    h.setNow(11_000);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'That was fun.',
      isFinal: false,
    });
    expect(h.evals.at(-1)?.action).toBe('wait');

    h.setNow(11_055);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'That was fun.',
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'pre_tighten',
      appliedMinDelayMs: 60,
      reason: 'post_hold_punchline',
    });
    expect(h.appliedDelays).toEqual([380, 60]);

    // v46 VAP threshold (0.56) pre-tightens cleanly on a fresh turn
    h.emitter.emit('agent_state_changed', { newState: 'speaking' });
    h.emitter.emit('agent_state_changed', { newState: 'listening' });
    h.setRust({ hasTrailingInhale: false, vapEndProb: 0.58 });
    h.setNow(12_000);
    h.emitter.emit('user_input_transcribed', {
      transcript: 'My week was pretty busy.',
      isFinal: false,
    });
    expect(h.evals.at(-1)).toMatchObject({
      action: 'pre_tighten',
      appliedMinDelayMs: 60,
      reason: 'vap_end_prob',
    });
    h.detach?.();
  });

  it('respects agentAudible playing-through state and active Smart-Turn setup holds', () => {
    const sessionId = 'sess-preemptive-v41-guards';
    const h = makeBridgeHarness({
      initialMinDelay: 300,
      sessionId,
      env: { PREEMPTIVE_SUBSECOND_BRIDGE: 'on', SMART_TURN_VAD_EOT: 'on' },
    });
    try {
      // 1. Reply still audible during playout drain -> wait, do not pre-tighten
      setPlayingThrough(h.session as object, true);
      h.emitter.emit('user_input_transcribed', {
        transcript: 'Yeah, that makes total sense to me.',
        isFinal: true,
      });
      expect(h.evals.at(-1)).toMatchObject({ action: 'wait', reason: 'agent_speaking' });
      expect(h.appliedDelays).toEqual([]);
      setPlayingThrough(h.session as object, false);

      // 2. Active Smart-Turn setup hold must not be clobbered by pre_tighten
      const smartEvents = new EventEmitter();
      attachSmartTurnVadEot(
        {
          session: h.session,
          sessionWithEvents: smartEvents,
          sessionEventHandlers: [],
          sessionId,
          userId: 'owner-1',
          cleanupFunctions: [],
        },
        {
          flags: { rustAcousticEot: true },
          perception: null,
          evaluateEndOfTurn: () => ({
            endTurn: true,
            probability: 0.9,
            threshold: 0.58,
            recommendedWaitMs: 120,
            source: 'fallback',
            reason: 'test',
          }),
        },
        {
          onAcousticEot: (ev: { recommendedWaitMs: number }) => ev.recommendedWaitMs,
          onSpeculativeTurnShift: () => undefined,
          restoreBaseDelay: () => undefined,
        } as never,
        { SMART_TURN_VAD_EOT: 'on', HUMAN_DELIGHT_PRESENCE: 'on' }
      );
      smartEvents.emit('user_input_transcribed', {
        transcript: 'Biscuit chewed my charger this morning.',
        isFinal: true,
      });
      expect(isSmartTurnHoldActive(sessionId)).toBe(true);

      h.setNow(Date.now());
      h.emitter.emit('user_input_transcribed', {
        transcript: 'She looked right at me calmly.',
        isFinal: true,
      });
      h.emitter.emit('user_input_transcribed', {
        transcript: 'Oh, and Biscuit chewed up my phone charger this morning.',
        isFinal: true,
      });
      expect(h.appliedDelays).toEqual([]);
    } finally {
      setPlayingThrough(h.session as object, false);
      h.detach?.();
    }
  });

  it('restores captured baseline (never 420/450 ms) on detail requests (v48 guard)', () => {
    const h = makeBridgeHarness({ initialMinDelay: 240, sessionId: 'sess-v48-detail-baseline' });
    h.emitter.emit('user_state_changed', { newState: 'speaking' });
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Give me three gift ideas and tell me why each one fits.',
      isFinal: false,
    });
    h.emitter.emit('user_state_changed', { newState: 'listening' });
    h.emitter.emit('user_input_transcribed', {
      transcript: 'Give me three gift ideas and tell me why each one fits.',
      isFinal: true,
    });
    expect(h.appliedDelays).toEqual([240, 240]);
    expect(h.appliedDelays).not.toContain(60);
    expect(h.appliedDelays).not.toContain(420);
    expect(h.appliedDelays).not.toContain(450);
    h.detach?.();
  });
});
