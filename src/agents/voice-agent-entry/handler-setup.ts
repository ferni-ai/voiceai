/**
 * Handler registration — sets up all event handlers, publishers, and greeting.
 *
 * Registers: music, data channel, transcript, session state, tool tracking,
 * handoff, cameo, frontend publisher, and non-critical services.
 *
 * @module agents/voice-agent-entry/handler-setup
 */

import type { JobContext } from '@livekit/agents';
import type { PersonaConfig } from '../../personas/types.js';
import type { VoiceHumanizationCleanup } from './types.js';
import { TOOL_HEALTH_CHECK_INTERVAL, MULTI_AGENT_MODE } from './constants.js';
import { coordinatedSay } from '../../speech/coordination/index.js';
import { outboundOpener, outboundPartiesFor } from '../shared/outbound-opener.js';
import { createLogger } from '../../utils/safe-logger.js';
import { resolveCrisisGuardMode } from '../safety/crisis-shadow.js';
import { createUserInputTranscribedHandler } from './user-input-transcribed.js';
import { createDataMessageSender } from '../shared/data-message-envelope.js';
import { roomClosedBeforeParticipant, waitForParticipantWithTimeout } from './participant-wait.js';
import { noteCallerJoined } from './sip-caller.js';
import { callerChecks } from './caller-recognition.js';
import { setupFrontendPublisher } from './handler-frontend-publisher.js';
import { sessionRecording } from '../shared/session-recording.js';
import { errorText, participantKind, toolCallText } from './startup-log.js';

