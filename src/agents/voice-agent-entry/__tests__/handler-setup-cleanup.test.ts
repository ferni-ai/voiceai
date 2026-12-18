import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setupVoiceHumanization: vi.fn(),
  runMultiAgentMode: vi.fn(),
  setupMusicHandler: vi.fn(),
  setupDataChannelHandler: vi.fn(),
  createTranscriptHandler: vi.fn(),
  setupSessionStateHandlers: vi.fn(),
  setupToolTrackingHandler: vi.fn(),
  createEventHandler: vi.fn(),
  registerCameoHandlers: vi.fn(),
  generateAndSpeakGreeting: vi.fn(),
  processAudioStream: vi.fn(),
  registerInitialTools: vi.fn(),
  hasNativeToolUpdates: vi.fn(),
  getAgentToolCount: vi.fn(),
  audioStreamCancel: vi.fn(),
  waitForParticipantWithTimeout: vi.fn(),
  getSessionConversationManager: vi.fn(),
  resetSessionConversationManager: vi.fn(),
}));

vi.mock('../constants.js', () => ({
  TOOL_HEALTH_CHECK_INTERVAL: 1000,
  MULTI_AGENT_MODE: true,
}));

vi.mock('../participant-wait.js', () => ({
  waitForParticipantWithTimeout: (...args: unknown[]) =>
    mocks.waitForParticipantWithTimeout(...args),
  roomClosedBeforeParticipant: () => false,
}));

