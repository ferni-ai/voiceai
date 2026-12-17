/**
 * Verifies that errors thrown inside backchannel timer/interval ticks are caught
 * and forwarded to onDebugError rather than surfacing as uncaught exceptions.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../config/voice-humanization-flags.js', () => ({
  getSessionFlags: () => ({ enableLLMBackchannels: true, enableLiveBackchanneling: true }),
}));

vi.mock('../../../speech/live-backchanneling/index.js', () => ({
  getLiveBackchannelingService: () => ({
    shouldEmitLiveBackchannel: () => {
      throw new Error('live backchannel boom');
    },
  }),
  usesClips: () => false,
}));

vi.mock('../../../speech/coordination/index.js', () => ({
  coordinatedSay: vi.fn(),
  isCoordinatedSpeechPlaying: () => false,
}));

vi.mock('../../../services/diagnostic-logger.js', () => ({
  diag: { state: vi.fn() },
}));

vi.mock('../../integrations/speech-metrics-integration.js', () => ({
  trackBackchannelEvent: vi.fn(),
}));

import { createBackchannelController } from '../session-backchannel-controller.js';

describe('createBackchannelController error containment', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('catches synchronous throws in both regular and live backchannel timers', () => {
    const onDebugError = vi.fn();
    let callCount = 0;
    const controller = createBackchannelController({
      session: {} as never,
      sessionId: 'sess-err',
      personaId: 'ferni',
      generateBackchannelInstructions: vi.fn(),
      conversationManager: {
        isAgentSpeaking: () => {
          callCount++;
          // Let live timer tick reach shouldEmitLiveBackchannel, throw on regular timer
          if (callCount > 2) throw new Error('regular backchannel boom');
          return false;
        },
        getState: () => ({ state: 'listening' }),
      } as never,
      userData: {
        turnCount: 4,
        userSpeakingStartTime: Date.now() - 10_000,
        lastAgentSpeechEndTime: 0,
        lastAgentUtteranceDurationMs: 0,
        isInBreathPause: true,
        currentSpeechDurationMs: 5_000,
      } as never,
      activeListening: {
        recordBackchannelReaction: vi.fn(),
        isInConversation: () => true,
      } as never,
      getRecentEmotionalTone: () => 'neutral',
      getEchoGracePeriod: () => 0,
      onDebugError,
    });

    controller.onUserStartedSpeaking();

    // Advance past both 200ms live interval and 2.5s regular backchannel timeout
    expect(() => {
      vi.advanceTimersByTime(3_000);
    }).not.toThrow();

    expect(onDebugError).toHaveBeenCalled();
    controller.clear();
  });
});
