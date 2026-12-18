/**
 * Live breath-pause backchannel controller for voice agent sessions.
 *
 * Polls breath pauses while the user is speaking and emits soft overlap
 * backchannels via SpeechCoordinator with adaptive echo-grace and cooldowns.
 *
 * @module voice-agent/session-live-backchannel
 */

import { getSessionFlags } from '../../config/voice-humanization-flags.js';
import {
  BREATH_PAUSE_CHECK_MS,
  BREATH_PAUSE_MAX_WAIT_MS,
  LIVE_BACKCHANNEL_MIN_INTERVAL_MS,
  MIN_SPEECH_FOR_LIVE_BACKCHANNEL_MS,
} from '../../config/timeouts.js';
import type { ConversationManager } from '../../services/conversation-manager.js';
import { diag } from '../../services/diagnostic-logger.js';
import { coordinatedSay } from '../../speech/coordination/index.js';
import { getLiveBackchannelingService, usesClips } from '../../speech/live-backchanneling/index.js';
import { trackBackchannelEvent } from '../integrations/speech-metrics-integration.js';
import type { UserData } from '../shared/types.js';

export interface LiveBackchannelDeps {
  sessionId: string;
  personaId: string;
  conversationManager: ConversationManager;
  userData: UserData;
  getRecentEmotionalTone: () => string | undefined;
  getEchoGracePeriod: (lastUtteranceDurationMs?: number) => number;
  onDebugError: (error: unknown, message: string) => void;
}

export interface LiveBackchannelController {
  startPolling: () => void;
  clear: () => void;
}

/** Create a per-session breath-pause live backchannel controller. */
export function createLiveBackchannelController(
  deps: LiveBackchannelDeps
): LiveBackchannelController {
  const {
    sessionId,
    personaId,
    conversationManager,
    userData,
    getRecentEmotionalTone,
    getEchoGracePeriod,
    onDebugError,
  } = deps;

  const voiceFlags = getSessionFlags(sessionId);
  const liveBackchannelService = voiceFlags.enableLiveBackchanneling
    ? getLiveBackchannelingService(sessionId)
    : null;

  let lastLiveBackchannelAt = 0;
  let liveBackchannelInterval: ReturnType<typeof setInterval> | null = null;
  let liveBackchannelFailsafeTimer: ReturnType<typeof setTimeout> | null = null;

  const attemptLiveBackchannel = (): void => {
    if (!liveBackchannelService || usesClips(sessionId)) return;
    if (conversationManager.isAgentSpeaking()) return;

    const lastAgentSpeechEnd = userData.lastAgentSpeechEndTime ?? 0;
    if (
      Date.now() - lastAgentSpeechEnd <
      getEchoGracePeriod(userData.lastAgentUtteranceDurationMs)
    ) {
      return;
    }

    const randomizedLiveInterval = LIVE_BACKCHANNEL_MIN_INTERVAL_MS * (0.7 + Math.random() * 0.6);
    if (Date.now() - lastLiveBackchannelAt < randomizedLiveInterval) return;

    const isBreathPause = userData.isInBreathPause ?? false;
    const speechDurationMs = userData.currentSpeechDurationMs ?? 0;
    if (!isBreathPause || speechDurationMs < MIN_SPEECH_FOR_LIVE_BACKCHANNEL_MS) return;

    const isEmotionalMoment =
      (userData.lastEmotionAnalysis?.distressLevel ?? 0) > 0.4 ||
      (userData.lastEmotionAnalysis?.intensity ?? 0) > 0.7 ||
      getRecentEmotionalTone() === 'heavy';

    const result = liveBackchannelService.shouldEmitLiveBackchannel({
      personaId,
      userSpeakingDurationMs: speechDurationMs,
      isBreathPause: true,
      emotion: userData.lastEmotionAnalysis,
      turnCount: userData.turnCount ?? 0,
      timeSinceLastBackchannel: Date.now() - lastLiveBackchannelAt,
      isEmotionalMoment,
    });

    if (result.shouldBackchannel && result.phrase) {
      try {
        coordinatedSay(sessionId, result.phrase, { allowInterruptions: true });
        lastLiveBackchannelAt = Date.now();
        userData.lastLiveBackchannelAt = lastLiveBackchannelAt;

        trackBackchannelEvent(sessionId, {
          pauseDurationMs: 0,
          wasTimely: true,
          category: isEmotionalMoment ? 'empathy' : 'acknowledgment',
          userEmotion: userData.lastEmotionAnalysis?.primary,
          mode: 'live',
        });

        diag.state('🎯 [LIVE BACKCHANNEL] FIRED during breath pause', {
          phrase: result.phrase,
          speechSec: Math.round(speechDurationMs / 1000),
          isEmotional: isEmotionalMoment,
          persona: personaId,
        });
      } catch (e) {
        onDebugError(e, 'Live backchannel failed (non-critical)');
      }
    }
  };

  const clear = () => {
    if (liveBackchannelInterval) {
      clearInterval(liveBackchannelInterval);
      liveBackchannelInterval = null;
    }
    if (liveBackchannelFailsafeTimer) {
      clearTimeout(liveBackchannelFailsafeTimer);
      liveBackchannelFailsafeTimer = null;
    }
  };

  const startPolling = () => {
    if (!liveBackchannelService || (userData.turnCount || 0) < 2) return;
    clear();

    liveBackchannelInterval = setInterval(() => {
      if (!userData.userSpeakingStartTime) {
        if (liveBackchannelInterval) {
          clearInterval(liveBackchannelInterval);
          liveBackchannelInterval = null;
        }
        return;
      }
      try {
        attemptLiveBackchannel();
      } catch (err) {
        onDebugError(err, 'Live backchannel tick failed (non-critical)');
      }
    }, BREATH_PAUSE_CHECK_MS);

    const originalUserSpeakingStart = userData.userSpeakingStartTime;
    liveBackchannelFailsafeTimer = setTimeout(() => {
      if (userData.userSpeakingStartTime === originalUserSpeakingStart && liveBackchannelInterval) {
        clearInterval(liveBackchannelInterval);
        liveBackchannelInterval = null;
      }
      liveBackchannelFailsafeTimer = null;
    }, BREATH_PAUSE_MAX_WAIT_MS);
  };

  return { startPolling, clear };
}
