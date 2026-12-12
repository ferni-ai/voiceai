import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
import { endpointingDelays } from '../../../agents/shared/turn-patience.js';
import {
  createMultimodalEotEvaluator,
  livekitEotV11On,
  multimodalEotInkProfile,
} from '../multimodal-eot.js';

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
});