/** Inputs for handler setup */
export interface HandlerSetupInput {
  ctx: JobContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  agent: any;
  voiceAgentRef: import('../shared/handoff/types.js').VoiceAgentRef;
  sessionPersona: PersonaConfig;
  userId: string | null;
  sessionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  services: any;
  userData: Record<string, unknown>;
  isReturningUser: boolean;
  userName: string | null;
  cleanupHandlers: Array<() => void | Promise<void>>;
  cleanupTracker: {
    register: (type: 'event' | 'timer' | 'subscription' | 'resource', description: string, cleanup: () => void | Promise<void>) => () => void;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sessionTools: Record<string, any>;
  toolCount: number;
  voiceHumanization: VoiceHumanizationCleanup | null;
  modelBaseInstructions: string;
  subscriptionTier: 'free' | 'friend' | 'partner';
  stopPeriodicSync?: () => void;
  /** Skip multi-agent takeover (already attempted on early path). */
  skipMultiAgentAttempt?: boolean;
}

/** Result from handler setup */
export interface HandlerSetupResult {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handoffHandler: any;
  dataChannelCleanup: () => void | Promise<void>;
  musicCleanup: () => void | Promise<void>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  patternAnalyzer: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  autoOptimizer: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  feedbackCollector: any;
}

/**
 * Register all event handlers and services for the session.
 */
export async function setupAllHandlers(input: HandlerSetupInput): Promise<HandlerSetupResult> {
  const {
    ctx, session, agent, voiceAgentRef, sessionPersona, userId, sessionId,
    services, userData, isReturningUser, userName, cleanupHandlers, cleanupTracker,
    toolCount: _toolCount, voiceHumanization: _voiceHumanization,
  } = input;

  // Import all handlers in parallel
  const [
    { setupMusicHandler },
    { setupDataChannelHandler },
    { createTranscriptHandler },
    { setupSessionStateHandlers },
    { setupToolTrackingHandler },
    { createEventHandler },
    { registerCameoHandlers },
    { generateAndSpeakGreeting },
    { handleSessionCleanup: _handleSessionCleanup },
    { getSessionConversationManager, resetSessionConversationManager },
    { voice },
  ] = await Promise.all([
    import('../voice-agent/music-handler.js'),
    import('../voice-agent/data-channel-handler.js'),
    import('../voice-agent/transcript-handler.js'),
    import('../voice-agent/session-state-handler.js'),
    import('../voice-agent/tool-tracking-handler.js'),
    import('../shared/handoff/event-handler.js'),
    import('../shared/cameo-handler.js'),
    import('../voice-agent/greeting-handler.js'),
    import('../voice-agent/cleanup-handler.js'),
    import('../../services/conversation-manager.js'),
    import('../voice-agent/phases/index.js').then((m) => ({ voice: m.getCachedVoiceDeps()?.voice })),
  ]);

  const conversationManager = getSessionConversationManager(sessionId);
  cleanupTracker.register('resource', 'conversation-manager', () => {
    resetSessionConversationManager(sessionId);
  });
  conversationManager.setPersonaId(sessionPersona.id);
  conversationManager.setInsightCallback((type: string, key: string, value: unknown, confidence: number) => {
    services.captureInsight(type, key, value, confidence);
  });

  // Extensibility session hook
  try {
    const { onSessionStart } = await import('../../personas/bundles/extensibility-integration.js');
    const extensibilitySessionPrompt = await onSessionStart({
      personaId: sessionPersona.id,
      userId: userId ?? undefined,
      sessionId,
    });
    if (extensibilitySessionPrompt) {
      process.stderr.write(`[voice-agent-entry] 🔌 Extensibility hook executed\n`);
      userData.extensibilitySessionPrompt = extensibilitySessionPrompt;
    }
  } catch {
    // Non-critical
  }

  // Pre-session briefing (non-blocking)
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  userData.preSessionBriefing = `[YOUR AWARENESS - ${dateStr}]\nIt's ${timeStr}.\nUse this awareness naturally - don't announce it, just BE present in the moment.`;

  void (async () => {
    try {
      const { generatePreSessionBriefing } = await import('../../services/pre-session-briefing.js');
      const briefing = await generatePreSessionBriefing(userId ?? undefined, {
        name: (userData.userName as string) || (userData.name as string),
        lastConversation: userData.lastConversationDate ? new Date(userData.lastConversationDate as string) : undefined,
      });
      userData.preSessionBriefing = briefing.formatted;
      process.stderr.write(
        `[voice-agent-entry] 📋 Pre-session briefing generated (${briefing.temporal.timeOfDay}, ${briefing.cultural.season})\n`
      );
    } catch (briefingErr) {
      process.stderr.write(`[voice-agent-entry] Pre-session briefing failed, using fallback datetime: ${errorText(briefingErr)}\n`);
    }
  })();

  // Wait for participant
  const participantTimeout = MULTI_AGENT_MODE ? 10000 : 2000;
  process.stderr.write(
    `[voice-agent-entry] 👤 Waiting for participant (${participantTimeout}ms timeout, MULTI_AGENT_MODE=${MULTI_AGENT_MODE})...\n`
  );
  const waitResult = await waitForParticipantWithTimeout(ctx, participantTimeout);
  if (roomClosedBeforeParticipant(waitResult, ctx.room?.isConnected === true)) {
    process.stderr.write(`[voice-agent-entry] 🚪 Room closed before a participant joined — ending job\n`);
    return null as unknown as HandlerSetupResult; // caller runs the shared cleanup path
  }
  const participant = waitResult.participant;
  if (participant) {
    process.stderr.write(`[voice-agent-entry] 👤 Participant joined: ${participantKind(participant.identity)}\n`);
    if (ctx.room) noteCallerJoined({ participant, room: ctx.room, sessionId });
  }

  // Multi-agent mode (skipped when entry already tried early path)
  if (MULTI_AGENT_MODE && participant && !input.skipMultiAgentAttempt) {
    const { runMultiAgentMode } = await import('../voice-agent/phases/index.js');
    const { unregisterSession } = await import('../shared/crash-analytics.js');
    const multiAgentModeResult = await runMultiAgentMode({
      ctx, room: ctx.room!, participant, sessionPersona, services, userData, sessionId, userId: userId ?? undefined,
      unregisterSession, callerChecks,
    });
    if (multiAgentModeResult.activated) {
      // Return a sentinel — caller should check and return early
      return null as unknown as HandlerSetupResult;
    }
    if (multiAgentModeResult.error) {
      process.stderr.write(
        `[voice-agent-entry] 🎭 Multi-agent mode failed, continuing with single-agent: ${multiAgentModeResult.error}\n`
      );
    }
  }

  // Voice humanization runs only for single-agent calls (after MULTI_AGENT_MODE early return)
  let vhDisposed = false;
  let vhCleanup: (() => void) | null = null;
  const disposeVoiceHumanization = () => {
    if (vhDisposed) return;
    vhDisposed = true;
    try { vhCleanup?.(); } catch { /* ignore */ }
  };
  let closeAudioStreams = () => {};

  try {
    const { setupVoiceHumanization } = await import('../voice-agent/phases/index.js');
    const voiceHumanizationResult = await setupVoiceHumanization({
      sessionId,
      personaId: sessionPersona.id,
      session,
    });
    vhCleanup = voiceHumanizationResult.cleanup ?? null;
    if (vhCleanup) {
      cleanupTracker.register('resource', 'voice-humanization', disposeVoiceHumanization);
      cleanupHandlers.push(disposeVoiceHumanization);
    }

    const musicResult = await setupMusicHandler({
      room: ctx.room, services, sessionPersona, conversationManager, sessionId,
      userId: userData.userId as string,
    });
    cleanupHandlers.push(musicResult.cleanup);
    process.stderr.write(`[voice-agent-entry] 🎵 Music handler initialized\n`);

    // Connection type + noise cancellation, then start; calls are never recorded (session-recording.ts)
    const { detectConnectionType, setupNoiseCancellation } = await import('../voice-agent/phases/index.js');
    const { isPhoneCall, isWebConnection } = detectConnectionType(ctx, participant);
    const { inputOptions } = await setupNoiseCancellation({ isPhoneCall });
    await session.start({ agent, room: ctx.room, inputOptions, record: sessionRecording() });
    process.stderr.write(
      `[voice-agent-entry] Session started! (isPhone: ${isPhoneCall}, isWeb: ${isWebConnection})\n`
    );

    // Register session for gateway access
    const { registerSessionForReconnection, prewarmSessionAsync } =
      await import('../shared/generate-reply-gateway.js');
    registerSessionForReconnection(sessionId, session);

    // Prewarm if needed
    const { getModelProvider: getMP } = await import('../model-provider/index.js');
    const modelProvider = getMP();
    if (modelProvider.needsPrewarm()) {
      process.stderr.write(`[voice-agent-entry] 🔥 Starting prewarm via gateway (${modelProvider.id})...\n`);
      prewarmSessionAsync(session, sessionId);
    }

    // Speech coordination
    const { initializeSpeechCoordination, cleanupSpeechCoordination } =
      await import('../../speech/coordination/index.js');
    try {
      initializeSpeechCoordination({ session, sessionId, personaId: sessionPersona.id, userId: userId || undefined });
      process.stderr.write(`[voice-agent-entry] 🎤 Speech coordination initialized\n`);
      cleanupHandlers.push(() => { cleanupSpeechCoordination(sessionId); });
    } catch (coordErr) {
      process.stderr.write(`[voice-agent-entry] ⚠️ Speech coordination init failed (non-critical): ${errorText(coordErr)}\n`);
    }

    // TTS cache warming (fire-and-forget)
    const { warmSessionCache } = await import('../shared/performance/cache-aware-tts.js');
    warmSessionCache(sessionPersona.id, userData.emotionalState as string | undefined).catch(
      (err: unknown) => process.stderr.write(`[voice-agent-entry] ⚠️ TTS cache warming failed (non-critical): ${errorText(err)}\n`)
    );

    // Register initial tools with session
    const { getAgentToolCount } = await import('../shared/tool-updater.js');
    const registeredToolCount = getAgentToolCount(agent);
    process.stderr.write(`[voice-agent-entry] ✅ Agent registered with ${registeredToolCount} tools\n`);

    try {
      const { registerInitialTools, hasNativeToolUpdates } = await import('../shared/tool-updater.js');
      if (hasNativeToolUpdates() && registeredToolCount > 0) {
        const registered = await registerInitialTools(agent);
        if (registered) {
          process.stderr.write(`[voice-agent-entry] 🔧 Initial tools sent to session (${registeredToolCount} tools for native FC)\n`);
        }
      }
    } catch (toolRegErr) {
      process.stderr.write(`[voice-agent-entry] ⚠️ Failed to register initial tools: ${errorText(toolRegErr)}\n`);
    }

    const sendDataMessage = createDataMessageSender(ctx.room);
    closeAudioStreams = await setupAudioProcessor({
      ctx, sessionId, userId, userData, sendDataMessage, cleanupTracker, cleanupHandlers,
    });

    setupToolTrackingHandler({
      session, userData, services, sessionPersona, sessionId, debugEnabled: true, sendDataMessage,
    });
    setupToolHealthMonitor({ session, agent, userData, getAgentToolCount, cleanupTracker });

    const { silenceContext, clearTimers } = setupSessionStateHandlers({
      session, sessionPersona, conversationManager, userData, sessionId, services,
      room: ctx.room,
      onIdleTimeout: () => {
        void (async () => {
          process.stderr.write(`[voice-agent-entry] ⏰ Idle timeout - disconnecting session ${sessionId}\n`);
          try {
            const { sendFrontendSignal } = await import('../../services/frontend-signal.js');
            await sendFrontendSignal(
              'conversation_end',
              { reason: 'idle_timeout', disconnectDelay: 0, timestamp: Date.now() },
              sessionId
            );
          } catch { /* Non-critical */ }
          try {
            if (ctx.room.isConnected) await ctx.room.disconnect();
          } catch (disconnectErr) {
            process.stderr.write(`[voice-agent-entry] ⚠️ Error disconnecting: ${errorText(disconnectErr)}\n`);
          }
        })();
      },
    });
    cleanupTracker.register('timer', 'session-state timers', clearTimers);

    // Transcript handler. The tool loader is per session: a shared one mixed callers' tools.
    const { autoOptimizer } = await import('../../tools/optimization/auto-optimizer.js');
    const { patternAnalyzer } = await import('../../tools/optimization/pattern-analyzer.js');
    const { feedbackCollector } = await import('../../tools/optimization/feedback-collector.js');
    const { createSessionToolLoader } = await import('../../tools/dynamic-loader/index.js');
    const dynamicToolLoader = createSessionToolLoader({ enableAutoUnload: false });
    await dynamicToolLoader.initialize({
      userId: userId || 'anonymous',
      agentId: sessionPersona.id,
      agentDisplayName: sessionPersona.displayName || sessionPersona.id,
      sessionId,
      services: undefined,
    });

    try {
      const { updateAgentTools, supportsToolUpdates, isMidSessionToolUpdateSafe } = await import('../shared/tool-updater.js');
      if (supportsToolUpdates() && isMidSessionToolUpdateSafe()) {
        const essentialTools = dynamicToolLoader.getCurrentTools();
        const essentialDomains = dynamicToolLoader.getLoadedDomains();
        if (Object.keys(essentialTools).length > 0) {
          const updated = await updateAgentTools(agent, essentialTools, { domains: essentialDomains });
          if (updated) {
            process.stderr.write(`\n🔧 Essential tools registered with agent (${Object.keys(essentialTools).length} tools)\n`);
          }
        }
      }
    } catch (toolUpdateError) {
      process.stderr.write(`\n⚠️ Failed to update agent with essential tools: ${errorText(toolUpdateError)}\n`);
    }

    const transcriptHandler = createTranscriptHandler({
      room: ctx.room, session, services, sessionPersona, conversationManager,
      voiceHumanization: null, userData, userId: userId ?? undefined, sessionId, silenceContext,
      dynamicToolLoader, autoOptimizer, agent,
    });

    const voiceMod = await import('../voice-agent/phases/index.js');
    const cachedDeps = voiceMod.getCachedVoiceDeps();
    const crisisGuardMode = resolveCrisisGuardMode();
    const userInputTranscribedHandler = createUserInputTranscribedHandler({
      userData, userId, sessionId, crisisGuardMode, transcriptHandler,
    });

    if (cachedDeps?.voice) {
      session.on(cachedDeps.voice.AgentSessionEventTypes.UserInputTranscribed, userInputTranscribedHandler);
      cleanupHandlers.push(() => {
        try { session.off(cachedDeps.voice.AgentSessionEventTypes.UserInputTranscribed, userInputTranscribedHandler); }
        catch { /* Session may already be disposed */ }
      });
    }

    const eventHandlerResult = createEventHandler({
      ctx, session,
      tts: session.tts as { switchVoice?: (name: string, id: string) => void },
      services, userData,
      getVoiceAgentRef: () => voiceAgentRef as { setPersona: (personaId: string, instructions: string) => void } | null,
      sessionId,
      initialAgent: sessionPersona.id,
    });
    cleanupTracker.register('event', 'handoffEvents.voiceSwitch', eventHandlerResult.cleanup);

    try {
      const cleanupCameoHandlers = await registerCameoHandlers({
        ctx, session,
        tts: session.tts as { switchVoice?: (name: string, id: string) => void },
        hostPersonaId: sessionPersona.id, hostVoiceId: sessionPersona.voice.voiceId,
        getVoiceAgentRef: () => voiceAgentRef as unknown as import('../shared/cameo-handler.js').CameoVoiceAgentRef,
        hostPersona: sessionPersona,
      });
      if (cleanupCameoHandlers) cleanupHandlers.push(cleanupCameoHandlers);
      process.stderr.write(`[voice-agent-entry] 🎬 Cameo handlers registered\n`);
    } catch (cameoErr) {
      process.stderr.write(`[voice-agent-entry] Cameo handlers failed (non-fatal): ${errorText(cameoErr)}\n`);
    }

    const dataChannelResult = setupDataChannelHandler({
      room: ctx.room, ctx, session, services, sessionPersona, userId: userId ?? undefined, sessionId, voiceAgentRef, callerChecks,
      tts: session.tts as { switchVoice?: (name: string, voiceId: string, accent?: string) => void },
    });
    cleanupHandlers.push(dataChannelResult.cleanup);
    process.stderr.write(`[voice-agent-entry] 📡 Data channel handler set up\n`);

    await setupFrontendPublisher(ctx, sessionPersona, sessionId, cleanupHandlers);
    await setupNonCriticalServices(ctx, sessionPersona, sessionId, userId, services, userData);
    await speakGreeting(session, sessionPersona, services, userData, sessionId, userId, userName, isReturningUser);

    return {
      handoffHandler: eventHandlerResult.handler,
      dataChannelCleanup: dataChannelResult.cleanup,
      musicCleanup: musicResult.cleanup,
      patternAnalyzer,
      autoOptimizer,
      feedbackCollector,
    };
  } catch (setupErr) {
    disposeVoiceHumanization();
    closeAudioStreams();
    throw setupErr;
  }
}

// INTERNAL HELPERS

type ClosableAudioStream = {
  cancel?: (reason?: unknown) => Promise<void> | void;
  close?: () => Promise<void> | void;
  locked?: boolean;
};

function disposeAudioStream(stream: ClosableAudioStream): void {
  try {
    if (typeof stream.close === 'function') {
      void Promise.resolve(stream.close()).catch(() => {});
    } else if (!stream.locked && typeof stream.cancel === 'function') {
      void Promise.resolve(stream.cancel('session_cleanup')).catch(() => {});
    }
  } catch { /* ignore */ }
}

async function setupAudioProcessor(params: {
  ctx: JobContext;
  sessionId: string;
  userId: string | null;
  userData: Record<string, unknown>;
  sendDataMessage: ReturnType<typeof createDataMessageSender>;
  cleanupTracker: HandlerSetupInput['cleanupTracker'];
  cleanupHandlers: HandlerSetupInput['cleanupHandlers'];
}): Promise<() => void> {
  const { ctx, sessionId, userId, userData, sendDataMessage, cleanupTracker, cleanupHandlers } = params;
  const activeAudioStreams = new Set<ClosableAudioStream>();
  const closeAudioStreams = () => {
    for (const stream of activeAudioStreams) disposeAudioStream(stream);
    activeAudioStreams.clear();
  };
  cleanupTracker.register('resource', 'audio-processor-streams', closeAudioStreams);
  cleanupHandlers.push(closeAudioStreams);

  try {
    const { processAudioStream } = await import('../voice-agent/audio-processor.js');
    const { AudioStream, TrackKind } = await import('@livekit/rtc-node');
    let audioProcessorStarted = false;

    const startAudioProcessing = (track: import('@livekit/rtc-node').RemoteTrack) => {
      if (audioProcessorStarted || track.kind !== TrackKind.KIND_AUDIO) return;
      audioProcessorStarted = true;
      const audioStream = new AudioStream(track, { sampleRate: 16000, numChannels: 1 });
      activeAudioStreams.add(audioStream);
      process.stderr.write(`[voice-agent-entry] 🎤 Audio processor wired — prosody, biomarkers, and emotion analysis active\n`);
      void processAudioStream(audioStream as unknown as import('node:stream/web').ReadableStream<import('@livekit/rtc-node').AudioFrame>, {
        sessionId,
        userId: userId ?? undefined,
        userData: userData as import('../shared/types.js').UserData,
        sendDataMessage,
      }).catch((err) => {
        process.stderr.write(`[voice-agent-entry] ⚠️ Audio processor ended: ${errorText(err)}\n`);
      }).finally(() => {
        activeAudioStreams.delete(audioStream);
        disposeAudioStream(audioStream);
      });
    };

    for (const [, remoteParticipant] of ctx.room.remoteParticipants) {
      for (const [, publication] of remoteParticipant.trackPublications) {
        if (publication.track) startAudioProcessing(publication.track as import('@livekit/rtc-node').RemoteTrack);
      }
    }
    const audioTrackSubHandler = (track: import('@livekit/rtc-node').RemoteTrack) => { startAudioProcessing(track); };
    ctx.room.on('trackSubscribed', audioTrackSubHandler);
    cleanupTracker.register('event', 'audio-processor-track-sub', () => { ctx.room.off('trackSubscribed', audioTrackSubHandler); });
    process.stderr.write(`[voice-agent-entry] 🎤 Audio processor listener registered\n`);
  } catch (audioProcessorErr) {
    process.stderr.write(`[voice-agent-entry] ⚠️ Audio processor wiring failed (non-critical): ${errorText(audioProcessorErr)}\n`);
  }
  return closeAudioStreams;
}

function setupToolHealthMonitor(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  agent: any;
  userData: Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getAgentToolCount: (agent: any) => number;
  cleanupTracker: HandlerSetupInput['cleanupTracker'];
}): void {
  const { session, agent, userData, getAgentToolCount, cleanupTracker } = params;
  const readToolIssues = () => (Number(userData.toolIntentTurns) || 0) + (Number(userData.toolFailureCount) || 0);
  let nativeFCCallCount = 0;
  let lastNativeFCCallAt = 0;
  let lastHealthyToolIssues = readToolIssues();

  const nativeFnCallsHandler = (event: unknown) => {
    const calls = (event as { calls?: Array<{ name: string; arguments?: unknown }> })?.calls || [];
    if (calls.length === 0) {
      process.stderr.write(`\n🔧 [NATIVE FC] function_calls_collected (empty) at ${new Date().toISOString()}\n`);
      return;
    }
    nativeFCCallCount++;
    lastHealthyToolIssues = readToolIssues();
    const timeSinceLast = lastNativeFCCallAt ? Date.now() - lastNativeFCCallAt : 0;
    lastNativeFCCallAt = Date.now();
    const currentToolCount = getAgentToolCount(agent);
    process.stderr.write(`🔧 [NATIVE FC] Call #${nativeFCCallCount} | Turn ${userData.turnCount || 0} | Tools: ${currentToolCount}${timeSinceLast > 0 ? ` | Since last: ${(timeSinceLast / 1000).toFixed(1)}s` : ''}\n`);
    calls.forEach((c, i) => process.stderr.write(toolCallText(c, i, calls.length)));
  };
  session.on('function_calls_collected' as Parameters<typeof session.on>[0], nativeFnCallsHandler);
  cleanupTracker.register('event', 'native_function_calls handler', () => {
    session.off?.('function_calls_collected', nativeFnCallsHandler);
  });

  // Track missed tool-intent / tool-failure turns rather than total conversational turns.
  const toolHealthCheckInterval = setInterval(
    () => void (async () => {
      const tc = getAgentToolCount(agent);
      const toolIssues = readToolIssues();
      const missedToolTurns = Math.max(0, toolIssues - lastHealthyToolIssues);
      process.stderr.write(`\n🏥 [TOOL HEALTH] Turn ${userData.turnCount || 0} | Tools: ${tc} | FC calls: ${nativeFCCallCount} | Missed tool turns: ${missedToolTurns}\n`);
      if (missedToolTurns > 3 && tc > 0) {
        lastHealthyToolIssues = toolIssues;
        process.stderr.write(`⚠️ [TOOL HEALTH] ${missedToolTurns} missed tool turns - attempting tool re-registration\n`);
        try {
          const { registerInitialTools: reReg, hasNativeToolUpdates: hasNTU } = await import('../shared/tool-updater.js');
          if (hasNTU()) {
            const reregistered = await reReg(agent);
            process.stderr.write(`🔧 [TOOL HEALTH] Re-registration ${reregistered ? 'succeeded' : 'failed'}\n`);
          }
        } catch (reregErr) {
          process.stderr.write(`❌ [TOOL HEALTH] Re-registration error: ${errorText(reregErr)}\n`);
        }
      }
    })(),
    TOOL_HEALTH_CHECK_INTERVAL
  );
  cleanupTracker.register('timer', 'tool-health-check', () => { clearInterval(toolHealthCheckInterval); });
}

