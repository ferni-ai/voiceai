/**
 * Frontier v11 Pre-EOT 50 Hz VAP Speculation, Backchannel Valley Shield & 8/8 vsHuman Cadence:
 * 1. `VAP_PRE_EOT_SPECULATION=on`: tightens `minDelay` to `100 ms` + releases `PAUSE_HOLD`
 *    when 50 Hz VAP predicts `pShift >= 0.65` on a clear punctuated utterance, while refusing
 *    short stubs (< 3 words) and trailing setup clauses (`"...onto my keyboard."`).
 * 2. Backchannel valley shield opens only when `pBackchannel >= 0.62 && pShift < 0.55` and
 *    expires cleanly after 320 ms or on turn shift/reset.
 * 3. `LIVING_SONIC_TEXTURE` Turn 3+ guides elastic `32-46` word riffs + subtle spoken filler
 *    with plain commas (zero em-dash markup artifacts).
 */

import { EventEmitter } from 'events';
import { describe, expect, it } from 'vitest';
import { attachPauseHold, pauseHoldHolding } from '../../../speech/output-control/pause-hold.js';
import { buildHumanMicroSpeechDirective } from '../human-micro-speech.js';
import { createVapEndpointingActuator } from '../vap-endpointing-actuator.js';
import { attachVapPreEotListeners, createVapPreEotSpeculator } from '../vap-pre-eot-speculator.js';

const vapProj = (pShift: number, pBackchannel: number) => ({
  pNowCaller: 0.2,
  pFutureCaller: 1 - pShift,
  pShift,
  pHold: 1 - pShift,
  pBackchannel,
  pInterrupt: 0.05,
  entropy: 0.3,
  speculativeTrigger: pShift >= 0.6,
  backchannelTrigger: pBackchannel >= 0.6,
  usingNativeVap: true,
  usingOnnx: true,
});

describe('Frontier v11 VAP Pre-EOT Speculator & 8/8 vsHuman Cadence', () => {
  it('E2E 1: VAP_PRE_EOT_SPECULATION tightens minDelay to 100 ms on clear shifts, protects setup clauses, and gates backchannel valleys', () => {
    const emitter = new EventEmitter();
    const sessionId = 'sess-v11-vap';
    const appliedDelays: number[] = [];
    const session = Object.assign(Object.create(null), {
      agentState: 'listening',
      updateOptions: (opts: { turnHandling: { endpointing: { minDelay: number } } }) => {
        appliedDelays.push(opts.turnHandling.endpointing.minDelay);
      },
    });
    const actuator = createVapEndpointingActuator(session, 300, sessionId);
    const env = { VAP_PRE_EOT_SPECULATION: 'on', PAUSE_HOLD: 'on' };
    const detachHold = attachPauseHold(emitter, sessionId, env);

    // Off by default -> null
    expect(
      createVapPreEotSpeculator({ sessionId, endpointActuator: actuator, env: {} })
    ).toBeNull();

    const spec = createVapPreEotSpeculator({ sessionId, endpointActuator: actuator, env });
    expect(spec).not.toBeNull();
    attachVapPreEotListeners(
      {
        session,
        sessionWithEvents: emitter,
        sessionEventHandlers: [],
        sessionId,
        userId: 'u1',
        cleanupFunctions: [],
      },
      spec
    );

    // 1. Backchannel valley opens on high pBackchannel + low pShift and expires after 320 ms
    expect(spec?.onBackchannelWindow(vapProj(0.25, 0.75), 1000)).toBe(true);
    expect(spec?.isSafeBackchannelWindow(1200)).toBe(true);
    expect(spec?.isSafeBackchannelWindow(1400)).toBe(false);

    // 2a. Unpunctuated mid-sentence interim breath is NEVER speculated early (prevents false starts)
    emitter.emit('user_input_transcribed', {
      transcript: 'My cat just knocked my entire coffee',
      isFinal: false,
    });
    expect(spec?.onSpeculativeTurnShift(vapProj(0.88, 0.1), 1800)).toBe(false);

    // 2b. Trailing setup clause ("...onto my keyboard.") is NEVER speculated early
    emitter.emit('user_input_transcribed', {
      transcript: 'My cat knocked water onto my keyboard.',
      isFinal: true,
    });
    expect(spec?.onSpeculativeTurnShift(vapProj(0.88, 0.1), 2000)).toBe(false);

    // 3. Clear finalized punctuated turn -> tightens minDelay to 100 ms & releases PAUSE_HOLD
    emitter.emit('user_input_transcribed', {
      transcript: 'She looked me dead in the eye.',
      isFinal: true,
    });
    expect(spec?.onSpeculativeTurnShift(vapProj(0.71, 0.1), Date.now())).toBe(true);
    expect(appliedDelays.at(-1)).toBe(100);
    emitter.emit('metrics_collected', {
      metrics: { type: 'eou_metrics', lastSpeakingTimeMs: Date.now() - 500 },
    });
    emitter.emit('agent_state_changed', { newState: 'thinking' });
    expect(pauseHoldHolding(sessionId)).toBe(false);

    // 4. Agent speaks -> resets turn state cleanly
    emitter.emit('agent_state_changed', { newState: 'speaking' });
    expect(spec?.isSafeBackchannelWindow(Date.now())).toBe(false);

    detachHold?.();
  });

  it('E2E 2: LIVING_SONIC_TEXTURE Turn 3+ invites elastic 32-46 word riffs with subtle spoken filler and zero em-dash artifacts', () => {
    const turn3 = buildHumanMicroSpeechDirective({
      personaId: 'ferni',
      transcript: "I'm starting to think she's plotting against me.",
      turnIndex: 3,
      env: { LIVING_SONIC_TEXTURE: 'on' },
    });
    expect(turn3?.cue).toContain('32-46');
    expect(turn3?.cue).toContain('"uh," or "um,"');
    expect(turn3?.cue).not.toContain('wait—');
  });
});
