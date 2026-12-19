import type { AudioFrame } from '@livekit/rtc-node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getSessionDJController,
  hasSessionDJController,
  resetSessionDJController,
} from '../../../audio/dj-controller.js';
import { getDJTimingEngine, resetSessionDJTimingEngine } from '../../../audio/dj-timing-engine.js';
import type { MusicTrack } from '../../../audio/music-player.js';
import type { EmotionResult } from '../../../intelligence/detectors/emotion.js';
import type { TopicWeight } from '../../../speech/speech-context.js';
import {
  getSessionConversationManager,
  hasSessionConversationManager,
  resetSessionConversationManager,
} from '../conversation-manager.js';

const NEUTRAL_EMOTION: EmotionResult = {
  primary: 'neutral',
  intensity: 0.3,
  valence: 'neutral',
  distressLevel: 0,
  confidence: 0.8,
  markers: [],
  suggestedTone: 'warm',
};
const LIGHT_TOPIC: TopicWeight = 'light';

const TRACK_A: MusicTrack = {
  name: 'Blue in Green',
  artist: 'Miles Davis',
  uri: 'spotify:track:a',
  duration: 327000,
};

const TRACK_B: MusicTrack = {
  name: 'Clair de Lune',
  artist: 'Claude Debussy',
  uri: 'spotify:track:b',
  duration: 300000,
};

afterEach(() => {
  for (const sid of ['session-a', 'session-b']) {
    resetSessionConversationManager(sid);
    resetSessionDJController(sid);
    resetSessionDJTimingEngine(sid);
  }
  vi.useRealTimers();
});

describe('ConversationManager per-session isolation (VT-02)', () => {
  it('isolates InterruptionHandler, TurnTakingMonitor, TopicTracker, and insight callbacks across concurrent sessions', () => {
    const mgrA = getSessionConversationManager('session-a');
    const mgrB = getSessionConversationManager('session-b');

    expect(mgrA).not.toBe(mgrB);
    expect(hasSessionConversationManager('session-a')).toBe(true);
    expect(hasSessionConversationManager('session-b')).toBe(true);

    const insightsA = vi.fn();
    const insightsB = vi.fn();
    mgrA.setPersonaId('ferni');
    mgrB.setPersonaId('maya-santos');
    mgrA.setInsightCallback(insightsA);
    mgrB.setInsightCallback(insightsB);

    // Session A: interrupt agent mid-utterance with loud audio frame, take turns, and discuss work
    const loudFrame = {
      data: new Int16Array(1600).fill(12000),
      sampleRate: 16000,
      channels: 1,
      samplesPerChannel: 1600,
    } as AudioFrame;
    mgrA.handleAgentStartedSpeaking('Let me tell you a long story about your week');
    mgrA.handleUserStartedSpeaking(loudFrame);
    mgrA.handleUserFinishedSpeaking(2500);
    mgrA.handleAgentFinishedSpeaking(4000);
    mgrA.getConversationEnhancements(
      'My job at the office has been stressful and my boss keeps adding deadlines to my work project',
      NEUTRAL_EMOTION,
      LIGHT_TOPIC
    );

    // Session B: independent turn on health/exercise with zero interruptions
    mgrB.handleUserStartedSpeaking();
    mgrB.handleUserFinishedSpeaking(1500);
    mgrB.getConversationEnhancements(
      'My doctor said my sleep, running, and exercise routine improved my health',
      NEUTRAL_EMOTION,
      LIGHT_TOPIC
    );

    const statsA = mgrA.getStats();
    const statsB = mgrB.getStats();

    // InterruptionHandler isolation: only session A recorded an interruption
    expect(statsA.interruptions.totalInterruptions).toBeGreaterThan(0);
    expect(statsB.interruptions.totalInterruptions).toBe(0);

    // TurnTakingMonitor isolation: turn counts stay completely separate
    expect(statsA.turnTaking.agentTurnCount).toBe(1);
    expect(statsB.turnTaking.agentTurnCount).toBe(0);

    // TopicTracker isolation: session A and session B hold distinct topics
    expect(mgrA.getCurrentTopic()).not.toBeNull();
    expect(mgrB.getCurrentTopic()).not.toBeNull();
    expect(mgrA.getCurrentTopic()).not.toBe(mgrB.getCurrentTopic());

    // Insight callback isolation: session A's interruption insight never leaks to session B
    expect(insightsA).toHaveBeenCalledWith(
      'communication_style',
      'interruption_pattern',
      expect.anything(),
      expect.anything()
    );
    expect(insightsB).not.toHaveBeenCalledWith(
      'communication_style',
      'interruption_pattern',
      expect.anything(),
      expect.anything()
    );
  });

  it('disposes only the ended session without disturbing a concurrent active session', () => {
    const mgrA = getSessionConversationManager('session-a');
    const mgrB = getSessionConversationManager('session-b');

    mgrA.handleAgentStartedSpeaking('Talking to caller A');
    mgrA.handleUserStartedSpeaking();
    mgrA.handleUserFinishedSpeaking(2000);
    mgrA.getConversationEnhancements(
      'My job and career deadlines are piling up at work',
      NEUTRAL_EMOTION,
      LIGHT_TOPIC
    );

    mgrB.handleUserStartedSpeaking();
    mgrB.handleUserFinishedSpeaking(2000);
    mgrB.getConversationEnhancements(
      'Planning a family dinner and vacation with my kids',
      NEUTRAL_EMOTION,
      LIGHT_TOPIC
    );
    const topicBBefore = mgrB.getCurrentTopic();
    expect(topicBBefore).not.toBeNull();

    // Ending session A must dispose session A and leave session B untouched
    resetSessionConversationManager('session-a');
    expect(hasSessionConversationManager('session-a')).toBe(false);
    expect(hasSessionConversationManager('session-b')).toBe(true);
    expect(getSessionConversationManager('session-b')).toBe(mgrB);
    expect(mgrB.getCurrentTopic()).toBe(topicBBefore);

    // Re-creating session A yields a fresh clean manager
    const freshA = getSessionConversationManager('session-a');
    expect(freshA).not.toBe(mgrA);
    expect(freshA.getStats().interruptions.totalInterruptions).toBe(0);
    expect(freshA.getCurrentTopic()).toBeNull();
  });
});

