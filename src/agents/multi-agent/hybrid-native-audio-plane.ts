/**
 * Sub-500 ms Hybrid Native-Audio & Reflexive Onset Plane (`HYBRID_NATIVE_AUDIO_PLANE`).
 *
 * Bridges Ferni's low-level Rust `HumanAudioPlane` (AEC + spatial duplex mixer + ECAPA
 * voiceprint + prosody subtext) with dual-lane turn execution:
 * 1. **Safety / Tool / Action Lane (`grounded_cascade`)**: Crisis turns, explicit tool/action
 *    requests (calling, texting, reminders, calendar, memory edits), and detailed list turns
 *    ALWAYS stay on the grounded `llmNode` + CrisisGate + UnifiedActionGate path.
 * 2. **Sub-350 ms Native-Audio Lane (`native_audio_fast`)**: When `VOICE_PIPELINE` is
 *    `gemini-native-audio` (with `AudioCrisisGovernor` attached), casual turns execute on
 *    direct audio-in/audio-out while Rust AEC, duplex duck/yield, and live vision stay active.
 * 3. **Sub-500 ms Reflexive Onset Lane (`reflex_onset_bridge`)**: On `cartesia-cascade`,
 *    triggers a micro pre-speech inhale (`queueSessionPreSpeechBreath`) + contextual onset
 *    timing hint within 120 ms on casual turns so perceived turn gap hits the 200-500 ms
 *    Levinson & Torreira human sweet spot without ever risking a crisis-gate bypass.
 *
 * @module agents/multi-agent/hybrid-native-audio-plane
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getSessionAcousticScene } from './acoustic-scene-mirror.js';
import { queueSessionPreSpeechBreath } from './duplex-living-dsp.js';
import { callerRequestedDetail, isTrailingTagSetupClause } from './human-micro-speech.js';
import type { LiveCallBehaviorsInput } from './live-call-behaviors.js';
import { getActiveRoomSpeaker } from './room-voiceprint-tracker.js';

const log = createLogger({ module: 'HybridNativeAudioPlane' });

function hybridNativeAudioPlaneOn(env: Env = process.env): boolean {
  return flagOn('HYBRID_NATIVE_AUDIO_PLANE', env);
}

type HybridTurnLane = 'grounded_cascade' | 'native_audio_fast' | 'reflex_onset_bridge';

interface HybridTurnLaneDecision {
  readonly lane: HybridTurnLane;
  readonly reason: string;
  readonly targetOnsetMs: number;
  readonly queuePreSpeechBreath: boolean;
}

const TOOL_OR_ACTION_RE =
  /\b(?:call\s+\w+|text\s+\w+|send\s+(?:a|an)\s+(?:text|email|message)|remind\s+me|set\s+a\s+reminder|calendar|schedule|book\s+a|weather|play\s+music|remember\s+that|forget\s+that|warm\s+transfer|check\s+my)\b/i;

/**
 * Pure, deterministic turn-lane router preserving crisis safety & tool grounding invariants.
 */
function resolveHybridTurnLane(params: {
  readonly transcript: string;
  readonly pipeline?: string;
  readonly hasAudioCrisisGovernor?: boolean;
  readonly isGraveCall?: boolean;
  readonly isCrisisTurn?: (transcript: string) => boolean;
  readonly env?: Env;
}): HybridTurnLaneDecision {
  const env = params.env ?? process.env;
  if (!hybridNativeAudioPlaneOn(env)) {
    return {
      lane: 'grounded_cascade',
      reason: 'flag_off',
      targetOnsetMs: 900,
      queuePreSpeechBreath: false,
    };
  }
  const clean = params.transcript.trim();
  if (!clean) {
    return {
      lane: 'grounded_cascade',
      reason: 'empty_turn',
      targetOnsetMs: 900,
      queuePreSpeechBreath: false,
    };
  }
  // Safety invariant: crisis or grave calls ALWAYS stay on grounded crisis-gated lane
  if (params.isGraveCall || params.isCrisisTurn?.(clean)) {
    return {
      lane: 'grounded_cascade',
      reason: 'crisis_safety_invariant',
      targetOnsetMs: 800,
      queuePreSpeechBreath: false,
    };
  }
  if (TOOL_OR_ACTION_RE.test(clean) || callerRequestedDetail(clean)) {
    return {
      lane: 'grounded_cascade',
      reason: 'grounded_tool_or_detail',
      targetOnsetMs: 900,
      queuePreSpeechBreath: false,
    };
  }
  if (isTrailingTagSetupClause(clean)) {
    return {
      lane: 'grounded_cascade',
      reason: 'trailing_tag_setup_hold',
      targetOnsetMs: 700,
      queuePreSpeechBreath: false,
    };
  }

  const pipeline = params.pipeline ?? env.VOICE_PIPELINE ?? 'cartesia-cascade';
  if (pipeline === 'gemini-native-audio' && params.hasAudioCrisisGovernor) {
    return {
      lane: 'native_audio_fast',
      reason: 'native_audio_with_crisis_governor',
      targetOnsetMs: 280,
      queuePreSpeechBreath: true,
    };
  }

  return {
    lane: 'reflex_onset_bridge',
    reason: 'casual_sub500_reflex_onset',
    targetOnsetMs: 320,
    queuePreSpeechBreath: true,
  };
}