vi.mock('../sip-caller.js', () => ({ noteCallerJoined: vi.fn() }));
vi.mock('../caller-recognition.js', () => ({ callerChecks: {} }));
vi.mock('../handler-frontend-publisher.js', () => ({
  setupFrontendPublisher: vi.fn(async () => {}),
}));
vi.mock('../user-input-transcribed.js', () => ({
  createUserInputTranscribedHandler: vi.fn(() => vi.fn()),
}));
vi.mock('../../shared/session-recording.js', () => ({ sessionRecording: () => false }));
vi.mock('../../shared/outbound-opener.js', () => ({
  outboundPartiesFor: () => null,
  outboundOpener: () => null,
}));
vi.mock('../../safety/crisis-shadow.js', () => ({ resolveCrisisGuardMode: () => 'shadow' }));
vi.mock('../../shared/data-message-envelope.js', () => ({
  createDataMessageSender: () => vi.fn(async () => {}),
}));
vi.mock('../../shared/crash-analytics.js', () => ({ unregisterSession: vi.fn() }));
vi.mock('../../shared/generate-reply-gateway.js', () => ({
  registerSessionForReconnection: vi.fn(),
  prewarmSessionAsync: vi.fn(),
}));
vi.mock('../../model-provider/index.js', () => ({
  getModelProvider: () => ({ id: 'test-provider', needsPrewarm: () => false }),
}));
vi.mock('../../../speech/coordination/index.js', () => ({
  coordinatedSay: vi.fn(),
  initializeSpeechCoordination: vi.fn(),
  cleanupSpeechCoordination: vi.fn(),
}));
vi.mock('../../shared/performance/cache-aware-tts.js', () => ({
  warmSessionCache: vi.fn(async () => {}),
}));
vi.mock('../../shared/tool-updater.js', () => ({
  getAgentToolCount: (...args: unknown[]) => mocks.getAgentToolCount(...args),
  registerInitialTools: (...args: unknown[]) => mocks.registerInitialTools(...args),
  hasNativeToolUpdates: () => mocks.hasNativeToolUpdates(),
  supportsToolUpdates: () => false,
  isMidSessionToolUpdateSafe: () => false,
  updateAgentTools: vi.fn(async () => false),
}));
vi.mock('../../voice-agent/phases/index.js', () => ({
  setupVoiceHumanization: (...args: unknown[]) => mocks.setupVoiceHumanization(...args),
  runMultiAgentMode: (...args: unknown[]) => mocks.runMultiAgentMode(...args),
  detectConnectionType: () => ({ isPhoneCall: false, isWebConnection: true }),
  setupNoiseCancellation: vi.fn(async () => ({ inputOptions: {} })),
  getCachedVoiceDeps: () => ({ voice: null }),
}));
vi.mock('../../voice-agent/music-handler.js', () => ({
  setupMusicHandler: (...args: unknown[]) => mocks.setupMusicHandler(...args),
}));
vi.mock('../../voice-agent/data-channel-handler.js', () => ({
  setupDataChannelHandler: (...args: unknown[]) => mocks.setupDataChannelHandler(...args),
}));
vi.mock('../../voice-agent/transcript-handler.js', () => ({
  createTranscriptHandler: (...args: unknown[]) => mocks.createTranscriptHandler(...args),
}));
vi.mock('../../voice-agent/session-state-handler.js', () => ({
  setupSessionStateHandlers: (...args: unknown[]) => mocks.setupSessionStateHandlers(...args),
}));
vi.mock('../../voice-agent/tool-tracking-handler.js', () => ({
  setupToolTrackingHandler: (...args: unknown[]) => mocks.setupToolTrackingHandler(...args),
}));
vi.mock('../../shared/handoff/event-handler.js', () => ({
  createEventHandler: (...args: unknown[]) => mocks.createEventHandler(...args),
}));
vi.mock('../../shared/cameo-handler.js', () => ({
  registerCameoHandlers: (...args: unknown[]) => mocks.registerCameoHandlers(...args),
}));
vi.mock('../../voice-agent/greeting-handler.js', () => ({
  generateAndSpeakGreeting: (...args: unknown[]) => mocks.generateAndSpeakGreeting(...args),
}));
vi.mock('../../voice-agent/cleanup-handler.js', () => ({
  handleSessionCleanup: vi.fn(),
}));
vi.mock('../../voice-agent/audio-processor.js', () => ({
  processAudioStream: (...args: unknown[]) => mocks.processAudioStream(...args),
}));
vi.mock('../../../services/conversation-manager.js', () => ({
  getSessionConversationManager: (...args: unknown[]) =>
    mocks.getSessionConversationManager(...args),
  resetSessionConversationManager: (...args: unknown[]) =>
    mocks.resetSessionConversationManager(...args),
}));
vi.mock('../../../tools/optimization/auto-optimizer.js', () => ({ autoOptimizer: {} }));
vi.mock('../../../tools/optimization/pattern-analyzer.js', () => ({ patternAnalyzer: {} }));
vi.mock('../../../tools/optimization/feedback-collector.js', () => ({ feedbackCollector: {} }));
vi.mock('../../../tools/dynamic-loader/index.js', () => ({
  createSessionToolLoader: () => ({
    initialize: vi.fn(async () => {}),
    getCurrentTools: () => ({}),
    getLoadedDomains: () => [],
  }),
}));
vi.mock('../../outbound-call/livekit-call-opening.js', () => ({
  openIfOnBehalfCall: () => false,
}));
vi.mock('../../../personas/bundles/extensibility-integration.js', () => ({
  onSessionStart: vi.fn(async () => null),
}));
vi.mock('../../../services/pre-session-briefing.js', () => ({
  generatePreSessionBriefing: vi.fn(async () => ({
    formatted: 'briefing',
    temporal: { timeOfDay: 'morning' },
    cultural: { season: 'fall' },
  })),
}));
vi.mock('@livekit/rtc-node', () => ({
  TrackKind: { KIND_AUDIO: 1 },
  AudioStream: class MockAudioStream {
    locked = false;
    cancel = mocks.audioStreamCancel;
  },
}));

import { setupAllHandlers, type HandlerSetupInput } from '../handler-setup.js';
import { noteCallerJoined } from '../sip-caller.js';