describe('DJController & DJTimingEngine per-session isolation (VT-02, VT-05)', () => {
  it('isolates DJController playback state and listeners across concurrent sessions', () => {
    const djA = getSessionDJController('session-a');
    const djB = getSessionDJController('session-b');

    expect(djA).not.toBe(djB);
    expect(hasSessionDJController('session-a')).toBe(true);
    expect(hasSessionDJController('session-b')).toBe(true);

    djA.initialize({ personaId: 'ferni', sessionId: 'session-a', userId: 'user-a' });
    djB.initialize({ personaId: 'maya-santos', sessionId: 'session-b', userId: 'user-b' });

    const listenerA = vi.fn();
    const listenerB = vi.fn();
    djA.on('state_changed', listenerA);
    djB.on('state_changed', listenerB);

    // Start music only in session A
    djA.dispatch({ type: 'PLAY_TRACK', track: TRACK_A, isAmbient: false });
    expect(djA.isMusicActive()).toBe(true);
    expect(djB.isMusicActive()).toBe(false);
    expect(listenerA).toHaveBeenCalled();
    expect(listenerB).not.toHaveBeenCalled();

    // Start different track in session B, then tear down session A
    djB.dispatch({ type: 'PLAY_TRACK', track: TRACK_B, isAmbient: true });
    expect(djB.getState().currentTrack?.uri).toBe('spotify:track:b');

    resetSessionDJController('session-a');
    expect(hasSessionDJController('session-a')).toBe(false);
    expect(hasSessionDJController('session-b')).toBe(true);
    expect(djB.isMusicActive()).toBe(true);
    expect(djB.getState().currentTrack?.uri).toBe('spotify:track:b');
    expect(djB.listenerCount('state_changed')).toBe(1);
    expect(djA.listenerCount('state_changed')).toBe(0);
  });

  it('isolates DJTimingEngine timers across concurrent sessions and cleans up per session', () => {
    vi.useFakeTimers();

    const engineA = getDJTimingEngine('session-a');
    const engineB = getDJTimingEngine('session-b');

    expect(engineA).not.toBe(engineB);
    expect(getDJTimingEngine('session-a')).toBe(engineA);
    expect(getDJTimingEngine('session-b')).toBe(engineB);

    engineA.initialize({ personaId: 'ferni', sessionId: 'session-a' });
    engineB.initialize({ personaId: 'maya-santos', sessionId: 'session-b' });

    const callbackA = vi.fn();
    const callbackB = vi.fn();

    engineA.scheduleFadeCheck(5_000, callbackA);
    expect(engineA.getDiagnostics().timerCount).toBe(1);
    expect(engineB.getDiagnostics().timerCount).toBe(0);

    engineB.scheduleFadeCheck(5_000, callbackB);
    expect(engineB.getDiagnostics().timerCount).toBe(1);

    // Resetting session A cancels only session A's timers and listeners
    resetSessionDJTimingEngine('session-a');
    expect(engineA.getDiagnostics().timerCount).toBe(0);
    expect(engineB.getDiagnostics().timerCount).toBe(1);
    expect(getDJTimingEngine('session-b')).toBe(engineB);

    // Advancing timers fires callback only for session B, never session A
    vi.advanceTimersByTime(6_000);
    expect(callbackA).not.toHaveBeenCalled();
    expect(callbackB).toHaveBeenCalledTimes(1);

    // Re-acquiring session A yields a fresh engine instance
    const freshEngineA = getDJTimingEngine('session-a');
    expect(freshEngineA).not.toBe(engineA);
  });
});
