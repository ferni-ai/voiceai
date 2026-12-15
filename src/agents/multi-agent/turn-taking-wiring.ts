/**
 * Session wiring for Wave 8 turn-taking experiments:
 * LIVEKIT_EOT_V1_1, FULL_DUPLEX_OVERLAP_ARBITER, and TASTE2_BOUNDARY_TRUNCATION.
 * All three are off by default; when off, zero listeners or ledgers are attached.
 *
 * @module agents/multi-agent/turn-taking-wiring
 */

import type { Env } from '../../config/env-flag.js';
import {
  attachDeliveredBoundaryLedger,
  classifyOverlap,
  createDeliveredBoundaryLedger,
  createMultimodalEotEvaluator,
  fullDuplexOverlapArbiterOn,
  livekitEotV11On,
  taste2BoundaryTruncationOn,
  type OverlapArbiterDecision,
  type OverlapSignal,
} from '../../speech/turn-taking/index.js';
import {
  getSessionEndpointingActuator,
  getSessionHumanAudioPlane,
} from './self-voice-gate/session-gate.js';

export function overlapArbiterForSession(
  sessionId: string,
  env: Env = process.env,
  session?: object
): ((signal: OverlapSignal) => OverlapArbiterDecision) | undefined {
  if (!fullDuplexOverlapArbiterOn(env)) return undefined;
  return (signal) => {
    const plane = session ? getSessionHumanAudioPlane(session) : undefined;
    if (plane) return plane.arbitrateOverlap({ ...signal, sessionId });
    return classifyOverlap({ ...signal, sessionId });
  };
}

export function installTurnTakingExperiments(
  opts: {
    session: object;
    sessionWithEvents: { on?: (event: string, handler: (...args: unknown[]) => void) => void };
    sessionEventHandlers: Array<{ event: string; handler: (...args: unknown[]) => void }>;
    cleanupFunctions: Array<() => void>;
    sessionId: string;
  },
  unlabel: (t: string) => string,
  env: Env = process.env
): void {
  if (taste2BoundaryTruncationOn(env)) {
    opts.cleanupFunctions.push(
      attachDeliveredBoundaryLedger(
        opts.session,
        opts.sessionId,
        createDeliveredBoundaryLedger(),
        env
      )
    );
  }
  if (livekitEotV11On(env) && opts.sessionWithEvents.on) {
    const eot = createMultimodalEotEvaluator();
    const onItem = (ev: unknown): void => {
      const item = (ev as { item?: { role?: string; textContent?: string } })?.item;
      if (item?.role === 'assistant' && item.textContent)
        eot.setPriorAgentUtterance(item.textContent);
    };
    const onFinal = (ev: unknown): void => {
      const t = (ev as { transcript?: string; isFinal?: boolean }) ?? {};
      if (!t.isFinal || !t.transcript) return;
      const plane = getSessionHumanAudioPlane(opts.session);
      void eot
        .evaluate({
          priorAgentUtterance: eot.getPriorAgentUtterance(),
          callerTranscript: unlabel(t.transcript),
          silenceMs: 300,
          sessionId: opts.sessionId,
        })
        .then((res) => {
          const acoustic = plane?.evaluateEndOfTurn({ textEotProb: res.probability });
          if (acoustic) {
            getSessionEndpointingActuator(opts.session)?.onAcousticEot(acoustic);
          }
        });
    };
    opts.sessionWithEvents.on('conversation_item_added', onItem);
    opts.sessionWithEvents.on('user_input_transcribed', onFinal);
    opts.sessionEventHandlers.push(
      { event: 'conversation_item_added', handler: onItem },
      { event: 'user_input_transcribed', handler: onFinal }
    );
  }
}