function createFixture(overrides: Partial<HandlerSetupInput> = {}) {
  const room = Object.assign(new EventEmitter(), {
    isConnected: true,
    remoteParticipants: new Map(),
    disconnect: vi.fn(async () => {}),
  });
  const session = Object.assign(new EventEmitter(), {
    start: vi.fn(async () => {}),
    tts: {},
  });
  const trackedCleanups: Array<() => void | Promise<void>> = [];
  const cleanupHandlers: Array<() => void | Promise<void>> = [];
  const cleanupTracker = {
    register: vi.fn((_type, _desc, fn: () => void | Promise<void>) => {
      trackedCleanups.push(fn);
      return () => {};
    }),
  };

  const input: HandlerSetupInput = {
    ctx: { room } as unknown as HandlerSetupInput['ctx'],
    session,
    agent: { id: 'agent-1' },
    voiceAgentRef: {} as HandlerSetupInput['voiceAgentRef'],
    sessionPersona: {
      id: 'ferni',
      name: 'Ferni',
      displayName: 'Ferni',
      voice: { voiceId: 'v-1' },
    } as HandlerSetupInput['sessionPersona'],
    userId: 'user-1',
    sessionId: 'sess-1',
    services: { captureInsight: vi.fn(), userProfile: {} },
    userData: { userId: 'user-1', turnCount: 0 },
    isReturningUser: false,
    userName: 'Alex',
    cleanupHandlers,
    cleanupTracker,
    sessionTools: {},
    toolCount: 5,
    voiceHumanization: null,
    modelBaseInstructions: '',
    subscriptionTier: 'free',
    ...overrides,
  };

  const runAllCleanups = async () => {
    for (const fn of trackedCleanups) await fn();
    for (const fn of cleanupHandlers) await fn();
  };

  return { input, room, session, trackedCleanups, cleanupHandlers, runAllCleanups };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.waitForParticipantWithTimeout.mockResolvedValue({
    participant: { identity: 'caller-1' },
    timedOut: false,
  });
  mocks.getSessionConversationManager.mockReturnValue({
    setPersonaId: vi.fn(),
    setInsightCallback: vi.fn(),
  });
  mocks.runMultiAgentMode.mockResolvedValue({ activated: false });
  mocks.setupVoiceHumanization.mockResolvedValue({ enabled: true, cleanup: vi.fn() });
  mocks.setupMusicHandler.mockResolvedValue({ cleanup: vi.fn() });
  mocks.setupDataChannelHandler.mockReturnValue({ cleanup: vi.fn() });
  mocks.createTranscriptHandler.mockReturnValue(vi.fn());
  mocks.setupSessionStateHandlers.mockReturnValue({ silenceContext: {}, clearTimers: vi.fn() });
  mocks.createEventHandler.mockReturnValue({ handler: {}, cleanup: vi.fn() });
  mocks.registerCameoHandlers.mockResolvedValue(vi.fn());
  mocks.generateAndSpeakGreeting.mockResolvedValue({ greeting: 'Hello!' });
  mocks.processAudioStream.mockReturnValue(new Promise(() => {}));
  mocks.getAgentToolCount.mockReturnValue(5);
  mocks.hasNativeToolUpdates.mockReturnValue(true);
  mocks.registerInitialTools.mockResolvedValue(true);
  mocks.audioStreamCancel.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('handler-setup resource lifecycle & tool-health fixes (VT-02, VT-06)', () => {
  it('notes the caller (noteCallerJoined) before the multi-agent session starts', async () => {
    mocks.runMultiAgentMode.mockResolvedValueOnce({ activated: true });
    const { input, room } = createFixture();
    await setupAllHandlers(input);
    expect(noteCallerJoined).toHaveBeenCalledWith({
      participant: { identity: 'caller-1' },
      room,
      sessionId: 'sess-1',
    });
    const [noted] = vi.mocked(noteCallerJoined).mock.invocationCallOrder;
    const [started] = mocks.runMultiAgentMode.mock.invocationCallOrder;
    expect(noted).toBeLessThan(started);
  });

  it('skips setupVoiceHumanization when MULTI_AGENT_MODE activates and returns early', async () => {
    mocks.runMultiAgentMode.mockResolvedValueOnce({ activated: true });
    const { input, runAllCleanups } = createFixture();

    const result = await setupAllHandlers(input);
    expect(result).toBeNull();
    expect(mocks.setupVoiceHumanization).not.toHaveBeenCalled();
    expect(mocks.getSessionConversationManager).toHaveBeenCalledWith('sess-1');

    await runAllCleanups();
    expect(mocks.resetSessionConversationManager).toHaveBeenCalledWith('sess-1');
  });

  it('cleans up voiceHumanization idempotently and cancels tracked AudioStreams on teardown', async () => {
    const vhCleanup = vi.fn();
    mocks.setupVoiceHumanization.mockResolvedValueOnce({ enabled: true, cleanup: vhCleanup });
    const { input, room, runAllCleanups } = createFixture({ skipMultiAgentAttempt: true });

    await setupAllHandlers(input);
    expect(mocks.setupVoiceHumanization).toHaveBeenCalledTimes(1);

    // Emit an audio track so an AudioStream is created and tracked
    room.emit('trackSubscribed', { kind: 1 }, {}, {});
    expect(mocks.processAudioStream).toHaveBeenCalledTimes(1);

    await runAllCleanups();
    expect(vhCleanup).toHaveBeenCalledTimes(1);
    expect(mocks.audioStreamCancel).toHaveBeenCalledWith('session_cleanup');
    expect(mocks.resetSessionConversationManager).toHaveBeenCalledWith('sess-1');
  });

  it('disposes voiceHumanization immediately if a later setup step throws', async () => {
    const vhCleanup = vi.fn();
    mocks.setupVoiceHumanization.mockResolvedValueOnce({ enabled: true, cleanup: vhCleanup });
    const { input, session, runAllCleanups } = createFixture({ skipMultiAgentAttempt: true });
    session.start.mockRejectedValueOnce(new Error('start failed'));

    await expect(setupAllHandlers(input)).rejects.toThrow('start failed');
    expect(vhCleanup).toHaveBeenCalledTimes(1);

    // Running shared cleanup afterwards remains idempotent
    await runAllCleanups();
    expect(vhCleanup).toHaveBeenCalledTimes(1);
  });

  it('does not falsely re-register tools on >3 normal turns, and only re-registers after >3 missed tool turns', async () => {
    vi.useFakeTimers();
    const { input, session, runAllCleanups } = createFixture({ skipMultiAgentAttempt: true });

    await setupAllHandlers(input);
    // 1 initial registration at startup
    expect(mocks.registerInitialTools).toHaveBeenCalledTimes(1);

    // Simulate 8 normal conversational turns with zero tool intent/failures
    input.userData.turnCount = 8;
    await vi.advanceTimersByTimeAsync(3500);
    expect(mocks.registerInitialTools).toHaveBeenCalledTimes(1);

    // Simulate 3 missed tool turns followed by a real native FC call -> resets counter
    input.userData.toolIntentTurns = 3;
    session.emit('function_calls_collected', { calls: [{ name: 'playMusic', arguments: {} }] });
    input.userData.toolIntentTurns = 5; // Only 2 since last FC
    await vi.advanceTimersByTimeAsync(1500);
    expect(mocks.registerInitialTools).toHaveBeenCalledTimes(1);

    // Accumulate >3 missed tool-intent/failure turns since last FC -> triggers re-registration once
    input.userData.toolFailureCount = 2; // 2 intent + 2 failure = 4 missed since last FC
    await vi.advanceTimersByTimeAsync(1200);
    expect(mocks.registerInitialTools).toHaveBeenCalledTimes(2);

    await runAllCleanups();
  });
});