async function setupNonCriticalServices(
  ctx: JobContext, sessionPersona: PersonaConfig, sessionId: string, userId: string | null,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  services: any, userData: Record<string, unknown>
): Promise<void> {
  try {
    const { emitConversationStart } = await import('../../services/async-events/index.js');
    emitConversationStart({ sessionId, userId: userId || 'anonymous', personaId: sessionPersona.id, isReturning: userData.isReturningUser as boolean });
    process.stderr.write(`[voice-agent-entry] 📤 conversation:start emitted\n`);
  } catch { /* Non-critical */ }
  try {
    const { initProsodyBridge } = await import('../../conversation/humanization/index.js');
    initProsodyBridge(sessionId, userId || 'anonymous');
    process.stderr.write(`[voice-agent-entry] 🌉 Prosody bridge initialized\n`);
  } catch { /* Non-critical */ }
  try {
    const { createBundleRuntime } = await import('../../personas/bundles/index.js');
    const { loadBundleById } = await import('../../personas/bundles/loader.js');
    const bundle = await loadBundleById(sessionPersona.id);
    if (bundle) {
      const bundleRuntime = await createBundleRuntime(bundle);
      if (userData.bundleRuntimeState) {
        bundleRuntime.updateState({
          relationshipTurns: (userData.bundleRuntimeState as { relationshipTurns?: number }).relationshipTurns,
          sessionCount: services.userProfile?.totalConversations || 0,
          userName: userData.name as string,
        });
      }
      userData._bundleRuntime = bundleRuntime;
      process.stderr.write(`[voice-agent-entry] 📦 Bundle runtime initialized (stage: ${bundleRuntime.getRelationshipStageName()})\n`);
    }
  } catch (bundleErr) {
    process.stderr.write(`[voice-agent-entry] Bundle runtime (non-fatal): ${errorText(bundleErr)}\n`);
  }
  try {
    const { initConversationSession } = await import('../integrations/conversation-session-integration.js');
    await initConversationSession({
      sessionId, userId: userId || 'anonymous', personaId: sessionPersona.id,
      sessionCount: services.userProfile?.totalConversations,
      relationshipStage: services.userProfile?.relationshipStage as 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor' | undefined,
      userProfile: services.userProfile ? { humanMemory: services.userProfile.humanMemory } : undefined,
    });
    const { initializeFromPersistence } = await import('../../conversation/humanization/persistence.js');
    await initializeFromPersistence(userId || 'anonymous', sessionId);
  } catch (humanizationErr) {
    process.stderr.write(`[voice-agent-entry] Humanization init (non-fatal): ${errorText(humanizationErr)}\n`);
  }
  try {
    const { setupVoiceHumanizationInit } = await import('../voice-agent/voice-humanization-init-handler.js');
    setupVoiceHumanizationInit({ sessionId, sessionPersona, userId: userId ?? undefined, userProfile: services.userProfile });
    process.stderr.write(`[voice-agent-entry] 🎤 Voice humanization init complete\n`);
  } catch { /* Non-critical */ }
  await Promise.allSettled([
    (async () => {
      try {
        const mod = await import('../../services/engagement-data-sender.js');
        const engagementDataSender = mod.getEngagementDataSender();
        engagementDataSender.setRoom(ctx.room as Parameters<typeof engagementDataSender.setRoom>[0]);
        if (userId) await engagementDataSender.sendEngagementData(userId);
      } catch { /* Non-critical */ }
    })(),
    (async () => {
      try {
        const { onCognitiveSessionStart } = await import('../../services/cognitive-session-hooks.js');
        await onCognitiveSessionStart({ userId: userId || 'anonymous', personaId: sessionPersona.id, userProfile: services.userProfile, sessionId });
      } catch { /* Non-critical */ }
    })(),
    (async () => {
      try {
        const { getSessionGameEngine } = await import('../../services/games/index.js');
        const engine = getSessionGameEngine(sessionId, sessionPersona.id);
        if (userId) await engine.initializeForUser(userId);
      } catch { /* Non-critical */ }
    })(),
  ]);
}