interface HybridPlaneMetrics {
  readonly totalTurns: number;
  readonly reflexOnsetCount: number;
  readonly nativeAudioCount: number;
  readonly groundedFallbackCount: number;
}

const sessionMetrics = new Map<string, HybridPlaneMetrics>();

/** Install the sub-500 ms hybrid native-audio / reflexive onset coordinator on a live call. */
export function installHybridNativeAudioPlane(
  input: LiveCallBehaviorsInput,
  env: Env = process.env,
  opts?: {
    readonly pipeline?: string;
    readonly hasAudioCrisisGovernor?: boolean;
    readonly isGraveCall?: boolean;
    readonly isCrisisTurn?: (transcript: string) => boolean;
    readonly onDecision?: (decision: HybridTurnLaneDecision, metrics: HybridPlaneMetrics) => void;
  }
): (() => void) | null {
  if (!hybridNativeAudioPlaneOn(env)) return null;
  const { sessionId, sessionWithEvents, sessionEventHandlers } = input;
  let totalTurns = 0;
  let reflexOnsetCount = 0;
  let nativeAudioCount = 0;
  let groundedFallbackCount = 0;

  const updateMetrics = (): void => {
    sessionMetrics.set(sessionId, {
      totalTurns,
      reflexOnsetCount,
      nativeAudioCount,
      groundedFallbackCount,
    });
  };
  updateMetrics();

  const logLane = (decision: HybridTurnLaneDecision): void => {
    log.debug(
      {
        sessionId,
        lane: decision.lane,
        reason: decision.reason,
        targetOnsetMs: decision.targetOnsetMs,
        scene: getSessionAcousticScene(sessionId)?.scene ?? 'normal',
        ownerSpeaking: getActiveRoomSpeaker(sessionId)?.isOwner ?? true,
      },
      'HYBRID_NATIVE_AUDIO_LANE'
    );
  };

  const onTranscript = (ev: unknown): void => {
    const rec = ev as { transcript?: unknown; isFinal?: unknown } | undefined;
    if (rec?.isFinal !== true || typeof rec.transcript !== 'string') return;
    totalTurns += 1;
    const decision = resolveHybridTurnLane({
      transcript: rec.transcript,
      pipeline: opts?.pipeline,
      hasAudioCrisisGovernor: opts?.hasAudioCrisisGovernor,
      isGraveCall: opts?.isGraveCall,
      isCrisisTurn: opts?.isCrisisTurn,
      env,
    });
    if (decision.lane === 'native_audio_fast') nativeAudioCount += 1;
    else if (decision.lane === 'reflex_onset_bridge') reflexOnsetCount += 1;
    else groundedFallbackCount += 1;

    if (decision.queuePreSpeechBreath) {
      queueSessionPreSpeechBreath(sessionId);
    }
    updateMetrics();
    const current = sessionMetrics.get(sessionId);
    if (current) opts?.onDecision?.(decision, current);
    logLane(decision);
  };

  sessionWithEvents.on?.('user_input_transcribed', onTranscript);
  sessionEventHandlers.push({ event: 'user_input_transcribed', handler: onTranscript });
  return () => {
    sessionMetrics.delete(sessionId);
  };
}
