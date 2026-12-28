/**
 * Regression & concurrency-guard tests for prod LOOP_STALL + Silero VAD slow-inference fixes.
 */

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  RustHumanPerceptionSession,
  type AcousticEotEvaluation,
} from '../../../speech/turn-taking/index.js';
import type { LiveCallBehaviorsInput } from '../live-call-behaviors.js';
import {
  getSessionHumanAudioPlane,
  installSelfVoiceGate,
} from '../self-voice-gate/session-gate.js';
import { attachSmartTurnVadEot } from '../smart-turn-vad-eot.js';
import { installTurnTakingExperiments } from '../turn-taking-wiring.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';

const DOCKERFILE = join(resolve(__dirname, '../../../..'), 'docker/Dockerfile.agent');

const makeEval = (probability: number, endTurn = true): AcousticEotEvaluation => ({
  probability,
  threshold: 0.58,
  endTurn,
  recommendedWaitMs: endTurn ? 140 : 750,
  source: 'onnx_acoustic_eot',
  reason: 'onnx_fused_acoustic_eot',
});

describe('Event-loop & Silero VAD ONNX stall prevention', () => {
  it('pins libuv, OpenMP, BLAS, ORT, and Rayon thread pools in docker/Dockerfile.agent', () => {
    const src = readFileSync(DOCKERFILE, 'utf8');
    for (const entry of [
      'UV_THREADPOOL_SIZE=12',
      'OMP_NUM_THREADS=1',
      'OPENBLAS_NUM_THREADS=1',
      'MKL_NUM_THREADS=1',
      'ORT_INTRA_OP_NUM_THREADS=1',
      'ORT_INTER_OP_NUM_THREADS=1',
      'ORT_NUM_THREADS=1',
      'RAYON_NUM_THREADS=2',
    ]) {
      expect(src).toContain(entry);
    }
  });

  it('turn-taking-wiring uses async EOT only on pause/final and drops stale verdicts', async () => {
    const appliedDelays: number[] = [];
    const session = Object.assign(new EventEmitter(), {
      agentState: 'listening',
      updateOptions: (o: { turnHandling: { endpointing: { minDelay: number } } }) => {
        appliedDelays.push(o.turnHandling.endpointing.minDelay);
      },
    });
    const env = { LIVEKIT_EOT_V1_1: 'on', RUST_ACOUSTIC_EOT: 'on' };
    const handlers: Array<{ event: string; handler: (...args: unknown[]) => void }> = [];
    const cleanups: Array<() => void> = [];
    const baseInput = {
      session: session as unknown as LiveCallBehaviorsInput['session'],
      sessionWithEvents: session,
      sessionEventHandlers: handlers,
      cleanupFunctions: cleanups,
      sessionId: 'sess-async-wiring',
      userId: 'u1',
    };
    installSelfVoiceGate(baseInput, env);

    const plane = getSessionHumanAudioPlane(session);
    if (!plane) throw new Error('expected human audio plane');
    const syncSpy = vi.spyOn(plane, 'evaluateEndOfTurn');
    const asyncResolvers: Array<(v: AcousticEotEvaluation) => void> = [];
    const asyncSpy = vi.spyOn(plane, 'evaluateEndOfTurnAsync').mockImplementation(
      () =>
        new Promise<AcousticEotEvaluation>((resolveEval) => {
          asyncResolvers.push(resolveEval);
        })
    );

    installTurnTakingExperiments(
      { ...baseInput, primaryPredictor: async () => ({ probability: 0.85 }) },
      (t) => t,
      env
    );

    // Mid-speech interim partials must NOT dispatch acoustic ONNX inference
    session.emit('user_state_changed', { newState: 'speaking', speechTimestamp: 1000 });
    session.emit('user_input_transcribed', { transcript: 'I was thinking', isFinal: false });
    session.emit('user_input_transcribed', { transcript: 'I was thinking about', isFinal: false });
    await vi.waitFor(() => expect(syncSpy).toHaveBeenCalledTimes(0));
    expect(asyncSpy).toHaveBeenCalledTimes(0);

    // Speech end & final transcript dispatch async EOT (never sync)
    session.emit('user_state_changed', { newState: 'listening', speechTimestamp: 1600 });
    await vi.waitFor(() => expect(asyncSpy).toHaveBeenCalledTimes(1));
    session.emit('user_input_transcribed', { transcript: 'About dinner.', isFinal: true });
    await vi.waitFor(() => expect(asyncSpy).toHaveBeenCalledTimes(2));
    expect(syncSpy).toHaveBeenCalledTimes(0);

    // Stale first resolution is dropped; latest updates actuator
    asyncResolvers[0]?.(makeEval(0.2, false));
    await Promise.resolve();
    const beforeLatest = appliedDelays.length;
    asyncResolvers[1]?.(makeEval(0.92, true));
    await vi.waitFor(() => expect(appliedDelays.length).toBeGreaterThan(beforeLatest));
    for (const fn of cleanups) fn();
  });

  it('turn-taking-wiring respects active Smart-Turn setup holds when async EOT resolves', async () => {
    const appliedDelays: number[] = [];
    const session = Object.assign(new EventEmitter(), {
      agentState: 'listening',
      updateOptions: (o: { turnHandling: { endpointing: { minDelay: number } } }) => {
        appliedDelays.push(o.turnHandling.endpointing.minDelay);
      },
    });
    const env = { LIVEKIT_EOT_V1_1: 'on', RUST_ACOUSTIC_EOT: 'on', SMART_TURN_VAD_EOT: 'on' };
    const cleanups: Array<() => void> = [];
    const baseInput = {
      session: session as unknown as LiveCallBehaviorsInput['session'],
      sessionWithEvents: session,
      sessionEventHandlers: [] as Array<{ event: string; handler: (...args: unknown[]) => void }>,
      cleanupFunctions: cleanups,
      sessionId: 'sess-smart-hold-guard',
      userId: 'u1',
    };
    installSelfVoiceGate(baseInput, env);
    const plane = getSessionHumanAudioPlane(session);
    if (!plane) throw new Error('expected human audio plane');
    let resolveWiringEval!: (v: AcousticEotEvaluation) => void;
    vi.spyOn(plane, 'evaluateEndOfTurnAsync').mockImplementation(
      () =>
        new Promise<AcousticEotEvaluation>((resolveEval) => {
          resolveWiringEval = resolveEval;
        })
    );
    installTurnTakingExperiments(
      { ...baseInput, primaryPredictor: async () => ({ probability: 0.9 }) },
      (t) => t,
      env
    );

    // Activate a Smart-Turn trailing setup clause hold on the same sessionId
    const holdActuator = createVapEndpointingActuator(session, 300, 'sess-smart-hold-guard');
    attachSmartTurnVadEot(baseInput, plane, holdActuator, env);
    session.emit('user_input_transcribed', {
      transcript: 'Okay so my cat just knocked water onto my keyboard.',
      isFinal: true,
    });
    await vi.waitFor(() => expect(resolveWiringEval).toBeDefined());
    const delaysBeforeResolve = appliedDelays.length;
    resolveWiringEval(makeEval(0.95, true));
    await Promise.resolve();
    await Promise.resolve();
    expect(appliedDelays.length).toBe(delaysBeforeResolve);
    for (const fn of cleanups) fn();
  });

  it('coalesces burst RustHumanPerceptionSession.evaluateEndOfTurnAsync calls (max concurrency 1)', async () => {
    let active = 0;
    let peakActive = 0;
    const seenProbs: Array<number | undefined> = [];
    const resolvers: Array<() => void> = [];

    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeAcousticEot: class {
          evaluate = vi.fn(() => {
            throw new Error('sync evaluate must not be invoked');
          });
          evaluateAsync = vi.fn(async (input) => {
            active += 1;
            peakActive = Math.max(peakActive, active);
            seenProbs.push(input.textEotProb);
            await new Promise<void>((r) => {
              resolvers.push(r);
            });
            active -= 1;
            return makeEval(input.textEotProb ?? 0.5, true);
          });
          isUsingOnnx = () => true;
        },
      },
    });
    session.processMicFrame(new Int16Array(3200).fill(4096), 1000, 16_000);

    const promises = Array.from({ length: 12 }, (_, idx) =>
      session.evaluateEndOfTurnAsync({ textEotProb: (idx + 1) / 12 })
    );
    expect(active).toBe(1);
    resolvers[0]?.();
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[1]?.();

    const results = await Promise.all(promises);
    expect(peakActive).toBe(1);
    expect(seenProbs).toHaveLength(2);
    expect(seenProbs[0]).toBeCloseTo(1 / 12, 4);
    expect(seenProbs[1]).toBeCloseTo(1, 4);
    expect(results[11]?.probability).toBeCloseTo(1, 4);
  });

  it('attachSmartTurnVadEot never overlaps concurrent evaluateEndOfTurnAsync calls', async () => {
    const emitter = new EventEmitter();
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: vi.fn(),
    });
    const actuator = createVapEndpointingActuator(session, 300, 'sess-smart-turn-coalesce');
    let active = 0;
    let peakActive = 0;
    const resolvers: Array<(v: AcousticEotEvaluation) => void> = [];
    const plane = {
      flags: { rustAcousticEot: true },
      perception: { isAcousticEotActive: true, isUsingOnnxEot: true, resetTurn: vi.fn() },
      evaluateEndOfTurn: vi.fn(),
      evaluateEndOfTurnAsync: vi.fn(
        () =>
          new Promise<AcousticEotEvaluation>((resolveEval) => {
            active += 1;
            peakActive = Math.max(peakActive, active);
            resolvers.push((val) => {
              active -= 1;
              resolveEval(val);
            });
          })
      ),
    };

    attachSmartTurnVadEot(
      {
        session,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId: 'sess-smart-turn-coalesce',
        userId: 'u1',
        cleanupFunctions: [],
      },
      plane,
      actuator,
      { SMART_TURN_VAD_EOT: 'on', RUST_ACOUSTIC_EOT: 'on' }
    );

    emitter.emit('user_state_changed', { newState: 'listening' });
    emitter.emit('user_input_transcribed', { transcript: 'First sentence.', isFinal: true });
    emitter.emit('user_input_transcribed', { transcript: 'Second sentence.', isFinal: true });
    emitter.emit('user_state_changed', { newState: 'listening' });

    expect(active).toBe(1);
    expect(plane.evaluateEndOfTurnAsync).toHaveBeenCalledTimes(1);
    resolvers[0]?.(makeEval(0.9, true));
    await vi.waitFor(() => expect(plane.evaluateEndOfTurnAsync).toHaveBeenCalledTimes(2));
    expect(peakActive).toBe(1);
    resolvers[1]?.(makeEval(0.95, true));
    await Promise.resolve();
    expect(active).toBe(0);
  });

  it('keeps event-loop tick lag below 50 ms under 100-frame burst mic + async EOT load', async () => {
    const sleep = (ms: number): Promise<void> =>
      new Promise((r) => {
        setTimeout(r, ms);
      });
    const session = new RustHumanPerceptionSession({
      bindings: {
        NativeAcousticEot: class {
          evaluate = vi.fn(() => makeEval(0.5, false));
          evaluateAsync = vi.fn(async () => {
            await sleep(10);
            return makeEval(0.9, true);
          });
          isUsingOnnx = () => true;
        },
      },
    });

    let maxLagMs = 0;
    let lastTick = performance.now();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sampleTick = (): void => {
      if (stopped) return;
      const now = performance.now();
      maxLagMs = Math.max(maxLagMs, now - lastTick - 10);
      lastTick = now;
      timer = setTimeout(sampleTick, 10);
    };
    timer = setTimeout(sampleTick, 10);
    try {
      const frame = new Int16Array(320).fill(1500);
      const pending: Array<Promise<AcousticEotEvaluation>> = [];
      for (let i = 0; i < 100; i++) {
        session.processMicFrame(frame, i * 20, 16_000);
        if (i % 5 === 0) pending.push(session.evaluateEndOfTurnAsync({ textEotProb: 0.7 }));
        // eslint-disable-next-line no-await-in-loop -- yield across simulated 20 ms bursts
        if (i % 10 === 0) await sleep(2);
      }
      await Promise.all(pending);
      expect(maxLagMs).toBeLessThan(50);
    } finally {
      stopped = true;
      if (timer) clearTimeout(timer);
    }
  });
});
