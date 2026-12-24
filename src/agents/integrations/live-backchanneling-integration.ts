/**
 * Live Backchanneling Integration for Voice Agent
 *
 * > "We believe in making AI human, and the decisions we make will reflect that."
 *
 * Integrates breath-pause-aware backchanneling into the voice agent's audio pipeline.
 * This enables Ferni to give soft verbal feedback ("mm-hmm", "yeah") DURING user
 * speech at natural breath pauses, making conversations feel more human.
 *
 * Key insight from Sesame's research:
 * "When a friend listens to you, they don't sit in silence until you're done.
 * They nod, they react, they show they're with you."
 *
 * @module live-backchanneling-integration
 *
 * @note STATUS: INTEGRATED ✅
 * This integration is exported from index.ts. Use initializeLiveBackchanneling()
 * in the voice agent's audio pipeline setup to enable live backchanneling.
 */

import type { voice } from '@livekit/agents';
import type { AudioFrame } from '@livekit/rtc-node';
import {
  getBreathPauseDetector,
  getLiveBackchannelingService,
  type LiveBackchannelContext,
} from '../../speech/live-backchanneling/index.js';
import { getLogger, replyForLog } from '../../utils/safe-logger.js';
import { trackBackchannelEvent } from './speech-metrics-integration.js';
// Speech coordination for centralized speech management
import { coordinatedSay } from '../../speech/coordination/index.js';
import {
  decideBackchannel,
  heavyMoment,
  LAUGH_CLIP,
  personaBackchannelProfile,
  pickBackchannel,
  shouldLaughAlong,
} from './backchannel-policy.js';
import {
  forgetCallerTurns,
  noteCallerTurn,
  recentCallerTurns,
} from '../../speech/adaptive-ssml/heavy-moment.js';
import { pickContextualBackchannel, REACTIONS } from './backchannel-context.js';
import { callIsGrave } from './presence-heavy.js';
import { heavyCallSticky } from './heavy-call-sticky.js';
import { ferniEnergyFor } from '../../speech/tts-gateway/director/ferni-energy.js';
import { laughCapOn, nextReplyMayLaugh, recordLaugh } from '../personas/laugh-ledger.js';
import {
  backchannelAudioClockEnabled,
  PauseClock,
  STALE_FRAME_MS,
} from './backchannel-pause-clock.js';
import {
  backchannelPauseMs,
  backchannelTimingEnabled,
  createBackchannelBag,
} from './backchannel-timing.js';
import { isHeavyMood } from './presence-watcher.js';
import { shouldAllowBackchannelInValley } from '../multi-agent/human-delight-engine.js';
import { isBackchannelBlockedByVap } from '../multi-agent/vap-pre-eot-speculator.js';

function blockedByBackchannelValley(
  sessionId: string,
  pauseMs: number,
  partialTranscript?: string
): boolean {
  const guard = shouldAllowBackchannelInValley({
    pauseMs,
    vapTurnShiftImminent: isBackchannelBlockedByVap(sessionId),
    partialTranscript,
  });
  if (!guard.allow)
    log.debug({ reason: guard.reason, pauseMs }, 'backchannel blocked by valley guard');
  return !guard.allow;
}

const log = getLogger().child({ module: 'LiveBackchannelingIntegration' });

// ============================================================================
// TYPES
// ============================================================================

export interface LiveBackchannelConfig {
  /** Enable live backchanneling during user speech */
  enabled: boolean;
  /** Minimum turns before starting live backchannels (build rapport first) */
  minTurns: number;
  /** Minimum interval between live backchannels (ms) */
  minIntervalMs: number;
  /**
   * Play a cached clip for this text (e.g. "Mm-hmm"); returns false if it
   * could not. When set, backchannels are clips on a side track and follow
   * backchannel-policy.ts instead of being spoken as agent turns.
   */
  playClip?: (text: string, opts?: { pauseStartedAt?: number }) => boolean;
  /**
   * Take back a clip played moments ago (REACTION_SIDETRACK=direct); true if
   * it was dropped. Called when the caller resumes in the pause we reacted to.
   */
  cancelClip?: () => boolean;
}

/** A pause must last this long before it counts: gaps inside words are shorter. */
const CLIP_PAUSE_MIN_MS = 220;

export interface LiveBackchannelState {
  /** Session ID */
  sessionId: string;
  /** Persona ID */
  personaId: string;
  /** Current turn count */
  turnCount: number;
  /** Last backchannel time */
  lastBackchannelAt: number;
  /** Is agent currently speaking? */
  isAgentSpeaking: boolean;
  /** Current user emotion */
  currentEmotion?: { primary: string; intensity: number; distressLevel?: number };
  /** User speech start time for this utterance */
  userSpeechStartTime: number | null;
  /** The user's words so far this turn (interim transcript) */
  partialTranscript?: string;
}