async function speakGreeting(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session: any, sessionPersona: PersonaConfig, services: any, userData: Record<string, unknown>,
  sessionId: string, userId: string | null, userName: string | null, isReturningUser: boolean
): Promise<void> {
  process.stderr.write(`[voice-agent-entry] 🎤 Speaking greeting...\n`);
  const { openIfOnBehalfCall } = await import('../outbound-call/livekit-call-opening.js');
  if (openIfOnBehalfCall(sessionId, { session, userData })) return; // CALL_OPENING_AMD on
  const { generateAndSpeakGreeting } = await import('../voice-agent/greeting-handler.js');
  const outboundParties = outboundPartiesFor(sessionId);
  let greeting = outboundParties && outboundOpener(outboundParties);
  try {
    if (greeting) coordinatedSay(sessionId, greeting, { allowInterruptions: false });
    else greeting = (await generateAndSpeakGreeting({
      sessionPersona, services, userData, sessionId, userId: userId ?? undefined, userName: userName ?? undefined, isReturningUser,
      bundleRuntime: userData._bundleRuntime as import('../../personas/bundles/index.js').BundleRuntimeEngine | undefined,
      utilitiesProactiveOpener: undefined, session, tagGreeting: (text: string) => text,
    })).greeting;
  } catch (greetingErr) {
    process.stderr.write(`[voice-agent-entry] Greeting handler failed, using fallback: ${errorText(greetingErr)}\n`);
    greeting = `Hey there! I'm ${sessionPersona.name}. How can I help you today?`;
    coordinatedSay(sessionId, greeting, { allowInterruptions: false });
  }
  if (greeting) Object.assign(userData, { greetingText: greeting, greetingInjected: false });
}
