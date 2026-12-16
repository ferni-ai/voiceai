/**
 * Smart-Turn v3.2 Neural ONNX + LiveKit VAD Endpointing Bridge (`SMART_TURN_VAD_EOT`, off by default).
 *
 * When enabled alongside `RUST_ACOUSTIC_EOT=on`, pairs Cartesia Ink-2 streaming transcription
 * with LiveKit Silero VAD + Rust Smart-Turn v3.2 CPU ONNX (`[1, 80, 800]` Whisper log-Mel)
 * so complete turns commit in 120-160 ms instead of waiting ~1100 ms for Ink-2 server EOT,
 * while trailing setup clauses or mid-thought inhales hold smoothly (580-950 ms).
 *
 * @module agents/multi-agent/smart-turn-vad-eot
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { updatePauseHoldEotHint } from '../../speech/output-control/index.js';
import type { AcousticEotEvaluation } from '../../speech/turn-taking/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import { isTrailingTagSetupClause } from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import type { VapEndpointingActuator } from './vap-endpointing-actuator.js';

const log = createLogger({ module: 'SmartTurnVadEot' });

const COMPLETE_TURN_MIN_DELAY_MS = 140;
const TRAILING_SETUP_HOLD_MS = 580;
const INCOMPLETE_HOLD_MIN_MS = 650;
const EVAL_MIN_INTERVAL_MS = 80;

interface SmartTurnPlaneLike {
  readonly flags: { readonly rustAcousticEot: boolean };
  readonly perception: {
    readonly isAcousticEotActive: boolean;
    readonly isUsingOnnxEot: boolean;
    readonly resetTurn: () => void;
  } | null;
  readonly evaluateEndOfTurn: (opts?: { readonly textEotProb?: number }) => AcousticEotEvaluation;
}

function smartTurnVadEotOn(env: Env = process.env): boolean {
  return flagOn('SMART_TURN_VAD_EOT', env);
}

function actuateSmartTurnDecision(params: {
  readonly sessionId?: string;
  readonly plane: SmartTurnPlaneLike;
  readonly endpointActuator: VapEndpointingActuator;
  readonly latestTranscript: string;
  readonly trigger: 'vad_end' | 'transcript';
  readonly textEotProb?: number;
  readonly nowMs: number;
}): void {
  const { sessionId, plane, endpointActuator, latestTranscript, trigger, textEotProb, nowMs } =
    params;
  if (latestTranscript.length > 0 && isTrailingTagSetupClause(latestTranscript)) {
    const minDelayMs = endpointActuator.onAcousticEot({
      probability: 0.32,
      threshold: 0.58,
      endTurn: false,
      recommendedWaitMs: TRAILING_SETUP_HOLD_MS,
      source: 'prosodic_acoustic_eot',
      reason: 'trailing_setup_clause',
    });
    if (sessionId) {
      updatePauseHoldEotHint(sessionId, {
        action: 'hold_turn',
        recommendedWaitMs: TRAILING_SETUP_HOLD_MS,
        probability: 0.32,
        recordedAt: nowMs,
      });
    }
    log.info(
      { sessionId, trigger, minDelayMs, reason: 'trailing_setup_clause' },
      'SMART_TURN_EOT_DECISION'
    );
    return;
  }

  const evaluation = plane.evaluateEndOfTurn({ textEotProb });
  const tunedWaitMs = evaluation.endTurn
    ? Math.min(evaluation.recommendedWaitMs, COMPLETE_TURN_MIN_DELAY_MS)
    : Math.max(evaluation.recommendedWaitMs, INCOMPLETE_HOLD_MIN_MS);
  const minDelayMs = endpointActuator.onAcousticEot({
    ...evaluation,
    recommendedWaitMs: tunedWaitMs,
  });
  if (sessionId) {
    updatePauseHoldEotHint(sessionId, {
      action: evaluation.endTurn ? 'end_turn' : 'hold_turn',
      recommendedWaitMs: evaluation.endTurn ? 0 : tunedWaitMs,
      probability: evaluation.probability,
      recordedAt: nowMs,
    });
  }
  log.info(
    {
      sessionId,
      trigger,
      source: evaluation.source,
      probability: Number(evaluation.probability.toFixed(3)),
      endTurn: evaluation.endTurn,
      tunedWaitMs,
      minDelayMs,
      reason: evaluation.reason,
    },
    'SMART_TURN_EOT_DECISION'
  );
}

/**
 * Attach live Rust Smart-Turn v3.2 ONNX endpointing control to a session's VAD turn loop.
 * Zero-cost no-op when `SMART_TURN_VAD_EOT` is off.
 */
export function attachSmartTurnVadEot(
  input: LiveCallBehaviorsInput,
  plane: SmartTurnPlaneLike,
  endpointActuator: VapEndpointingActuator,
  env: Env = process.env
): boolean {
  if (!smartTurnVadEotOn(env) || !plane.flags.rustAcousticEot) return false;
  const events = input.sessionWithEvents as {
    on?: (event: string, h: (ev: unknown) => void) => void;
  };
  if (!events.on) return false;

  const { sessionId } = input;
  log.info(
    {
      sessionId,
      usingOnnx: plane.perception?.isUsingOnnxEot ?? false,
      isAcousticEotActive: plane.perception?.isAcousticEotActive ?? false,
    },
    'SMART_TURN_VAD_EOT_ACTIVE'
  );

  let latestTranscript = '';
  let lastEvalAt = -Infinity;

  const runEval = (trigger: 'vad_end' | 'transcript', textEotProb?: number): void => {
    const nowMs = Date.now();
    if (trigger === 'transcript' && nowMs - lastEvalAt < EVAL_MIN_INTERVAL_MS) return;
    lastEvalAt = nowMs;
    actuateSmartTurnDecision({
      sessionId,
      plane,
      endpointActuator,
      latestTranscript,
      trigger,
      textEotProb,
      nowMs,
    });
  };

  const onUserState = (ev: unknown): void => {
    if ((ev as { newState?: string } | undefined)?.newState === 'listening') runEval('vad_end');
  };
  const onTranscript = (ev: unknown): void => {
    const t = (ev as { transcript?: string; isFinal?: boolean } | undefined) ?? {};
    if (t.transcript) latestTranscript = t.transcript.trim();
    if (t.isFinal && latestTranscript) runEval('transcript', 0.82);
  };
  const onAgentState = (ev: unknown): void => {
    if ((ev as { newState?: string } | undefined)?.newState !== 'speaking') return;
    latestTranscript = '';
    plane.perception?.resetTurn();
    endpointActuator.restoreBaseDelay();
  };

  events.on('user_state_changed', onUserState);
  events.on('user_input_transcribed', onTranscript);
  events.on('agent_state_changed', onAgentState);
  input.sessionEventHandlers.push(
    { event: 'user_state_changed', handler: onUserState },
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'agent_state_changed', handler: onAgentState }
  );
  return true;
}