export interface LiveBackchannelIntegration {
  /** Process an audio frame for breath pause detection */
  processAudioFrame: (frame: AudioFrame) => void;
  /** Update state from voice agent */
  updateState: (update: Partial<LiveBackchannelState>) => void;
  /** Record that a new turn started */
  onNewTurn: () => void;
  /** Get current breath pause stats (for debugging) */
  getStats: () => { totalPauses: number; breathPauseCount: number; averagePauseMs?: number };
  /** Cleanup */
  cleanup: () => void;
}

// ============================================================================
// DEFAULT CONFIG
// ============================================================================

const DEFAULT_CONFIG: LiveBackchannelConfig = {
  enabled: true,
  minTurns: 2, // Build some rapport before live backchanneling
  minIntervalMs: 4000, // At least 4s between live backchannels
};

// ============================================================================
// INTEGRATION FACTORY
// ============================================================================

/**
 * Initialize live backchanneling integration for a voice agent session
 *
 * @param sessionId - Session ID
 * @param personaId - Current persona ID
 * @param session - Voice agent session (for saying backchannels)
 * @param isAgentSpeakingFn - Function to check if agent is currently speaking
 * @param config - Configuration overrides
 */
export function initializeLiveBackchanneling<T>(
  sessionId: string,
  personaId: string,
  session: voice.AgentSession<T>,
  isAgentSpeakingFn: () => boolean,
  config: Partial<LiveBackchannelConfig> = {}
): LiveBackchannelIntegration {
  // A caller's `enabled` can turn them off (a native-audio model).
  const cfg = {
    ...DEFAULT_CONFIG,
    ...config,
    enabled: config.enabled ?? true,
  };

  // Get session-scoped services
  const breathDetector = getBreathPauseDetector(sessionId);
  const backchannelService = getLiveBackchannelingService(sessionId);

  // State
  const state: LiveBackchannelState = {
    sessionId,
    personaId,
    turnCount: 0,
    lastBackchannelAt: 0,
    isAgentSpeaking: false,
    userSpeechStartTime: null,
  };

  log.info(
    { sessionId, personaId, enabled: cfg.enabled, clips: Boolean(cfg.playClip) },
    '🎤 Live backchanneling initialized'
  );

  // Clip mode: one decision per pause, once it has lasted CLIP_PAUSE_MIN_MS.
  let decidedThisPause = false;
  let agentWasSpeaking = false;
  let agentStoppedAt = 0;
  let lastClip: string | null = null;
  let lastLaughTurn: number | null = null;
  // The caller's latest words, kept across segments and turns for the heavy-moment check.
  const heard = `listen:${sessionId}`;

  let clipThisPause = false;
  // BACKCHANNEL_AUDIO_CLOCK=on: pauses timed on the audio, not on when we read it.
  const clock = cfg.playClip && backchannelAudioClockEnabled() ? new PauseClock() : null;
  // BACKCHANNEL_TIMING=on: wait longer unless they ended a sentence, and vary the takes.
  const bag = cfg.playClip && backchannelTimingEnabled() ? createBackchannelBag() : null;
  const minPauseMs = (): number =>
    bag ? backchannelPauseMs(state.partialTranscript ?? '') : CLIP_PAUSE_MIN_MS;
  const pause = clock
    ? {
        speaking: () => clock.userSpeaking(),
        breath: () => clock.isBreathPause(),
        ms: () => clock.pauseMs(),
        startedAt: () => clock.pauseStartedAt() ?? Date.now(),
      }
    : {
        speaking: () => breathDetector.isUserSpeaking(),
        breath: () => breathDetector.isBreathPause(),
        ms: () => breathDetector.getCurrentPauseDuration(),
        startedAt: () => Date.now() - breathDetector.getCurrentPauseDuration(),
      };

  const considerClip = (
    playClip: (text: string, opts?: { pauseStartedAt?: number }) => boolean
  ): void => {
    if (clipThisPause && pause.speaking()) {
      clipThisPause = false;
      // The caller carried on before the clip was heard: take it back.
      if (cfg.cancelClip?.()) log.info({ by: 'pause_ended' }, 'CLIP_CANCELLED');
    }
    const agentSpeaking = isAgentSpeakingFn();
    if (agentWasSpeaking && !agentSpeaking) agentStoppedAt = Date.now();
    agentWasSpeaking = agentSpeaking;
    if (!pause.breath()) {
      decidedThisPause = false;
      return;
    }
    if (decidedThisPause || pause.ms() < minPauseMs()) return;
    // Behind real time: they may already be talking again. A fresher frame decides.
    if (clock && clock.lagMs() > STALE_FRAME_MS) return;
    decidedThisPause = true;
    if (blockedByBackchannelValley(sessionId, pause.ms(), state.partialTranscript)) return;
    const at = { pauseStartedAt: pause.startedAt() };
    const callerTurns = recentCallerTurns(heard);
    const partialTranscript = state.partialTranscript ?? '';
    const emotional =
      (state.currentEmotion?.distressLevel ?? 0) > 0.4 ||
      (state.currentEmotion?.intensity ?? 0) > 0.7;
    // Hard news lately or crisis risk: only soft "mm"s, further apart (presence-heavy.ts).
    // (The partial is usually callerTurns' last already; read alone so the window keeps 3 turns.)
    // HEAVY_CALL_STICKY: or a hard moment anywhere on the call so far (heavy-call-sticky.ts).
    const heavy =
      callIsGrave(sessionId, callerTurns) ||
      callIsGrave(undefined, [partialTranscript]) ||
      heavyCallSticky(session);
    const now = Date.now();
    // LAUGH_CAP: a laugh clip is one of the call's laughs (laugh-ledger.ts).
    const capOn = laughCapOn();
    const mayLaugh = (): boolean =>
      !capOn ||
      nextReplyMayLaugh(
        sessionId,
        partialTranscript,
        heavyMoment({ partialTranscript, callerTurns })
      );
    if (
      shouldLaughAlong({
        partialTranscript,
        emotional: emotional || heavy,
        agentSpeaking,
        turnCount: state.turnCount,
        lastLaughTurn,
        callerTurns,
      }) &&
      mayLaugh()
    ) {
      if (playClip(LAUGH_CLIP, at)) {
        clipThisPause = true;
        lastLaughTurn = state.turnCount;
        recordLaugh(sessionId, true);
        state.lastBackchannelAt = now;
        log.info({}, 'LAUGH_ALONG clip played');
      }
      return;
    }
    const bcProfile = personaBackchannelProfile(state.personaId, process.env, heavy);
    const decision = decideBackchannel(
      {
        turnCount: state.turnCount,
        userSpeakingMs: state.userSpeechStartTime ? now - state.userSpeechStartTime : 0,
        sinceLastBackchannelMs: now - state.lastBackchannelAt,
        sinceAgentSpokeMs: agentStoppedAt ? now - agentStoppedAt : Number.POSITIVE_INFINITY,
        agentSpeaking,
        partialTranscript: state.partialTranscript ?? '',
        emotional,
        heavy,
      },
      Math.random,
      bcProfile.policy
    );
    if (!decision.play) return void log.debug({ reason: decision.reason }, 'backchannel skipped');
    // React to what they're saying ("oh no", "whoa"); fall back to neutral if uncached.
    const contextual = !heavy
      ? pickContextualBackchannel(
          partialTranscript,
          emotional,
          lastClip,
          Math.random,
          state.personaId
        )
      : null;
    // Never a "Ha" at hard news, however they laughed ("kms lol").
    const laugh = contextual !== null && REACTIONS.funny.includes(contextual);
    const fitting =
      laugh && (heavyMoment({ partialTranscript, callerTurns }) || !mayLaugh()) ? null : contextual;
    // FERNI_STATE: a worn-out Ferni listens with soft "mm"s, not "yeah" or "right".
    const soft = emotional || heavy || ferniEnergyFor(sessionId) === 'low';
    let text: string | null;
    if (bag) {
      // BACKCHANNEL_TIMING: a fresh take inside the same gate. Soft or grave
      // (heavy, above) draws only the plain soft clips: no happy "Mmhm!" take.
      const takes = !soft && !isHeavyMood(state.currentEmotion?.primary);
      const tokens = soft ? bcProfile.soft : bcProfile.neutral;
      text = bag.play(fitting, tokens, takes, (t) => playClip(t, at));
    } else {
      text =
        fitting ??
        pickBackchannel(soft, lastClip, Math.random, state.personaId, process.env, heavy);
      let played = playClip(text, at);
      if (!played && fitting !== null) {
        text = pickBackchannel(soft, lastClip, Math.random, state.personaId, process.env, heavy);
        played = playClip(text, at);
      }
      if (!played) text = null;
    }
    if (text === null) return;
    // LAUGH_CAP: a "Ha" heard is one of the call's laughs, whichever path played it.
    if (laugh && text === fitting) recordLaugh(sessionId, true);
    clipThisPause = true;
    lastClip = text;
    state.lastBackchannelAt = now;
    trackBackchannelEvent(sessionId, {
      pauseDurationMs: pause.ms(),
      wasTimely: true,
      category: emotional ? 'empathy' : 'acknowledgment',
      userEmotion: state.currentEmotion?.primary,
      mode: 'live',
    });
    log.info(
      { text: replyForLog(text), emotional, contextual: text === fitting },
      'backchannel clip played'
    );
  };

  // =========================================================================
  // AUDIO FRAME PROCESSOR
  // =========================================================================

  const processAudioFrame = (frame: AudioFrame): void => {
    if (!cfg.enabled) return;
    if (!frame.data || frame.data.length === 0) return;

    // Update breath detector with audio
    breathDetector.processAudioFrame({
      data: frame.data,
      sampleRate: frame.sampleRate,
      channels: frame.channels,
    });
    if (clock) {
      const levels = breathDetector.getBreathPauseStats();
      clock.push(frame, {
        silence: levels.adaptiveSilenceThreshold,
        speech: levels.adaptiveSpeechThreshold,
      });
    }

    // Track user speech duration
    if (breathDetector.isUserSpeaking() && !state.userSpeechStartTime) {
      state.userSpeechStartTime = Date.now();
    }

    if (cfg.playClip) {
      considerClip(cfg.playClip);
      return;
    }

    // Check for breath pause and potentially emit backchannel
    if (breathDetector.isBreathPause()) {
      void tryEmitLiveBackchannel();
    }
  };

  // =========================================================================
  // BACKCHANNEL EMISSION
  // =========================================================================

  const tryEmitLiveBackchannel = async (): Promise<void> => {
    // Don't backchannel if agent is speaking
    if (isAgentSpeakingFn()) return;

    // Build context for decision
    const context: LiveBackchannelContext = {
      personaId: state.personaId,
      userSpeakingDurationMs: state.userSpeechStartTime
        ? Date.now() - state.userSpeechStartTime
        : 0,
      isBreathPause: true,
      emotion: state.currentEmotion,
      turnCount: state.turnCount,
      timeSinceLastBackchannel: Date.now() - state.lastBackchannelAt,
      isEmotionalMoment:
        (state.currentEmotion?.distressLevel ?? 0) > 0.4 ||
        (state.currentEmotion?.intensity ?? 0) > 0.7 ||
        callIsGrave(sessionId, recentCallerTurns(heard)) ||
        heavyCallSticky(session),
    };

    // Check if we should emit
    const result = backchannelService.shouldEmitLiveBackchannel(context);

    if (result.shouldBackchannel && result.phrase) {
      try {
        // Say the backchannel with interruptions allowed (so it can overlap)
        // The phrase already has SSML for soft volume
        // Use coordinated speech for proper queue management
        coordinatedSay(sessionId, result.phrase, { allowInterruptions: true });

        state.lastBackchannelAt = Date.now();

        // Track metrics
        trackBackchannelEvent(sessionId, {
          pauseDurationMs: breathDetector.getCurrentPauseDuration(),
          wasTimely: true,
          category: context.isEmotionalMoment ? 'empathy' : 'acknowledgment',
          userEmotion: state.currentEmotion?.primary,
          mode: 'live',
        });

        log.debug(
          {
            phraseLen: result.phrase.length,
            speechDurationMs: context.userSpeakingDurationMs,
            pauseDurationMs: breathDetector.getCurrentPauseDuration(),
          },
          '🎤 Live backchannel emitted during breath pause'
        );
      } catch (err) {
        log.warn({ error: String(err) }, 'Live backchannel emission failed (non-critical)');
      }
    }
  };

  // =========================================================================
  // STATE UPDATES
  // =========================================================================

  const updateState = (update: Partial<LiveBackchannelState>): void => {
    Object.assign(state, update);
    // The turn as its id: a revised partial ("haha" -> "Haha") is the same turn, not a new one.
    if (update.partialTranscript) noteCallerTurn(heard, update.partialTranscript, state.turnCount);
  };

  const onNewTurn = (): void => {
    state.turnCount++;
    state.userSpeechStartTime = null;
    state.partialTranscript = '';
    // Don't reset lastBackchannelAt - maintain cooldown across turns
  };

  // =========================================================================
  // STATS & CLEANUP
  // =========================================================================

  const getStats = () => {
    const stats = breathDetector.getBreathPauseStats();
    return {
      totalPauses: stats.totalPauses,
      breathPauseCount: stats.breathPauseCount,
      averagePauseMs: stats.averagePauseMs,
    };
  };

  const cleanup = (): void => {
    forgetCallerTurns(heard);
    // Cleanup is handled by session-cleanup.ts via resetLiveBackchanneling
    log.debug({ sessionId }, '🧹 Live backchanneling integration cleaned up');
  };

  return {
    processAudioFrame,
    updateState,
    onNewTurn,
    getStats,
    cleanup,
  };
}
