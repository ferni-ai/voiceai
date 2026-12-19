/**
 * Early dead-air acknowledgment controller for voice agent sessions.
 *
 * Schedules a brief soft acknowledgment after the user stops speaking if no
 * SDK reply, tool execution, or music playback is active, and cleans up all
 * timers and AgentStateChanged listeners to prevent listener leaks.
 *
 * @module voice-agent/session-early-ack
 */

import { voice } from '@livekit/agents';
import { getDJController } from '../../audio/index.js';
import { EARLY_ACK_CLEANUP_MS } from '../../config/timeouts.js';
import type { ConversationManager } from '../../services/conversation-manager.js';
import { diag } from '../../services/diagnostic-logger.js';
import { SILENCE_THRESHOLDS } from '../shared/constants.js';
import { hasActiveResponsePending } from '../shared/generate-reply-gateway.js';
import { canTriggerProactive } from '../shared/response-orchestrator.js';
import { generateReplyWithContext } from '../shared/safe-generate-reply.js';
import type { UserData } from '../shared/types.js';
import { checkInDelay, isRealSilence, type SessionStates } from './dead-air.js';

export interface EarlyAckDeps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: voice.AgentSession<any>;
  sessionId: string;
  personaId: string;
  conversationManager: ConversationManager;
  userData: UserData;
  turnKeeperOn: boolean;
  getActiveToolState: (
    sessionId: string
  ) => { activeToolCount: number; state: string } | null | undefined;
}

export interface EarlyAckController {
  schedule: () => void;
  cancel: () => void;
}

async function fireEarlyAck(
  deps: EarlyAckDeps,
  userStoppedAt: number,
  earlyAckMs: number
): Promise<void> {
  const {
    session,
    sessionId,
    personaId,
    conversationManager,
    userData,
    turnKeeperOn,
    getActiveToolState,
  } = deps;

  if (turnKeeperOn) return;

  const { stayQuiet } = await import('../shared/call-farewell.js');
  if (stayQuiet(sessionId)) {
    diag.state('Early dead air skipped - session is closing or goodbyes said');
    return;
  }

  const stateMetrics = getActiveToolState(sessionId);
  if (stateMetrics && stateMetrics.activeToolCount > 0) {
    diag.state('🎭 [DEAD AIR] Skipped - tool execution in progress', {
      activeToolCount: stateMetrics.activeToolCount,
      state: stateMetrics.state,
    });
    return;
  }

  try {
    const djController = getDJController();
    if (djController.isMusicActive()) {
      const state = djController.getState();
      diag.state('🎭 [DEAD AIR] Skipped - music is playing', {
        track: state.currentTrack?.name,
        state: state.state,
      });
      return;
    }
  } catch {
    // DJ Controller not initialized - continue with normal check
  }

  const sdkActive = !canTriggerProactive(sessionId);
  if (
    conversationManager.isAgentSpeaking() ||
    hasActiveResponsePending(sessionId) ||
    sdkActive ||
    !isRealSilence(session as unknown as SessionStates)
  ) {
    return;
  }

  const timeSinceStop = Date.now() - userStoppedAt;
  if (timeSinceStop < earlyAckMs - 100) return;

  const lastTranscript = (userData.recentTranscripts ?? []).slice(-1)[0] ?? '';
  const turnCount = userData.turnCount ?? 0;

  const contextParts = [
    `[SITUATION: ${Math.round(timeSinceStop / 1000)}s silence]`,
    '[TYPE: soft_acknowledgment]',
    '[MAX: 8 words]',
    '[NO: questions]',
  ];

  if (lastTranscript && lastTranscript.length > 10) {
    contextParts.push(`[CONTEXT: "${lastTranscript.slice(0, 80)}..."]`);
  }

  if (turnCount < 3) {
    contextParts.push('[TONE: welcoming]');
  } else if (turnCount > 10) {
    contextParts.push('[TONE: casual]');
  }

  diag.state('🎭 [DEAD AIR] Early acknowledgment', {
    waitedSec: Math.round(timeSinceStop / 1000),
    persona: personaId,
    turnCount,
    hasContext: Boolean(lastTranscript),
  });

  if (stayQuiet(sessionId)) {
    diag.state('Early dead air skipped - session closing (re-check)');
    return;
  }

  void generateReplyWithContext(session, {
    context: contextParts,
    fallbackMessage: "I'm here whenever you're ready.",
    allowInterruptions: true,
    logContext: 'early-dead-air-checkin',
    sessionId,
  });
}

/** Create a per-session early dead-air acknowledgment controller. */
export function createEarlyAckController(deps: EarlyAckDeps): EarlyAckController {
  const { session } = deps;

  let earlyAckTimer: ReturnType<typeof setTimeout> | null = null;
  let earlyAckCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  let earlyAckAgentStateHandler: ((event: { newState: string }) => void) | null = null;

  const cancel = () => {
    if (earlyAckTimer) {
      clearTimeout(earlyAckTimer);
      earlyAckTimer = null;
    }
    if (earlyAckCleanupTimer) {
      clearTimeout(earlyAckCleanupTimer);
      earlyAckCleanupTimer = null;
    }
    if (earlyAckAgentStateHandler) {
      session.off(voice.AgentSessionEventTypes.AgentStateChanged, earlyAckAgentStateHandler);
      earlyAckAgentStateHandler = null;
    }
  };

  const schedule = () => {
    const userStoppedAt = Date.now();
    const earlyAckMs = checkInDelay(SILENCE_THRESHOLDS.EARLY_ACKNOWLEDGMENT_SECONDS * 1000);

    cancel();

    earlyAckTimer = setTimeout(() => {
      void fireEarlyAck(deps, userStoppedAt, earlyAckMs).finally(() => {
        earlyAckTimer = null;
      });
    }, earlyAckMs);

    const clearAckTimerOnly = () => {
      if (earlyAckTimer) {
        clearTimeout(earlyAckTimer);
        earlyAckTimer = null;
      }
    };

    earlyAckAgentStateHandler = (agentEvent: { newState: string }) => {
      if (agentEvent.newState === 'speaking') {
        clearAckTimerOnly();
        if (earlyAckAgentStateHandler) {
          session.off(voice.AgentSessionEventTypes.AgentStateChanged, earlyAckAgentStateHandler);
          earlyAckAgentStateHandler = null;
        }
      }
    };
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, earlyAckAgentStateHandler);

    earlyAckCleanupTimer = setTimeout(() => {
      clearAckTimerOnly();
      if (earlyAckAgentStateHandler) {
        session.off(voice.AgentSessionEventTypes.AgentStateChanged, earlyAckAgentStateHandler);
        earlyAckAgentStateHandler = null;
      }
      earlyAckCleanupTimer = null;
    }, EARLY_ACK_CLEANUP_MS);
  };

  return { schedule, cancel };
}
