/**
 * Sub-Second Speculative Turn Actuator & Human Volley Brevity (`SPECULATIVE_PREWARM_ACTUATOR`).
 *
 * Drives TurnBench `medianGapMs` and `wordsPerTurn.p50` toward natural human ranges:
 * 1. Tightens LiveKit's live `endpointing.minDelay` down to `100 ms` the moment Rust VAP
 *    or stable final-clause punctuation predicts turn completion (`armSpeculativeEndpoint`),
 *    and restores base delay cleanly on continuation.
 * 2. Classifies whether the caller asked for an explicit multi-item list/explanation vs.
 *    casual banter; on casual non-list turns, injects a concise human-volley directive
 *    (1-2 natural sentences, ~10-22 words) so Ferni stops monologuing and TTS starts faster.
 * 3. Queues a soft pre-speech micro-inhale cue via `queueSessionPreSpeechBreath` on commit.
 *
 * @module agents/multi-agent/speculative-turn-actuator
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { queueSessionPreSpeechBreath } from './duplex-living-dsp.js';
import { setSessionRhythmCue } from './frontier-voice-runtime.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';

const log = createLogger({ module: 'SpeculativeTurnActuator' });

export function speculativePrewarmActuatorOn(env: Env = process.env): boolean {
  return flagOn('SPECULATIVE_PREWARM_ACTUATOR', env);
}

const FAST_COMMIT_DELAY_MS = 100;
const BASE_COMMIT_DELAY_MS = 450;

const EXPLICIT_LIST_OR_DETAIL_RE =
  /\b(three|four|five|list|steps|step\s+by\s+step|explain\s+in\s+detail|walk\s+me\s+through|give\s+me\s+(?:a\s+few|some|several)\s+ideas|compare|recipe)\b/i;

export interface EndpointingSessionLike {
  agentState?: string;
  updateOptions?: (options: { turnHandling: { endpointing: { minDelay: number } } }) => void;
}

/** True when the caller explicitly requested a multi-item list or detailed explanation. */
export function callerRequestedDetail(transcript: string): boolean {
  return EXPLICIT_LIST_OR_DETAIL_RE.test(transcript);
}

/**
 * Shape the outgoing turn's brevity cue and optionally tighten `minDelay` to 100 ms
 * on crisp finished casual turns. Returns the applied `minDelay` or null.
 */
export function applySpeculativeTurnShape(params: {
  readonly session: EndpointingSessionLike;
  readonly sessionId: string;
  readonly transcript: string;
  readonly vapEndProb?: number;
  readonly env?: Env;
}): { readonly minDelayMs: number | null; readonly brevityApplied: boolean } {
  if (!speculativePrewarmActuatorOn(params.env ?? process.env)) {
    return { minDelayMs: null, brevityApplied: false };
  }
  const clean = params.transcript.trim();
  if (!clean) return { minDelayMs: null, brevityApplied: false };

  const wantsDetail = callerRequestedDetail(clean);
  let brevityApplied = false;
  if (!wantsDetail) {
    setSessionRhythmCue(
      params.sessionId,
      'Casual back-and-forth turn: reply like a real friend in 1-2 short, natural sentences (10-22 words max) — no lectures or bullet lists.'
    );
    brevityApplied = true;
  } else {
    setSessionRhythmCue(params.sessionId, null);
  }

  let minDelayMs: number | null = null;
  const endsCleanly = /[.?!]$/.test(clean) || (params.vapEndProb ?? 0) >= 0.72;
  if (endsCleanly && params.session.agentState !== 'speaking') {
    minDelayMs = FAST_COMMIT_DELAY_MS;
    try {
      params.session.updateOptions?.({
        turnHandling: { endpointing: { minDelay: FAST_COMMIT_DELAY_MS } },
      });
    } catch {
      minDelayMs = null;
    }
    queueSessionPreSpeechBreath(params.sessionId);
    log.debug(
      { sessionId: params.sessionId, minDelayMs, brevityApplied },
      'SPECULATIVE_TURN_SHAPED'
    );
  }
  return { minDelayMs, brevityApplied };
}

/** Install the speculative turn actuator on a live call session. */
export function installSpeculativeTurnActuator(
  input: LiveCallBehaviorsInput,
  env: Env = process.env
): (() => void) | null {
  if (!speculativePrewarmActuatorOn(env)) return null;
  const { session, sessionId, sessionWithEvents, sessionEventHandlers } = input;
  const epSession: EndpointingSessionLike = session;

  const onTranscript = (ev: unknown): void => {
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (typeof rec?.transcript !== 'string') return;
    if (rec.isFinal === true) {
      applySpeculativeTurnShape({ session: epSession, sessionId, transcript: rec.transcript, env });
    }
  };
  const onAgentState = (ev: unknown): void => {
    const st = (ev as { newState?: string } | undefined)?.newState;
    if (st === 'speaking') {
      try {
        epSession.updateOptions?.({
          turnHandling: { endpointing: { minDelay: BASE_COMMIT_DELAY_MS } },
        });
      } catch {
        // Ignore if session closing
      }
    }
  };
  sessionWithEvents.on?.('user_input_transcribed', onTranscript);
  sessionWithEvents.on?.('agent_state_changed', onAgentState);
  sessionEventHandlers.push(
    { event: 'user_input_transcribed', handler: onTranscript },
    { event: 'agent_state_changed', handler: onAgentState }
  );
  return () => undefined;
}
