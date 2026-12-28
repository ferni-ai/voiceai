import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logCalls = vi.hoisted(() => ({
  info: [] as Array<{ module: string; fields: unknown; msg: unknown }>,
  warn: [] as Array<{ module: string; fields: unknown; msg: unknown }>,
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  return {
    ...actual,
    createLogger: (opts?: { module?: string } | string) => {
      const mod = typeof opts === 'string' ? opts : (opts?.module ?? 'unknown');
      return {
        debug: vi.fn(),
        info: vi.fn((fields: unknown, msg?: unknown) => {
          logCalls.info.push({ module: mod, fields, msg });
        }),
        warn: vi.fn((fields: unknown, msg?: unknown) => {
          logCalls.warn.push({ module: mod, fields, msg });
        }),
        error: vi.fn(),
      };
    },
  };
});

import {
  buildCascadeSTTOptions,
  inkTurnProfile,
} from '../../../agents/model-provider/cartesia-cascade.js';
import { installTurnTakingExperiments } from '../../../agents/multi-agent/turn-taking-wiring.js';
import {
  installUnfinishedTurnHold,
  UNPUNCTUATED_HOLD_MS,
  type UnfinishedTurnHoldSession,
} from '../../../agents/multi-agent/unfinished-turn.js';
import { endpointingDelays } from '../../../agents/shared/turn-patience.js';
import { attachPauseHold, waitForPauseHold } from '../../output-control/pause-hold.js';
import {
  createLiveKitEotPredictor,
  createMultimodalEotEvaluator,
  livekitEotV11On,
  multimodalEotInkProfile,
  type EotDecision,
  type MultimodalEotPredictor,
} from '../index.js';

type EotInput = Parameters<MultimodalEotPredictor>[0];

describe('Multimodal EOT v1.1 (LIVEKIT_EOT_V1_1)', () => {
  beforeEach(() => {
    logCalls.info.length = 0;
    logCalls.warn.length = 0;
  });

  it('is off by default and preserves byte-identical parity when flag is off', () => {
    const offEnv = {};
    expect(livekitEotV11On(offEnv)).toBe(false);

    const baseInk = inkTurnProfile(offEnv);
    expect(multimodalEotInkProfile(baseInk, { phone: true }, offEnv)).toBe(baseInk);
    expect(buildCascadeSTTOptions(offEnv, { phone: true }).turnDetection).toEqual(baseInk);
    expect(endpointingDelays(offEnv)).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: 2500,
    });

    const emitter = new EventEmitter();
    const handlers: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
    const cleanups: Array<() => void> = [];
    installTurnTakingExperiments(
      {
        session: emitter,
        sessionWithEvents: emitter,
        sessionEventHandlers: handlers,
        cleanupFunctions: cleanups,
        sessionId: 'sess-off',
      },
      (t) => t,
      offEnv
    );
    expect(handlers).toHaveLength(0);
    expect(cleanups).toHaveLength(0);
  });

  it('tunes ink-2 thresholds and endpointing caps when LIVEKIT_EOT_V1_1=on', () => {
    const onEnv = { LIVEKIT_EOT_V1_1: 'on' };
    expect(livekitEotV11On(onEnv)).toBe(true);
    const sipStt = buildCascadeSTTOptions(onEnv, { phone: true });
    expect(sipStt.turnDetection?.startThreshold).toBeGreaterThanOrEqual(0.78);
    expect(sipStt.turnDetection?.endTimeoutMs).toBeGreaterThanOrEqual(5200);
    expect(endpointingDelays(onEnv)).toEqual({
      minEndpointingDelay: 300,
      maxEndpointingDelay: 2000,
    });
  });

  it('conditions end-of-turn on prior agent utterance and waveform prosody hints', async () => {
    const eot = createMultimodalEotEvaluator();
    eot.setPriorAgentUtterance('Did you take Biscuit out for a walk yet?');

    const closedAnswer = await eot.evaluate({
      priorAgentUtterance: '',
      callerTranscript: 'Yeah, just got back.',
      silenceMs: 320,
      waveformHints: { pitchSlopeHzPerS: -14, energyTrendDb: -3.2 },
      sessionId: 'sess-cond-1',
    });
    expect(closedAnswer.action).toBe('end_turn');
    expect(closedAnswer.source).toBe('livekit_eot_v1_1');
    expect(closedAnswer.timedOut).toBe(false);

    const openHesitation = await eot.evaluate({
      priorAgentUtterance: 'How did your talk with Mia go this morning?',
      callerTranscript: 'Well I tried telling her because',
      silenceMs: 300,
      waveformHints: { pitchSlopeHzPerS: 9, trailingFiller: true },
      sessionId: 'sess-cond-2',
    });
    expect(openHesitation.action).toBe('hold_turn');
    expect(openHesitation.recommendedWaitMs).toBeGreaterThanOrEqual(300);
  });

  it('meets <= 12% false-cutoff target across 300ms mid-thought pause benchmark', async () => {
    const eot = createMultimodalEotEvaluator();
    const midThoughtTurns = [
      'I was going to call Mia and',
      'We talked about the trip, but',
      'First I need to feed Biscuit, then',
      'Well...',
      'Actually, um',
      'So the thing with Thursday is',
      'Wait, let me think about',
      'Maybe we should just',
      'When I got home from',
      'If Sam gets back before',
      'Because yesterday we were',
      'I guess what I mean is, like',
      'Hold on, I still',
      'Not sure whether to',
      'She told me that',
      'Right after dinner, well',
      'On the one hand it feels',
      'To be honest I really',
      'Even though we planned for',
      'Mostly I just wanted to',
    ];

    let falseCutoffs = 0;
    for (const callerTranscript of midThoughtTurns) {
      const decision = await eot.evaluate({
        priorAgentUtterance: 'What has been on your mind today?',
        callerTranscript,
        silenceMs: 300,
        waveformHints: { pitchSlopeHzPerS: 5, hasTrailingBreath: true },
        sessionId: 'sess-bench',
      });
      if (decision.action === 'end_turn') falseCutoffs += 1;
    }
    const falseCutoffRate = falseCutoffs / midThoughtTurns.length;
    expect(falseCutoffRate).toBeLessThanOrEqual(0.12);
  });

  it('suppresses SIP narrowband false pauses', async () => {
    const eot = createMultimodalEotEvaluator();
    const decision = await eot.evaluate({
      priorAgentUtterance: 'Tell me more about your week.',
      callerTranscript: 'Uh',
      silenceMs: 350,
      channel: 'sip',
      waveformHints: { voicedMs: 140 },
      sessionId: 'sess-sip',
    });
    expect(decision.action).toBe('hold_turn');
    expect(decision.sipNoiseSuppressed).toBe(true);
    expect(decision.reason).toBe('sip_false_pause_suppressed');
  });

  it('deterministically falls back to Smart Turn v2 when primary predictor times out', async () => {
    const hangingPredictor = async (
      _input: unknown,
      signal: AbortSignal
    ): Promise<{ probability: number }> =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve({ probability: 0.99 }), 5000);
        signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      });

    const eot = createMultimodalEotEvaluator({
      primaryPredictor: hangingPredictor,
      timeoutMs: 25,
    });

    const decision = await eot.evaluate({
      priorAgentUtterance: 'Are you ready for the reminder?',
      callerTranscript: 'Yes, go ahead.',
      silenceMs: 500,
      sessionId: 'sess-timeout',
    });

    expect(decision.timedOut).toBe(true);
    expect(decision.source).toBe('smart_turn_v2_fallback');
    expect(decision.action).toBe('end_turn');
    expect(decision.reason).toContain('smart_turn_v2:');
  });

  it('logs structured metrics with >= 1 hit and zero PII leakage', async () => {
    const eot = createMultimodalEotEvaluator();
    const piiTokens = ['Sam Rivera', '555-0142', 'sam@example.com', 'Biscuit', 'Mia'];
    await eot.evaluate({
      priorAgentUtterance: 'Sam Rivera, did Mia email sam@example.com about Biscuit?',
      callerTranscript: 'Call 555-0142 to ask Sam Rivera about Biscuit.',
      silenceMs: 420,
      sessionId: 'sess-pii-check',
    });

    const eotLogs = [...logCalls.info, ...logCalls.warn].filter(
      (entry) => entry.module === 'MultimodalEOT'
    );
    expect(eotLogs.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(eotLogs);
    for (const token of piiTokens) {
      expect(serialized).not.toContain(token);
    }
  });

  describe('createLiveKitEotPredictor adapter', () => {
    it('registers local runner once and uses predictWithModel when healthy', async () => {
      const ensureLocalRunner = vi.fn(() => true);
      const predictWithModel = vi.fn(async (input: EotInput) => ({
        probability: input.callerTranscript.endsWith('.') ? 0.91 : 0.22,
      }));
      const predictor = createLiveKitEotPredictor({ ensureLocalRunner, predictWithModel });
      const eot = createMultimodalEotEvaluator({ primaryPredictor: predictor });

      const done = await eot.evaluate({
        priorAgentUtterance: 'Ready to book it?',
        callerTranscript: 'Yes, go ahead.',
        silenceMs: 420,
      });
      const hold = await eot.evaluate({
        priorAgentUtterance: 'What happened next?',
        callerTranscript: 'Well I was thinking',
        silenceMs: 250,
      });

      expect(ensureLocalRunner).toHaveBeenCalledTimes(1);
      expect(predictWithModel).toHaveBeenCalledTimes(2);
      expect(done.action).toBe('end_turn');
      expect(done.probability).toBe(0.91);
      expect(hold.action).toBe('hold_turn');
      expect(hold.probability).toBe(0.22);
    });

    it('fuses fresh LiveKit eot_prediction audio score with semantic context and guards dangling connectors', async () => {
      let nowMs = 10_000;
      let latest = { probability: 0.78, createdAt: 9_600 };
      const predictor = createLiveKitEotPredictor({
        latestEotPrediction: () => latest,
        now: () => nowMs,
      });
      const eot = createMultimodalEotEvaluator({ primaryPredictor: predictor });

      // Complete answer to closed question: audio + semantic agree -> end_turn
      const complete = await eot.evaluate({
        priorAgentUtterance: 'Did you finish the report?',
        callerTranscript: 'Yes, just sent it.',
        silenceMs: 400,
      });
      expect(complete.action).toBe('end_turn');
      expect(complete.probability).toBeGreaterThanOrEqual(0.75);

      // Clear mid-thought connector: semantic guard prevents premature cutoff
      const dangling = await eot.evaluate({
        priorAgentUtterance: 'Tell me about your afternoon.',
        callerTranscript: 'I was going to call Mia and',
        silenceMs: 320,
      });
      expect(dangling.action).toBe('hold_turn');
      expect(dangling.probability).toBeLessThanOrEqual(0.48);

      // Stale audio snapshot (>1500ms old) gracefully falls back to heuristic conditioning
      nowMs = 20_000;
      latest = { probability: 0.05, createdAt: 10_000 };
      const staleFallback = await eot.evaluate({
        priorAgentUtterance: 'Are you ready?',
        callerTranscript: 'Yes, ready.',
        silenceMs: 550,
      });
      expect(staleFallback.action).toBe('end_turn');
    });

    it('gracefully falls back to heuristic scoring when local model weights are absent', async () => {
      const loadLocalInference = vi.fn(async () => null);
      const predictor = createLiveKitEotPredictor({
        audioContext: () => ({ pcm: new Int16Array([100, -100, 200]), turnSamples: 3 }),
        loadLocalInference,
      });
      const eot = createMultimodalEotEvaluator({ primaryPredictor: predictor });

      const decision = await eot.evaluate({
        priorAgentUtterance: 'Did you check the mail?',
        callerTranscript: 'Yeah, got it.',
        silenceMs: 450,
      });
      expect(loadLocalInference).toHaveBeenCalledTimes(1);
      expect(decision.source).toBe('livekit_eot_v1_1');
      expect(decision.action).toBe('end_turn');
    });
  });

  describe('live session wiring (real silenceMs, interim + final, unfinished-turn & pause-hold)', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('invokes primaryPredictor with real elapsed silenceMs on interim and final transcripts and routes recommendedWaitMs into unfinished-turn', async () => {
      let nowMs = 50_000;
      const seenInputs: EotInput[] = [];
      const decisions: EotDecision[] = [];
      const session = Object.assign(new EventEmitter(), {} as UnfinishedTurnHoldSession);
      const handlers: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
      const cleanups: Array<() => void> = [];
      const onEnv = { LIVEKIT_EOT_V1_1: 'on' };

      installUnfinishedTurnHold(session, onEnv, (t) => t);
      installTurnTakingExperiments(
        {
          session,
          sessionWithEvents: session,
          sessionEventHandlers: handlers,
          cleanupFunctions: cleanups,
          sessionId: 'sess-live-eot',
          now: () => nowMs,
          primaryPredictor: async (input) => {
            seenInputs.push(input);
            if (input.callerTranscript.toLowerCase().includes('because')) {
              return { probability: 0.25 };
            }
            return { probability: 0.88 };
          },
          onEotDecision: (d) => decisions.push(d),
        },
        (t) => t,
        onEnv
      );

      // Agent asks closed question
      session.emit('conversation_item_added', {
        item: { role: 'assistant', textContent: 'Did you take Biscuit out?' },
      });

      // Caller starts speaking, interim transcript arrives while still speaking (silenceMs === 0)
      session.emit('user_state_changed', { newState: 'speaking', speechTimestamp: 50_000 });
      nowMs = 50_400;
      session.emit('user_input_transcribed', {
        transcript: 'Yeah just got back',
        isFinal: false,
      });
      await vi.waitFor(() => expect(decisions).toHaveLength(1));
      expect(seenInputs[0]?.silenceMs).toBe(0);
      expect(seenInputs[0]?.priorAgentUtterance).toBe('Did you take Biscuit out?');

      // Caller stops speaking at 50_450; final arrives 620ms later -> real silenceMs === 620 (not hardcoded 300!)
      session.emit('user_state_changed', { newState: 'listening', speechTimestamp: 50_450 });
      await vi.waitFor(() => expect(decisions).toHaveLength(2));
      nowMs = 51_070;
      session.emit('user_input_transcribed', {
        transcript: 'Yeah just got back',
        isFinal: true,
      });
      await vi.waitFor(() => expect(decisions).toHaveLength(3));
      expect(seenInputs[2]?.silenceMs).toBe(620);

      // Unpunctuated complete answer would normally be held 1500ms; live EOT shortens it to 0ms!
      expect(session.unfinishedTurnHoldMs?.('Yeah just got back')).toBe(0);

      // Mid-thought pause (even with premature STT period!): EOT predicts hold_turn and extends wait!
      nowMs = 52_000;
      session.emit('user_state_changed', { newState: 'speaking', speechTimestamp: 52_000 });
      session.emit('user_input_transcribed', {
        transcript: 'I wanted to go because.',
        isFinal: true,
      });
      await vi.waitFor(() => expect(decisions).toHaveLength(4));
      const holdDecision = decisions[3];
      expect(holdDecision?.action).toBe('hold_turn');
      expect(holdDecision?.recommendedWaitMs).toBeGreaterThanOrEqual(900);
      expect(session.unfinishedTurnHoldMs?.('I wanted to go because.')).toBe(
        holdDecision?.recommendedWaitMs
      );

      // New words added later do NOT reuse stale prefix hint
      expect(session.unfinishedTurnHoldMs?.('I wanted to go because it rained.')).toBe(0);

      // Cleanup clears EOT hints -> reverts to heuristic hold
      for (const fn of cleanups) fn();
      expect(session.unfinishedTurnHoldMs?.('Yeah just got back')).toBe(UNPUNCTUATED_HOLD_MS);
    });

    it('eliminates brittle 1.3-2.5s pause-hold on complete utterances and applies dynamic wait on mid-thought pauses', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(100_000);
      const session = new EventEmitter();
      const handlers: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
      const cleanups: Array<() => void> = [];
      const env = { PAUSE_HOLD: 'on', LIVEKIT_EOT_V1_1: 'on' };

      const detachPause = attachPauseHold(session, 'sess-ph-eot', env);
      expect(detachPause).not.toBeNull();
      const decisions: EotDecision[] = [];
      installTurnTakingExperiments(
        {
          session,
          sessionWithEvents: session,
          sessionEventHandlers: handlers,
          cleanupFunctions: cleanups,
          sessionId: 'sess-ph-eot',
          primaryPredictor: async (input) => ({
            probability: input.callerTranscript.includes('and then') ? 0.42 : 0.92,
          }),
          onEotDecision: (d) => decisions.push(d),
        },
        (t) => t,
        env
      );

      // Turn 1: Ink hesitated 650ms on a complete sentence; without EOT pause-hold would hold 1300ms.
      // With LIVEKIT_EOT_V1_1=on, EOT says end_turn -> 0ms pause-hold!
      const stoppedAt = Date.now();
      session.emit('user_state_changed', {
        newState: 'speaking',
        speechTimestamp: stoppedAt - 400,
      });
      session.emit('user_input_transcribed', {
        transcript: 'Biscuit chewed up my charger this morning.',
        isFinal: true,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(decisions[0]?.action).toBe('end_turn');
      session.emit('user_state_changed', { newState: 'listening', createdAt: stoppedAt + 350 });
      vi.advanceTimersByTime(650);
      session.emit('metrics_collected', {
        metrics: { type: 'eou_metrics', lastSpeakingTimeMs: stoppedAt },
      });
      session.emit('agent_state_changed', { newState: 'thinking' });

      const t0 = Date.now();
      await waitForPauseHold('sess-ph-eot');
      expect(Date.now() - t0).toBe(0);

      // Turn 2: Mid-thought pause ("and then"): EOT says hold_turn with ~812ms recommendedWaitMs
      // (instead of rigid 1300ms!), even if ink didn't hesitate!
      session.emit('agent_state_changed', { newState: 'speaking' });
      session.emit('agent_state_changed', { newState: 'listening' });
      const stoppedAt2 = Date.now();
      session.emit('user_state_changed', {
        newState: 'speaking',
        speechTimestamp: stoppedAt2 - 300,
      });
      session.emit('user_input_transcribed', {
        transcript: 'We checked the calendar and then',
        isFinal: true,
      });
      await vi.advanceTimersByTimeAsync(0);
      const holdDecision = decisions[decisions.length - 1];
      expect(holdDecision?.action).toBe('hold_turn');
      expect(holdDecision?.recommendedWaitMs).toBeGreaterThan(500);
      expect(holdDecision?.recommendedWaitMs).toBeLessThan(1200);

      session.emit('user_state_changed', { newState: 'listening', createdAt: stoppedAt2 + 350 });
      vi.advanceTimersByTime(100);
      session.emit('metrics_collected', {
        metrics: { type: 'eou_metrics', lastSpeakingTimeMs: stoppedAt2 },
      });
      session.emit('agent_state_changed', { newState: 'thinking' });

      let done = false;
      const waitP = waitForPauseHold('sess-ph-eot').then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      // eslint-disable-next-line no-await-in-loop -- advancing fake timer ticks until pause hold resolves
      for (let i = 0; i < 60 && !done; i++) await vi.advanceTimersByTimeAsync(25);
      await waitP;
      const totalQuietMs = Date.now() - stoppedAt2;
      expect(totalQuietMs).toBeGreaterThanOrEqual(holdDecision?.recommendedWaitMs ?? 0);
      expect(totalQuietMs).toBeLessThan(1300);

      for (const fn of cleanups) fn();
      detachPause?.();
    });

    it('ignores non-finite timestamps and cancels in-flight EOT writes on teardown', async () => {
      const seenInputs: EotInput[] = [];
      const decisions: EotDecision[] = [];
      let resolvePending!: (v: { probability: number }) => void;
      const session = Object.assign(new EventEmitter(), {} as UnfinishedTurnHoldSession);
      const handlers: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
      const cleanups: Array<() => void> = [];
      const onEnv = { LIVEKIT_EOT_V1_1: 'on' };

      installUnfinishedTurnHold(session, onEnv, (t) => t);
      installTurnTakingExperiments(
        {
          session,
          sessionWithEvents: session,
          sessionEventHandlers: handlers,
          cleanupFunctions: cleanups,
          sessionId: 'sess-teardown-eot',
          primaryPredictor: async (input) => {
            seenInputs.push(input);
            return new Promise((resolve) => {
              resolvePending = resolve;
            });
          },
          onEotDecision: (d) => decisions.push(d),
        },
        (t) => t,
        onEnv
      );

      session.emit('user_state_changed', {
        newState: 'speaking',
        speechTimestamp: Number.NaN,
        createdAt: Number.POSITIVE_INFINITY,
      });
      session.emit('metrics_collected', {
        metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Number.POSITIVE_INFINITY },
      });
      session.emit('user_state_changed', {
        newState: 'listening',
        speechTimestamp: Number.NaN,
        createdAt: Number.NaN,
      });
      session.emit('user_input_transcribed', {
        transcript: 'Yeah just got back',
        isFinal: true,
      });

      expect(seenInputs).toHaveLength(1);
      expect(Number.isFinite(seenInputs[0]?.silenceMs)).toBe(true);
      expect(Number.isFinite(seenInputs[0]?.waveformHints?.voicedMs ?? 0)).toBe(true);

      // Teardown runs BEFORE the in-flight predictor resolves -> stale result must be discarded!
      for (const fn of cleanups) fn();
      resolvePending({ probability: 0.95 });
      await new Promise<void>((r) => {
        setTimeout(r, 0);
      });

      expect(decisions).toHaveLength(0);
      expect(session.unfinishedTurnHoldMs?.('Yeah just got back')).toBe(UNPUNCTUATED_HOLD_MS);
    });
  });
});
