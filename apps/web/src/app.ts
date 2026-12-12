/**
 * Voice AI Application
 *
 * Main application orchestrator that ties together all services and UI components.
 * A premium experience that rivals Apple and Google.
 */

import { type PersonaId } from './types/persona.js';

// Theme system (shared with the avatar lab)
import { applyPersonaTheme, initializeTheme } from './app/app-theme.js';
import { isAvatarLab, openAvatarLab } from './avatar-lab/lab-mode.js';
import { devPanelMayEnable } from './ui/dev-panel-gate.js';
import { holdUntilFirstCall } from './app/calm-boot.js';
import { openAdminRoute } from './app/admin-route.js';
import {
  openCalendarView,
  openChronicle,
  openContactSettings,
  openCreativeYouDashboard,
  openFerniFund,
  openFutureInsights,
  openGamePicker,
  openGrowthJournal,
  openKnowledgeQuiz,
  openManageSubscription,
  openMarketplace,
  openMarketplaceAdmin,
  openMemoryLane,
  openMusicDashboard,
  openNotificationSettings,
  openOutreachSchedule,
  openPersonalize,
  openReferral,
  openRitualBuilder,
  openSanctuary,
  openSupportFerni,
  openYourPeople,
  openYourYear,
  showAppleHealthSettings,
  showConversationMemory,
  showFamilyIdentities,
  showFerniFundThankYou,
  showGroupCoaching,
  showHouseholdManager,
  showLinkedInSettings,
  showOuraSettings,
  showPatternInsights,
  showSmartHomeSettings,
  showVibeController,
  showVideoSettings,
  showVoiceEnrollmentModal,
  showWearableSettings,
  showWellbeingDashboard,
} from './ui/lazy-screens.js';

// State
import {
  appState,
  setAudioState,
  setSelectedPersona,
  setUserName,
  setWrappingUp,
} from './state/app.state.js';

// Ambient experience managers
import { circadianManager } from './services/circadian-manager.js';
import { personaAura } from './services/persona-aura.js';
import { visualStorytellingService } from './services/visual-storytelling.service.js';
import { warmthManager } from './services/warmth-manager.js';

// Services (direct imports — never via services/index.ts barrel)
import { audioService } from './services/audio.service.js';
import { initializeAuth } from './services/auth-init.service.js';
import { connectionService } from './services/connection.service.js';
import { delightService } from './services/delight.service.js';
import { checkAndClaimDemoSession, hasPendingClaim } from './services/demo-claim.service.js';
import { engagementService } from './services/engagement.service.js';
import { getAuthToken } from './services/firebase-auth.service.js';
import { cancelOneTap, initGoogleOneTap } from './services/google-one-tap.service.js';
import { handoffService } from './services/handoff.service.js';
import { prefetchLiveKit } from './services/livekit-loader.js';
import { moodService } from './services/mood.service.js';
import { relationshipStageService } from './services/relationship-stage.service.js';
import { detectAndSyncTimezone } from './services/timezone.service.js';
import { showSignInGate } from './ui/sign-in-gate.ui.js';
import { revealApp, settleGateFirst } from './ui/gate-first.ui.js';
import { requireAccessForRestoredSession } from './ui/restored-session-access.js';

// Core UI Components
import { coachUI } from './ui/coach.ui.js';
import { controlsUI, initControlsUI } from './ui/controls.ui.js';
import { expressiveEyes } from './ui/expressive-eyes.ui.js';
import { bootAvatarNow, scheduleAvatar, type AvatarBootRunner } from './ui/avatar-boot.js';
import { initMessageUI, messageUI } from './ui/message.ui.js';
import { initTeamUI, teamUI } from './ui/team.ui.js';
import { initRosterPreferences } from './services/roster-preferences.service.js';
import { initWaveformUI, waveformUI } from './ui/waveform.ui.js';
import { presenceUI } from './ui/presence.ui.js';
import { initSoundUI, soundUI } from './ui/sound.ui.js';
import { avatarFeedback } from './ui/avatar-feedback.ui.js';
import { greetingUI } from './ui/greeting.ui.js';
import { thinkingUI } from './ui/thinking.ui.js';
import { initAvatarTurns, trackTurnFallback } from './ui/avatar-motion/turn-driver.js';
import { initSpeakerCues } from './ui/speaker-cues.ui.js';
import { initTranscriptUI, transcriptUI } from './ui/transcript.ui.js';
import { engagementTriggerUI, initEngagementTriggerUI } from './ui/engagement-trigger.ui.js';
import { ferniExpressions } from './ui/ferni-expressions.ui.js';
import {
  dispatchAgentSpeechEnd,
  dispatchAgentSpeechStart,
  dispatchThinking,
  dispatchUserSpeechEnd,
  dispatchUserSpeechStart,
  disposeSpeechEventDispatcher,
  initSpeechEventDispatcher,
} from './services/speech-event-dispatcher.js';
import { ensurePanelTranslations, initI18n, t } from './i18n/index.js';
import { createConversationStarter, START_CONVERSATION_EVENTS } from './app/conversation-starter.js';
import { bindPanelOpeners } from './app/panel-openers.js';
import { openPanelFromUrl } from './services/notification-navigation.js';
import { isPanelEventVisible, isPanelVisible } from './config/menu-visibility.js';
import { bindStaticDom } from './i18n/static-dom.js';
import { bindLocaleRefresh } from './app/locale-refresh.js';
import { installDialogFocus } from './utils/dialog-focus.js';
import { tp } from './i18n/plural.js';
import {
  disableDemoData,
  enableDemoData,
  getDemoEngagementData,
  getDemoPredictions,
} from './services/engagement-demo-data.js';
import { pendingPredictionCount, scoredStreak } from './services/prediction-data.js';
import { getApiHeadersAsync } from './utils/api.js';
import { shouldUseDemoData } from './utils/environment.js';
import {
  conversationTracker,
  initConversationTracker,
} from './services/conversation-tracker.service.js';
import { initPushNotifications } from './services/push-notifications.service.js';
import { watchPushOwnership } from './services/push-preference.js';
import { LINKEDIN_ENABLED } from './config/linkedin.js';
import { announceMonthlyGiftPaid } from './services/seed-payment.js';
import { installSoundDirector, noteCallDropped, type SpeechRoom } from './services/sound-director.js';
import { toast } from './ui/whisper.ui.js';
import { clearCallNotice, showCallNotice } from './ui/call-status.ui.js';
import { cancelConnectAttempt, connectWithTimeout } from './app/call-connect.js';
import { onCallEnded, onCallStarted } from './app/call-end.js';
import { wrapUpOwnsAgentLeaving, afterConversationEnd, playEndSound } from './app/call-end-paths.js';
import { watchGoodbyeCeremony } from './app/conversation-continue.js';
import { connectFailure, type ConnectFailure } from './services/connect-failure.js';
import { showAgentLostPrompt, showAudioNotStartedPrompt } from './app/agent-lost-prompt.js';
import { buildConversationUsageBody } from './services/call-payloads.js';
import { connectGate, type ConnectGate } from './services/paywall.service.js';
import { initCosmeticsService } from './services/cosmetics.service.js';
import { initSeeds } from './app/seeds-boot.js';
import { checkReferralFromUrl, initReferralService, processPendingReferral } from './services/referral.service.js';
import { initCelebrationsUI, celebrationsUI } from './ui/celebrations.ui.js';
import { createLogger } from './utils/logger.js';
const log = createLogger('App');

import { initModalCoordinator, modalCoordinator } from './services/modal-coordinator.service.js';
import { initGSAP, promoteAllToGPU } from './utils/gsap-animations.js';
import { getPersona } from './config/personas.js';
import { initPlatform, platform } from './utils/platform.js';
if (import.meta.env.DEV) {
  void import('./ui/soul-console.js');
}
if (import.meta.env.DEV) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (window as any).testFirstTimeUser = {
    reset: () => {
      modalCoordinator.resetToFirstTimeUser();
      log.info('Reset to first-time user. Reload the page to test.');
    },
    simulate: (count: number) => {
      modalCoordinator.simulateConversations(count);
      log.info({ count }, 'Simulated conversations. Reload the page to see changes.');
    },
    status: () => {
      const status = modalCoordinator.getFirstTimeUserStatus();
      log.info(
        {
          conversationCount: status.conversationCount,
          isFirstTimeUser: status.isFirstTimeUser,
          unlocked: status.unlockedFeatures,
          locked: status.lockedFeatures,
        },
        'First-Time User Status'
      );
      return status;
    },
  };
}

import type { DataMessage, EngagementTriggerEvent } from './types/events.js';

type DataHandlersModule = typeof import('./app/data-message-handlers.js');
type PanelMethodsModule = typeof import('./app/panel-methods.js');
type ConnectionQualityModule = typeof import('./ui/connection-quality.ui.js');
type StatsModule = typeof import('./ui/stats.ui.js');
type GesturesModule = typeof import('./ui/gestures.ui.js');

let connectionQualityCache: ConnectionQualityModule | null = null;
let statsCache: StatsModule | null = null;
let gesturesCache: GesturesModule | null = null;
let dataHandlersCache: DataHandlersModule | null = null;
let dataHandlersPromise: Promise<DataHandlersModule> | null = null;
function loadDataHandlers(): Promise<DataHandlersModule> {
  if (dataHandlersCache) return Promise.resolve(dataHandlersCache);
  if (!dataHandlersPromise) {
    dataHandlersPromise = import('./app/data-message-handlers.js').then((m) => {
      dataHandlersCache = m;
      return m;
    });
  }
  return dataHandlersPromise;
}

import { createCallOrchestrator } from './app/call/call-orchestrator.js';

const loadPanelMethods = async (): Promise<PanelMethodsModule> => {
  const [mod] = await Promise.all([import('./app/panel-methods.js'), ensurePanelTranslations()]);
  return mod;
};

// ============================================================================
// APPLICATION CLASS
// ============================================================================

/**
 * Main application class.
 * Coordinates all services and UI components.
 */
class VoiceAIApp {
  private isInitialized = false;
  private audioCleanup: (() => void) | null = null;
  private callOrchestrator = createCallOrchestrator();
  private deferredDisposers: Array<() => void> = [];
  private openPredictionsPanel(): void {
    if (import.meta.env.DEV) void import('./ui/predictions.ui.js').then((m) => m.getPredictionsUI().toggle());
  }

  // 🎵 Track connection/handoff time to filter out system sounds (stingers)

  // FIX: Track event listeners to prevent memory leaks
  // All document/window event listeners should be added via addTrackedListener()
  // and will be automatically removed in dispose()
  private trackedListeners: Array<{
    target: EventTarget;
    event: string;
    handler: EventListener;
  }> = [];

  /**
   * Add an event listener and track it for cleanup.
   * Use this instead of direct addEventListener to prevent memory leaks.
   */
  private addTrackedListener(target: EventTarget, event: string, handler: EventListener): void {
    target.addEventListener(event, handler);
    this.trackedListeners.push({ target, event, handler });
  }

  /**
   * Initialize the application.
   * Must be called after DOM is ready.
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      log.warn('App already initialized');
      return;
    }

    // Initialize crash reporter FIRST for comprehensive error capture
    try {
      const { initCrashReporter } = await import('./services/crash-reporter.service.js');
      void initCrashReporter();
    } catch (e) {
      log.warn('Failed to initialize crash reporter:', e);
    }

    // Initialize disconnect diagnostics for detailed mic drop analysis
    try {
      const { initDisconnectDiagnostics, flushStoredDiagnostics } =
        await import('./services/disconnect-diagnostics.service.js');
      void initDisconnectDiagnostics();
      // Flush any diagnostics stored from previous session
      void flushStoredDiagnostics();
    } catch (e) {
      log.warn('Failed to initialize disconnect diagnostics:', e);
    }

    // Initialize offline service (service worker, sync queue)
    try {
      const { initOfflineService } = await import('./services/offline.service.js');
      void initOfflineService();
    } catch (e) {
      log.warn('Failed to initialize offline service:', e);
    }

    // Check for admin route
    if (window.location.pathname === '/admin') {
      void this.initializeAdmin();
      return;
    }
    if (isAvatarLab()) {
      this.isInitialized = true; // first: a second initialize() must not boot the lab again
      return openAvatarLab(); // the real avatar alone, framed by the admin; logs its own failure
    }

    // Pages opened from a text link that replace the app (/a/:id, /connect#i=…)
    const { openStandalonePage } = await import('./app/standalone-pages.js');
    if (await openStandalonePage(window.location.pathname)) return;

    // Check for CLI authentication route
    if (window.location.pathname === '/cli-auth') {
      const { initCLIAuth } = await import('./ui/cli-auth.ui.js');
      initCLIAuth();
      return;
    }

    // Approval page for a pending action, opened from a text link: /p/:id
    if (window.location.pathname.startsWith('/p/')) {
      const { pendingActionIdFromPath, initApprovePage } = await import('./ui/approve-page.ui.js');
      const actionId = pendingActionIdFromPath(window.location.pathname);
      if (actionId) {
        await initApprovePage(actionId);
        return;
      }
    }

    // Add app-loaded class immediately so everything is visible
    document.body.classList.add('app-loaded');

    try {
      // Skip intro - take users straight to the app
      // The awakening can still be triggered manually if needed

      // Initialize platform detection (Electron/Web)
      void initPlatform();
      log.info('Running on:', platform());

      // Before the theme: the circadian theme names its period with t(), and
      // index.html already applied the stored theme, so there is no flash.
      await initI18n(); // before any UI renders

      // Initialize theme system (affects all UI)
      initializeTheme((target, type, handler) => this.addTrackedListener(target, type, handler));

      bindStaticDom(); // index.html text marked with data-i18n
      bindLocaleRefresh(); // a no-reload language change finishes with a reload
      installDialogFocus(); // focus into, around and back out of every modal
      checkReferralFromUrl(); // before the sign-in gate and the waitlist: a friend who waits keeps the code
      // Require sign-in, like iOS; await it so an existing session is restored
      const authState = await initializeAuth();
      // The dev server accepts ?e2e=1 so Playwright can reach the settings
      // theme picker. Production builds set import.meta.env.DEV to false.
      const allowDevE2E =
        import.meta.env.DEV && new URLSearchParams(window.location.search).get('e2e') === '1';
      // Gate-first paint: show #app now, or let the sign-in gate take the copy's place
      settleGateFirst(authState.isAuthenticated, authState.isAuthenticated || allowDevE2E);
      if (!authState.isAuthenticated && !allowDevE2E) {
        log.info('User not authenticated, showing sign-in gate');
        await showSignInGate();
        log.info('User signed in, continuing app initialization');
      } else if (allowDevE2E && !authState.isAuthenticated) {
        log.info('Dev server e2e bypass: continuing without a session');
      } else {
        log.info('User already authenticated', { uid: authState.uid?.slice(0, 8) });
        void requireAccessForRestoredSession(); // a reload must not skip the waitlist; no wait on start
      }

      // Initialize visual storytelling service (fetches user's ambient preferences)
      // This integrates sleep patterns, relationship metrics, and milestones
      if (authState.uid) {
        visualStorytellingService.init(authState.uid).catch((err) => {
          log.warn({ error: err }, 'Failed to initialize visual storytelling service');
        });
      }

      // Initialize services (non-blocking)
      this.initializeServices();

      // Initialize UI components
      this.initializeUI();

      // Set up service callbacks
      this.setupServiceCallbacks();

      // Prompt for user name if needed
      this.promptForUserName();

      this.isInitialized = true;

      // Mark entrance complete immediately (no animations to wait for)
      const avatarContainerEl = document.querySelector('.avatar-container');
      avatarContainerEl?.classList.add('entrance-complete');

      const rosterContainer = document.querySelector('.entrance-roster');
      rosterContainer?.classList.add('entrance-complete');

      // Also mark persona name as entrance-complete to ensure it stays visible
      // after persona transitions (fixes opacity: 0 stuck state bug)
      const personaNameEl = document.querySelector('.entrance-name');
      personaNameEl?.classList.add('entrance-complete');

      // CRITICAL FIX: CSS animations with fill:forwards override even !important rules.
      // We must wait for animations to finish, then cancel them and commit final styles.
      // Animation delay is 250ms + 400ms duration = 650ms total
      setTimeout(() => {
        const nameEl = document.querySelector('.entrance-name') as HTMLElement;
        if (nameEl) {
          // Cancel the CSS animation and force final styles
          nameEl.getAnimations().forEach((a) => a.cancel());
          nameEl.style.setProperty('opacity', '1', 'important');
          nameEl.style.setProperty('transform', 'none', 'important');
        }
        const subtitleEl = document.querySelector('.entrance-subtitle') as HTMLElement;
        if (subtitleEl) {
          subtitleEl.getAnimations().forEach((a) => a.cancel());
          subtitleEl.style.setProperty('opacity', '1', 'important');
          subtitleEl.style.setProperty('transform', 'none', 'important');
        }
      }, 700); // 250ms delay + 400ms duration + 50ms buffer

      // Signal entrance complete to avatar feedback system
      avatarFeedback.setEntranceComplete();
    } catch (error) {
      log.error('Initialization failed:', error);
      messageUI.show(t('app.startupError'), 'error');
      revealApp(); // never leave the gate-first placeholder over a failed start
    }
  }

  /**
   * Connect to the AI coach with timeout handling. `tapAt`: the start-call tap (client-timing.ts).
   *
   * Philosophy: Gating should feel like natural breaks, not walls.
   * We check subscription limits but present them warmly.
   */
  async connect(tapAt = performance.now()): Promise<void> {
    // Cancel One-Tap if showing - never interrupt voice connection
    cancelOneTap();

    const persona = appState.get('selectedPersona');

    // Check subscription limits FIRST (before any audio context setup)
    // This ensures we don't waste user's permission tap if they're at limit
    const subscriptionCheck = await this.checkSubscriptionBeforeConnect();
    if (!subscriptionCheck.allowed) {
      return; // Modal already shown by checkSubscriptionBeforeConnect
    }

    if (subscriptionCheck.approaching && subscriptionCheck.remaining !== null) {
      const remaining = subscriptionCheck.remaining;
      setTimeout(() => {
        void import('./app/subscription-boot.js').then((m) => m.showUsageIndicator());
        if (remaining <= 1) toast.info(t('app.lastConversation'));
        else if (remaining <= 2) toast.info(tp('app.conversationsLeft', remaining));
      }, 3000);
    }
    void loadDataHandlers();

    // iOS CRITICAL: Create and resume AudioContext FIRST in user gesture
    // This must happen synchronously at the start of the click handler
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const tempCtx = new AudioCtx();
        await tempCtx.resume();
      }
    } catch (e) {
      log.debug('AudioContext pre-init:', e);
    }

    this.callOrchestrator.onCallTap(persona.id);

    // Play connect sound only in legacy fallback (conductor holds sound until arrival)
    if (!this.callOrchestrator.isActive()) {
      try {
        soundUI.play('connect');
      } catch (e) {
        log.debug('Sound play failed (OK on iOS):', e);
      }
    }

    // One connecting status: the button says it (and cancels); the avatar waits
    waveformUI.setThinking(true);

    // Resume audio context (required after user interaction)
    try {
      await audioService.resumeContext();
    } catch (e) {
      log.debug('Audio resume failed:', e);
    }

    // Resolves once the agent is in the room; a 30s limit (or a tap) cancels it
    clearCallNotice();
    const outcome = await connectWithTimeout(connectionService, { tapAt });

    if (!outcome.ok) {
      this.handleConnectFailure(outcome.failure);
      return;
    }

    thinkingUI.hide();
    waveformUI.setThinking(false);

    // Start waveform and set persona
    waveformUI.start();
    waveformUI.setPersona(persona.id);
    avatarFeedback.setPersona(persona.id);

    // Particles disabled for cleaner professional look
    // void agentParticlesUI.start(persona.id);

    // Update all UI systems
    presenceUI.setConnected(true);

    // Start session stats
    statsCache?.statsUI.startSession();
    statsCache?.statsUI.setPersona(persona.name);

    // Update gesture system
    gesturesCache?.gesturesUI.setCurrentPersona(persona.id);

    // Quick actions for returning users; the after-call card is now owed when this call ends
    onCallStarted();

    // The "<persona> joined" message comes from onAgentConnected, now that the agent is really here.

    // 📝 Start tracking this conversation for history
    conversationTracker.startSession(persona.id, persona.name);

    // Celebrate the connection only when conductor is not driving arrival
    if (!this.callOrchestrator.isActive()) {
      delightService.celebrateConnection();
      delightService.haptic('medium');
    }

    // First connection gets extra celebration
    // Minimal, zen aesthetic - no celebration effects on connection
    try {
      if (!localStorage.getItem('voiceai_first_connection')) {
        localStorage.setItem('voiceai_first_connection', 'true');
        // First connection noted silently
      }
    } catch {
      // Private browsing - continue without celebration
    }

    // Check microphone permission and show helpful message if denied
    void this.checkMicrophoneStatus();

    // 🎉 Dispatch conversation start event for all systems to track
    // This is the SINGLE SOURCE OF TRUTH for conversation tracking
    // All services listen to this event - no direct recordConversation() calls needed
    window.dispatchEvent(new CustomEvent('ferni:conversation-start'));

    // Check conversation milestones - zen aesthetic, no visual effects
    const convCount = greetingUI.getConversationCount();
    if ([5, 10, 25, 50, 100].includes(convCount)) {
      setTimeout(() => {
        const message = greetingUI.getMilestoneMessage('conversations', convCount);
        messageUI.show(message, 'success', 4000);
      }, 5000);
    }
  }

  private handleConnectFailure(failure: ConnectFailure): void {
    log.error('Connection failed:', failure.kind);
    thinkingUI.hide();
    waveformUI.setThinking(false);
    messageUI.clear();
    if (failure.kind === 'cancelled') {
      this.callOrchestrator.onHangUp();
      this.callOrchestrator.onConnectionState('disconnected');
      return;
    }
    this.callOrchestrator.onConnectFailed(failure.kind);
    showCallNotice(failure, { onRetry: () => void this.connect() });
    const connectBtn = document.getElementById('connectBtn');
    if (connectBtn) {
      connectBtn.classList.remove('error-shake');
      void connectBtn.offsetWidth;
      connectBtn.classList.add('error-shake');
      setTimeout(() => connectBtn.classList.remove('error-shake'), 400);
    }
  }

  /**
   * Disconnect from the AI coach.
   *
   * If we're in wrap-up mode (agent said goodbye), performs a warm ceremony:
   * 1. Play warm goodbye sound
   * 2. Avatar settling animation
   * 3. Brief pause to appreciate the moment
   * 4. Then graceful disconnect
   *
   * Otherwise, performs immediate disconnect with standard sound.
   */
  async disconnect(): Promise<void> {
    const isWrappingUp = appState.get('isWrappingUp');

    // 🌅 GOODBYE CEREMONY - When agent has said goodbye, make it magical
    if (isWrappingUp) {
      await this.performGoodbyeCeremony();
    } else {
      // Standard disconnect (abrupt end - user didn't say goodbye)
      await this.performStandardDisconnect();
    }
  }

  /**
   * 🌅 Perform the magical goodbye ceremony.
   *
   * This is the "Better than Human" moment - making goodbye feel meaningful.
   * Per sonic identity: "That was meaningful" feeling.
   */
  private async performGoodbyeCeremony(): Promise<void> {
    log.info('🌅 Beginning goodbye ceremony');

    const ceremony = watchGoodbyeCeremony(); // Step 1: closing button (a continue stops it)
    controlsUI.showClosingState();

    // Step 2: Warm goodbye sound (~2s resolving chord), unless the agent's goodbye already played it
    playEndSound('goodbye');

    // Step 3: Gentle haptic for the farewell moment
    delightService.haptic('medium');

    // Step 4: Avatar settling animation (peaceful close), alongside the sound for 1.5s
    const settlingPromise = presenceUI.settling();

    // Step 5: Wait for the ~1.5s settling (the ~2s sound overlaps), then add a pause
    await settlingPromise;

    if (await ceremony.pause(400)) return; // Step 6: the goodbye "hangs"; Ferni may take it back

    // Step 7: Phone "click" at the moment of disconnect, like placing down a receiver (one end sound)
    playEndSound('hangup');
    delightService.haptic('light'); // Subtle haptic for the click

    // Step 8: Now perform the actual disconnect (gracefully); it also brings up the after-call card
    await this.performStandardDisconnect(true); // true = skip disconnect sound

    log.info('🌅 Goodbye ceremony complete');
  }

  /**
   * Standard disconnect sequence.
   *
   * @param skipSound - If true, doesn't play disconnect sound (ceremony already played goodbye)
   */
  private async performStandardDisconnect(skipSound = false): Promise<void> {
    // Close the room first so hang-up is instant; nothing below may block it.
    clearCallNotice();
    this.callOrchestrator.onHangUp();
    await connectionService.disconnect();
    this.callOrchestrator.onConnectionState('disconnected');

    // Stop waveform visualization
    waveformUI.stop();

    // Clean up audio visualization
    if (this.audioCleanup) {
      this.audioCleanup();
      this.audioCleanup = null;
    }

    // Update all UI systems
    presenceUI.setConnected(false);
    presenceUI.setSpeaking(false);
    presenceUI.setListening(false);
    connectionQualityCache?.connectionQualityUI.hide();
    transcriptUI.hide();
    onCallEnded(); // face back to neutral, quick actions back, after-call card once per call

    // Clean up game board UI
    void import('./ui/game-board.ui.js')
      .then((m) => m.destroyGameBoard())
      .catch((e) => log.debug('Game board cleanup skipped', e));

    // End session stats - get duration before ending
    const sessionStats = statsCache?.statsUI.getStats();
    const sessionStart = sessionStats?.startTime ?? null;
    const durationMinutes = sessionStart ? Math.round((Date.now() - sessionStart) / 60000) : 0;

    statsCache?.statsUI.endSession();

    // 🎉 Dispatch conversation end event for milestones tracking
    window.dispatchEvent(
      new CustomEvent('ferni:conversation-end', {
        detail: { durationMinutes },
      })
    );

    // 📊 Track conversation count for progressive feature unlocking
    // This gates popups/celebrations until user has had 2+ conversations
    modalCoordinator.incrementConversationCount();

    // 📝 Persist history, 💰 record usage: network work, never awaited by hang-up
    void conversationTracker
      .endSession()
      .catch((e) => log.warn('Conversation history not saved', e));
    void this.recordConversationUsage(sessionStart);

    // FIX BUG: Reset handoff service to clear stuck transition states
    handoffService.resetSession();

    // Play disconnect sound (unless the ceremony or the agent's goodbye already played one)
    if (!skipSound) {
      playEndSound('disconnect');
    }

    // Reset audio state
    setAudioState('idle');
    expressiveEyes.setVoiceState('idle'); // 👀 Eyes return to idle breathing

    // Reset wrap-up state (conversation is over)
    setWrappingUp(false);

    // Update delight state
    delightService.onDisconnect();

    // Clear mood state (persona back to neutral)
    moodService.clearMood();

    // Refresh proactive messages (conversation may have triggered new outreach)
    void import('./ui/proactive-messages.ui.js').then((m) => m.refreshProactiveMessages());
  }

  /**
   * Toggle microphone mute.
   */
  toggleMute(): void {
    const room = connectionService.getRoom();
    if (!room) return;

    const currentMuted = appState.get('isMuted');
    const newMuted = !currentMuted;

    // Toggle local audio track
    void room.localParticipant?.setMicrophoneEnabled(!newMuted);
    appState.set('isMuted', newMuted);

    messageUI.show(t(newMuted ? 'app.waitingQuietly' : 'app.listening'), 'info', 1500);
  }

  // ============================================================================
  // PRIVATE METHODS
  // ============================================================================

  /** /admin, whatever its query string: the unified Admin Portal. */
  private async initializeAdmin(): Promise<void> {
    log.info('Initializing Admin Portal...');
    await openAdminRoute();
    this.isInitialized = true;
  }

  /**
   * Initialize all services.
   * IMPORTANT: Services should NOT block UI initialization, especially on iOS.
   */
  private async initializeServices(): Promise<void> {
    // Initialize modal coordinator FIRST - gates all popups for first-time users
    // Philosophy: "First conversation IS the onboarding"
    initModalCoordinator();

    // 🆔 CRITICAL: Ensure user profile exists early for Better Than Human memory
    // This creates the Firestore profile on first visit so we can start remembering immediately
    this.ensureProfileExists();

    // Initialize audio service (non-blocking - loads sounds in background)
    try {
      audioService.initialize();
    } catch (err) {
      log.warn('Audio service init failed:', err);
      // Continue anyway - sounds are nice but not critical
    }

    // Initialize mood service (connects humanizing system to UI)
    moodService.init();

    // Detect and sync user timezone (non-blocking)
    // Ensures outreach calls & notifications respect quiet hours
    void detectAndSyncTimezone()
      .then((tz) => {
        log.debug('Timezone detected:', tz);
      })
      .catch((err) => {
        log.warn('Timezone detection failed:', err);
        // Continue anyway - default timezone will be used
      });

    // 📍 "Better than Human" - Initialize location awareness (non-blocking)
    // Gets best-known location from localStorage/timezone - no permission prompt
    void import('./services/geolocation.service.js')
      .then((m) => m.getLocation())
      .then((loc) => {
        if (loc.city) {
          log.debug({ city: loc.city, source: loc.source }, '📍 Location loaded');
        } else {
          log.debug(
            { source: loc.source },
            '📍 Location: no city yet (will detect from IP on connect)'
          );
        }
      })
      .catch((err) => {
        log.debug('Location init skipped:', err);
      });

    // 🎯 "Better than human" - Check for demo session to claim
    // If user came from landing page demo, claim their conversation
    if (hasPendingClaim()) {
      log.info('Pending demo claim detected - processing...');
      void checkAndClaimDemoSession(getAuthToken)
        .then((result) => {
          if (result.success && !result.alreadyClaimed) {
            // Show warm acknowledgment
            const conversation = result.conversation;
            if (conversation && conversation.highlights && conversation.highlights.length > 0) {
              toast.success(t('app.demoWelcomeBack'));
            } else {
              toast.success(t('app.demoWelcome'));
            }
            log.info('Demo session claimed successfully');
          } else if (result.success && result.alreadyClaimed) {
            log.debug('Demo session was already claimed');
          }
        })
        .catch((err) => {
          log.warn('Demo claim failed:', err);
          // No error shown to user - not critical
        });
    }

    // 🔐 Google One-Tap Sign-In - Gentle prompt for anonymous users
    // Shows after 8 seconds, respects dismissals with progressive cooldown
    initGoogleOneTap();

    // 🧠 Better Than Human: Voice ↔ App Sync
    // Track user activity in the app so voice agent knows context
    try {
      const { initAppContextTracking } = await import('./services/app-context-tracking.service.js');
      initAppContextTracking();
      log.debug('App context tracking initialized');
    } catch (err) {
      log.warn('App context tracking init failed:', err);
      // Non-critical - continue without it
    }
  }

  /**
   * Ensure user profile exists in Firestore (early creation for Better Than Human memory)
   * This creates the profile on first visit, BEFORE voice connection, so we can:
   * 1. Start tracking identity immediately
   * 2. Sync onboarding state across devices
   * 3. Remember the user's name from wherever they enter it
   */
  private async ensureProfileExists(): Promise<void> {
    try {
      const { apiPost } = await import('./utils/api.js');
      const { getDeviceId, getUserName } = await import('./state/app.state.js');

      const deviceId = getDeviceId();
      const userName = getUserName();

      // Call the profile endpoint to ensure profile exists
      const response = await apiPost<{ success: boolean; profile: unknown }>('/api/user/profile', {
        deviceId,
        name: userName || undefined, // Don't send null
      });

      if (response.ok && response.data) {
        log.info('Profile ensured:', {
          hasName:
            !!response.data.profile &&
            typeof response.data.profile === 'object' &&
            'name' in response.data.profile,
          deviceLinked: !!deviceId,
        });
      }
    } catch (err) {
      // Non-critical - profile will be created on voice connection
      log.debug('Early profile creation skipped:', err);
    }
  }

  /**
   * Safe UI initialization wrapper - catches errors so one module doesn't break the app.
   * Supports both sync and async init functions.
   */
  private safeInit(name: string, initFn: () => void | Promise<void>): void {
    try {
      const result = initFn();
      // Handle async functions - fire and forget but log errors
      if (result instanceof Promise) {
        result.catch((error) => {
          log.error(`Failed to initialize ${name} (async):`, error);
        });
      }
    } catch (error) {
      log.error(`Failed to initialize ${name}:`, error);
      // Continue loading other modules
    }
  }

  /**
   * Deferred initialization - loads module after a delay to not block first render.
   * Use for non-critical features that can load after the UI is visible.
   */
  private deferredInit(name: string, delayMs: number, initFn: () => Promise<void>): void {
    const run = (): void => {
      ensurePanelTranslations()
        .then(() => initFn())
        .catch((error) => log.error(`Failed to initialize ${name} (deferred):`, error));
    };
    if (!holdUntilFirstCall(name, run)) setTimeout(run, delayMs);
  }

  /**
   * Initialize all UI components.
   */
  private initializeUI(): void {
    // ⚡ Initialize GSAP for GPU-accelerated animations
    this.safeInit('GSAP', () => {
      initGSAP();
      // Promote frequently animated elements to GPU layers
      // NOTE: #coachAvatar removed - causes visible box bug in Safari
      // GSAP's force3D config (set in initGSAP) handles GPU acceleration
      promoteAllToGPU('.waveform-bar, .btn');
    });

    // System UI - Critical system-level UI components
    this.safeInit('OfflineBanner', async () => {
      const { initOfflineBanner } = await import('./ui/offline-banner.ui.js');
      initOfflineBanner();
    });

    // Core UI - Initialize in order of dependency (these are critical)
    this.safeInit('MessageUI', () => initMessageUI());
    this.safeInit('WaveformUI', () => initWaveformUI());
    const avatarRunner: AvatarBootRunner = {
      now: (name, fn) => this.safeInit(name, fn),
      later: (name, delayMs, fn) => this.deferredInit(name, delayMs, async () => fn()),
    };
    bootAvatarNow(avatarRunner); // coach + expressive eyes; the rest of the avatar is scheduled below
    this.safeInit('RosterPreferences', () => initRosterPreferences()); // saved teammates, before the bar renders
    this.safeInit('TeamUI', () => initTeamUI());
    this.safeInit('ControlsUI', () =>
      initControlsUI({
        onConnect: () => {
          void this.connect();
        },
        onCancelConnect: () => void cancelConnectAttempt(),
        onDisconnect: () => {
          void this.disconnect();
        },
        onMuteToggle: () => this.toggleMute(),
      })
    );

    // =========================================================================
    // DEFERRED LOADING - Premium features loaded after first paint
    // =========================================================================
    // Essential extras - load after 100ms (needed early but not for first paint)
    this.deferredInit('SoundUI', 100, async () => {
      initSoundUI();
      installSoundDirector({
        getRoom: () => connectionService.getRoom() as unknown as SpeechRoom | null,
        onConnectionState: (callback) => appState.subscribe('connection', callback),
      }); // gates every engine only when ferni:sound-director is on
    });
    // ⌨️ Global shortcuts (M mute, R reconnect, Enter start/end call, ? help) + ⌘K quick actions
    this.deferredInit('KeyboardShortcuts', 100, async () => {
      (await import('./ui/keyboard-shortcuts.ui.js')).initKeyboardShortcuts();
      (await import('./ui/command-palette.ui.js')).initCommandPalette();
    });
    this.deferredInit('TranscriptUI', 100, async () => {
      initTranscriptUI();
    });
    // Every deferred avatar init (ThinkingUI, AvatarFeedback ... AmbientLife), shared with the avatar lab
    scheduleAvatar(avatarRunner, {
      startCues: () => {
        initSpeakerCues(); // off unless VITE_SPEAKER_CUES or ferni:speaker-cues
      },
      startTurns: () => initAvatarTurns(),
      listen: (target, type, handler) => this.addTrackedListener(target, type, handler),
      onDispose: (fn) => this.deferredDisposers.push(fn),
    });
    this.deferredInit('ConnectionQualityUI', 100, async () => {
      const cq = await import('./ui/connection-quality.ui.js');
      connectionQualityCache = cq;
      cq.initConnectionQualityUI();
      this.deferredDisposers.push(() => cq.connectionQualityUI.dispose());
      (await import('./ui/tap-to-hear.ui.js')).initTapToHear(); // only shows while the browser blocks call audio
    });
    this.deferredInit('MoodUI', 100, async () => {
      const handlers = await loadDataHandlers();
      handlers.initMoodUI();
      this.deferredDisposers.push(() => handlers.moodUI.dispose());
    });
    this.deferredInit('LiveKitPrefetch', 1000, async () => {
      prefetchLiveKit();
    });

    // Premium features - load after 300ms (nice to have)
    this.deferredInit('AmbientSounds', 300, async () => {
      const { initAmbientSounds, dispose } = await import('./services/ambient-sounds.service.js');
      initAmbientSounds();
      this.deferredDisposers.push(dispose);
    });
    this.deferredInit('BrandService', 300, async () => {
      const { initBrandService } = await import('./services/brand-service.js');
      initBrandService();
    });
    this.safeInit('CelebrationsUI', () => {
      initCelebrationsUI();
      this.deferredDisposers.push(() => celebrationsUI.dispose());
    });
    // 📊 Contextual Feedback - avatar-attached feedback during natural pauses
    this.deferredInit('ContextualFeedbackUI', 300, async () => {
      const { initContextualFeedbackUI } = await import('./ui/contextual-feedback.ui.js');
      initContextualFeedbackUI();
    });
    // 📊 Feedback Insights Panel - user reflection on conversation patterns
    this.deferredInit('FeedbackInsightsPanel', 300, async () => {
      const { initFeedbackInsightsPanel } = await import('./ui/feedback-insights-panel.ui.js');
      initFeedbackInsightsPanel();
    });
    // 📜 Music History - slide-out drawer showing recently played tracks
    this.deferredInit('MusicHistoryUI', 300, async () => {
      const { initMusicHistoryUI } = await import('./ui/music-history.ui.js');
      initMusicHistoryUI();
    });
    // 🔖 Bookmark - double-tap avatar to save moments
    this.deferredInit('BookmarkUI', 300, async () => {
      const { initBookmarkUI } = await import('./ui/bookmark.ui.js');
      initBookmarkUI();
    });
    this.deferredInit('StatsUI', 300, async () => {
      const m = await import('./ui/stats.ui.js');
      statsCache = m;
      m.initStatsUI();
      this.deferredDisposers.push(() => m.statsUI.dispose());
    });
    this.deferredInit('RippleUI', 300, async () => {
      const { initRippleUI, rippleUI } = await import('./ui/ripple.ui.js');
      initRippleUI();
      this.deferredDisposers.push(() => rippleUI.dispose());
    });
    this.deferredInit('MicroInteractionsUI', 300, async () => {
      const { initMicroInteractions, microInteractionsUI } = await import('./ui/micro-interactions.ui.js');
      initMicroInteractions();
      this.deferredDisposers.push(() => microInteractionsUI.dispose());
    });
    this.deferredInit('EasterEggsUI', 500, async () => {
      const { initEasterEggsUI, easterEggsUI } = await import('./ui/easter-eggs.ui.js');
      initEasterEggsUI();
      this.deferredDisposers.push(() => easterEggsUI.dispose());
    });
    // 🎂 Ferni Birthday - special celebration on June 15
    this.deferredInit('FerniBirthdayUI', 500, async () => {
      const { initFerniBirthdayUI } = await import('./ui/ferni-birthday.ui.js');
      initFerniBirthdayUI();
    });
    // 🎨 Mood Backgrounds - subtle color shifts based on emotional mood
    this.deferredInit('MoodBackgroundsUI', 200, async () => {
      const { initMoodBackgroundsUI } = await import('./ui/mood-backgrounds.ui.js');
      initMoodBackgroundsUI();
    });
    // 😴 Sleep Mode - gentle resting animation when idle
    this.deferredInit('SleepModeUI', 1000, async () => {
      const { initSleepModeUI } = await import('./ui/sleep-mode.ui.js');
      initSleepModeUI();
    });
    // 📸 Memory Lane - "On This Day" memories and highlights
    this.deferredInit('MemoryLaneUI', 500, async () => {
      const { initMemoryLaneUI } = await import('./ui/memory-lane.ui.js');
      initMemoryLaneUI();
    });
    // 📊 Pattern Insights - behavioral patterns visualization
    this.deferredInit('PatternInsightsUI', 600, async () => {
      const { initPatternInsightsUI } = await import('./ui/pattern-insights.ui.js');
      initPatternInsightsUI();
    });
    // 💭 Check-in Badge - shows when Ferni is thinking of you
    this.deferredInit('CheckinBadgeUI', 700, async () => {
      const { initCheckinBadgeUI } = await import('./ui/checkin-badge.ui.js');
      initCheckinBadgeUI();

      // Listen for check-in acknowledgment to start conversation with context
      // FIX: Use tracked listener to prevent memory leak
      this.addTrackedListener(window, 'ferni:checkin-acknowledged', ((
        event: CustomEvent<{ checkinId: string; message: string; type: string }>
      ) => {
        const { message, type } = event.detail;
        log.info(
          { type, message: message.slice(0, 50) },
          '💭 Check-in acknowledged, starting conversation'
        );

        // Store check-in context in sessionStorage for the conversation to pick up
        if (message) {
          try {
            sessionStorage.setItem('ferni_checkin_context', JSON.stringify({ message, type }));
          } catch {
            // Ignore storage errors
          }
        }

        // Start the connection if not already connected
        if (!connectionService.isConnected()) {
          void this.connect();
        }
      }) as EventListener);
    });
    // Knowledge Quiz (dev-only: hidden in prod)
    if (import.meta.env.DEV) {
      this.deferredInit('KnowledgeQuizUI', 800, async () => {
        const { initKnowledgeQuizUI } = await import('./ui/knowledge-quiz.ui.js');
        initKnowledgeQuizUI();
      });
    }
    // 📔 Growth Journal - auto-generated reflections on your journey
    this.deferredInit('GrowthJournalUI', 900, async () => {
      const { initGrowthJournalUI } = await import('./ui/growth-journal.ui.js');
      initGrowthJournalUI();
    });

    // Relationship features - load after 400ms
    this.deferredInit('YourPeopleUI', 400, async () => {
      const { initYourPeopleUI } = await import('./ui/your-people.ui.js');
      initYourPeopleUI();
    });

    // 📱 Mobile features - load after 200ms on mobile only
    if (window.innerWidth <= 768) {
      this.deferredInit('MobileDelights', 200, async () => {
        const { initMobileDelights, disposeMobileDelights } = await import('./ui/mobile-delights.ui.js');
        initMobileDelights({
          onConnectRequest: () => {
            if (appState.get('connection') === 'disconnected') {
              void this.connect();
            }
          },
          onPersonaSwipe: (direction) => {
            const persona =
              direction === 'left'
                ? gesturesCache?.gesturesUI.getNextPersona()
                : gesturesCache?.gesturesUI.getPreviousPersona();
            if (!persona) return; // No other unlocked persona to swipe to
            this.selectPersona(persona);
            soundUI.play('switch');
          },
        });
        this.deferredDisposers.push(disposeMobileDelights);
      });
      this.deferredInit('MobileBottomSheet', 200, async () => {
        const { initMobileBottomSheet, disposeMobileBottomSheet } = await import('./ui/mobile-bottom-sheet.ui.js');
        initMobileBottomSheet();
        this.deferredDisposers.push(disposeMobileBottomSheet);
      });
    }

    // 🌨️ Weather Effects - load after 1 second (purely decorative)
    this.deferredInit('WeatherEffects', 1000, async () => {
      const { initWeatherEffects, dispose } = await import('./ui/weather-effects.ui.js');
      initWeatherEffects();
      this.deferredDisposers.push(dispose);
    });

    // 🎭 Narrative, Ferni Moments, Sidekicks, Animation Orchestrator & Ritual Engine
    this.deferredInit('NarrativeStack', 500, async () => {
      const nb = await import('./app/narrative-boot.js');
      nb.initFerniMoments();
      this.deferredDisposers.push(nb.disposeFerniMoments);
      nb.avatarSidekicks.init();
      this.deferredDisposers.push(nb.disposeAvatarSidekicks);
      nb.initAnimationOrchestrator();
      nb.wireRitualEngineToApp();
      void nb.getRitualEngine().initialize();
    });

    // 🎉 Ferni Milestones - load after 600ms
    this.deferredInit('FerniMilestones', 600, async () => {
      const { initFerniMilestones } = await import('./ui/ferni-milestones.ui.js');
      initFerniMilestones();
    });

    // 💚 Unified Indicator - load after 200ms (single smart avatar badge)
    this.deferredInit('UnifiedIndicator', 200, async () => {
      const { initUnifiedIndicator, disposeUnifiedIndicator } = await import('./ui/unified-indicator.ui.js');
      initUnifiedIndicator();
      this.deferredDisposers.push(disposeUnifiedIndicator);
    });

    // 🎉 Celebration Service - load after 600ms
    this.deferredInit('CelebrationService', 600, async () => {
      const { initCelebrationService } = await import('./services/celebration.service.js');
      initCelebrationService();
    });

    // 🎤 Speech Event Dispatcher - load after 300ms (needed before FerniEQ)
    this.deferredInit('SpeechEventDispatcher', 300, async () => {
      initSpeechEventDispatcher();
    });

    // 🚀 Ferni EQ - load after 500ms (depends on SpeechEventDispatcher)
    this.deferredInit('FerniEQ', 500, async () => {
      const { bootFerniEQStack } = await import('./app/ferni-eq-boot.js');
      this.deferredDisposers.push(bootFerniEQStack(appState.get('activePersona').id));

      this.addTrackedListener(document, 'ferni:gentle-checkin', ((e: CustomEvent) => {
        const { level, triggers } = e.detail || {};
        log.info('🚀 Ferni EQ gentle check-in triggered', { level, triggers });
        avatarFeedback.react('empathy');
        if (level === 'significant') {
          messageUI.show(t('app.hereWithYou'), 'info', 3000);
        }
      }) as EventListener);
    });

    // 🌅 Mood Context - load after 400ms
    this.deferredInit('MoodContext', 400, async () => {
      const { initMoodContext, disposeMoodContext } = await import('./services/mood-context.service.js');
      initMoodContext();
      this.deferredDisposers.push(disposeMoodContext);
    });

    // 🌟 Soul System - load after 600ms
    this.deferredInit('Soul', 600, async () => {
      const { initSoul } = await import('./ui/soul.ui.js');
      void initSoul({
        showFirstLaunch: false,
        enablePersonaMagic: true,
      });
    });

    // Dev Panel & Debug Panels: dev-only dynamic imports so 0 bytes ship to production
    if (import.meta.env.DEV) {
      this.deferredInit('DevPanel', 1000, async () => {
        if (!devPanelMayEnable()) return;
        const { initDevPanel } = await import('./ui/dev-panel.ui.js');
        initDevPanel();
      });

      this.deferredInit('DebugPanels', 1500, async () => {
        const [{ initInsightsDebugPanel, disposeInsightsDebugPanel }, { initTriggerDebugPanel }] =
          await Promise.all([
            import('./ui/insights-debug-panel.ui.js'),
            import('./ui/trigger-debug-panel.ui.js'),
          ]);
        initInsightsDebugPanel();
        initTriggerDebugPanel();
        this.deferredDisposers.push(disposeInsightsDebugPanel);
      });
    }

    // 📔 Journaling - load after 800ms
    this.deferredInit('Journaling', 800, async () => {
      const { initJournalingShortcut, initJournalCapture } = await import('./ui/digital-twin.ui.js');
      initJournalingShortcut();
      initJournalCapture();
    });

    // 📊 Engagement UI - load after 500ms
    this.deferredInit('EngagementUI', 500, async () => {
      const [{ initializeEngagementUI }, { initializeInsightsView }] = await Promise.all([
        import('./ui/engagement.ui.js'),
        import('./ui/insights-view.ui.js'),
      ]);
      initializeEngagementUI();
      initializeInsightsView();
      if (import.meta.env.DEV) {
        const { initializePredictionsUI, getPredictionsUI } = await import('./ui/predictions.ui.js');
        initializePredictionsUI();
        getPredictionsUI().setOnResolutionSubmit(async (predictionId, actuals) => {
          const { submitPredictionActuals } =
            await import('./services/prediction-actuals.service.js');
          const score = await submitPredictionActuals(predictionId, actuals);
          void engagementService.refreshPredictions();
          return score;
        });
      }
    });
    this.safeInit('EngagementTriggerUI', () =>
      initEngagementTriggerUI({
        onEngagementClick: () =>
          void Promise.all([import('./ui/insights-view.ui.js'), ensurePanelTranslations()]).then(
            ([m]) => m.getInsightsView().toggle()
          ),
        onPredictionsClick: () => isPanelEventVisible('ferni:open-predictions') && this.openPredictionsPanel(),
        onInsightsClick: () =>
          void Promise.all([import('./app/ferni-eq-boot.js'), ensurePanelTranslations()]).then(
            ([m]) => m.toggleTeamInsights()
          ),
      })
    );

    // 🔔 Notifications UI - Proactive engagement notifications
    this.deferredInit('NotificationsUI', 500, async () => {
      (await import('./ui/notifications.ui.js')).initNotificationsUI();
    });

    // 🔥 Ritual Builder - with persistence callbacks
    this.deferredInit('RitualsService', 700, async () => {
      (await import('./services/rituals.service.js')).initRitualsService();
    });

    // 📝 Conversation Tracker - for history persistence
    this.safeInit('ConversationTracker', () => initConversationTracker());

    this.deferredInit('OnboardingUI', 600, async () => {
      (await import('./ui/onboarding.ui.js')).initOnboardingUI();
    });
    this.deferredInit('PersonaTransitionUI', 400, async () => {
      (await import('./ui/persona-transition.ui.js')).initPersonaTransitionUI();
    });
    this.deferredInit('CameoRoster', 400, async () => {
      (await import('./ui/cameo-roster.ui.js')).initCameoRoster();
    });
    this.deferredInit('RelationshipProgressUI', 600, async () => {
      (await import('./ui/stage-celebration.ui.js')).initRelationshipProgressUI();
    });
    this.deferredInit('GroupConversationUI', 600, async () => {
      (await import('./ui/group-conversation.ui.js')).initGroupConversationUI();
    });
    // 🎮 Game Board - Visual game state display for voice games
    this.deferredInit('GameBoardUI', 500, async () => {
      const { initGameBoard } = await import('./ui/game-board.ui.js');
      await initGameBoard();
    });
    // Proactive Messages - In-app messages from intelligent outreach
    this.deferredInit('ProactiveMessagesUI', 500, async () => {
      (await import('./ui/proactive-messages.ui.js')).initProactiveMessages();
    });

    // 📋 While You Were Away - Background agent results notification
    this.deferredInit('WhileYouWereAwayUI', 600, async () => {
      const { whileYouWereAwayUI } = await import('./ui/while-you-were-away.ui.js');
      whileYouWereAwayUI.init();
    });

    // 🏠 Ferni Hub - Your Day with Ferni (non-voice UI for background results)
    this.deferredInit('FerniHubUI', 700, async () => {
      const { ferniHubUI } = await import('./ui/ferni-hub.ui.js');
      ferniHubUI.init();
    });

    // 🌱 Progressive Relationship Features
    this.safeInit('ProgressiveFeatures', () => {
      void import('./services/progressive-features.service.js').then(
        ({ initProgressiveFeatures }) => {
          void initProgressiveFeatures();
        }
      );
    });

    // 💰 Subscription UI & Badge - Human-centered monetization
    this.deferredInit('SubscriptionStack', 300, async () => {
      const sub = await import('./app/subscription-boot.js');
      sub.initSubscriptionUI();
      sub.initSubscriptionBadge();
    });

    // 💚 Support Ferni / Founders Fund - the founders-journey CTA opens it
    this.addTrackedListener(document, 'ferni:open-support', () => void openSupportFerni());

    // 🌱 Roadmap Panel ("What's Coming"): hidden in prod
    this.addTrackedListener(document, 'ferni:open-roadmap', ((e: CustomEvent<{ featureId?: string }>) => isPanelEventVisible('ferni:open-roadmap') &&
      import.meta.env.DEV && void import('./ui/roadmap-panel.ui.js').then((m) => m.showRoadmapPanel(e.detail?.featureId))) as EventListener);

    // 🎨 Cosmetics Service - Personalization system (themes, skins, sounds)
    this.safeInit('CosmeticsService', () => initCosmeticsService());

    // 🌱 Seeds: cut, so nothing starts unless VITE_SEEDS=true (app/seeds-boot.ts)
    initSeeds((name, init) => this.safeInit(name, init));

    this.safeInit('ReferralService', () => initReferralService());

    // 🎯 Moments System - Unified feedback (whisper, notice, celebration, milestone)
    this.deferredInit('MomentsSystem', 500, async () => {
      const { initMomentsSystem } = await import('./ui/moments/index.js');
      await initMomentsSystem();
    });

    // 🌱 Growth Journey - Celebrate milestones as relationship deepens
    this.deferredInit('GrowthJourney', 400, async () => {
      const { growthJourneyService } = await import('./services/growth-journey.service.js');
      growthJourneyService.init();

      // Listen for new milestones to celebrate
      this.addTrackedListener(document, 'ferni:milestone-celebrated', ((e: CustomEvent) => {
        const { milestone } = e.detail;
        presenceUI.bounce();
        soundUI.play('success');
        celebrationsUI.warmthGlow({ intensity: 'warm' });
        messageUI.show(milestone.title, 'success', 3000);
      }) as EventListener);
    });

    // 📍 Location Prompt - "Better than Human" location awareness
    // Listen for contextual location requests (e.g., when weather is mentioned)
    this.safeInit('LocationPrompt', () => {
      this.addTrackedListener(window, 'ferni:request-location', ((e: Event) => {
        const customEvent = e as CustomEvent;
        const { context } = customEvent.detail || {};
        log.debug({ context }, '📍 Location request received');

        (async () => {
          try {
            const { requestLocationWithWarmPrompt } = await import('./ui/location-prompt.ui.js');
            const result = await requestLocationWithWarmPrompt(context || 'personalization');

            if (result.success && result.location?.city) {
              log.info({ city: result.location.city }, '📍 Location obtained');
              // Optionally notify the app that location is now available
              window.dispatchEvent(
                new CustomEvent('ferni:location-updated', {
                  detail: { location: result.location },
                })
              );
            }
          } catch (err) {
            log.debug('📍 Location prompt dismissed or failed:', err);
          }
        })();
      }) as EventListener);
    });

    // Voice Enrollment / Voice ID Badge / Speaker Change Indicator (dev-only: hidden in prod)
    if (import.meta.env.DEV) {
      this.deferredInit('VoiceIdUI', 600, async () => {
        const [{ initVoiceEnrollmentUI }, { initVoiceIdBadge }, { initSpeakerChangeIndicator }] =
          await Promise.all([
            import('./ui/voice-enrollment.ui.js'),
            import('./ui/voice-id-badge.ui.js'),
            import('./ui/speaker-change-indicator.ui.js'),
          ]);
        initVoiceEnrollmentUI();
        initVoiceIdBadge();
        initSpeakerChangeIndicator();
      });
    }

    // 🏥 Service Health - internal status pill, admin sessions only
    this.deferredInit('ServiceHealthUI', 500, async () => {
      const { initServiceHealthUI } = await import('./ui/service-health.ui.js');
      initServiceHealthUI();
    });

    // 📋 Settings Menu - Central navigation hub (lazy chunk loaded right after first paint)
    this.deferredInit('SettingsMenuUI', 0, async () => {
      const { initSettingsMenuUI } = await import('./ui/settings-menu.ui.js');
      initSettingsMenuUI({
        onHistoryClick: () => void loadPanelMethods().then((m) => m.showConversationHistory()),
        onAnalyticsClick: () => void loadPanelMethods().then((m) => m.showAnalyticsDashboard()),
        onCognitiveClick: () => void loadPanelMethods().then((m) => m.showCognitiveInsights()),
        onRitualBuilderClick: () => void openRitualBuilder(),
        onCommandsClick: () => void openSanctuary(),
        onPredictionTrackerClick: () => void loadPanelMethods().then((m) => m.showPredictionTracker()),
        onExportDataClick: () => void loadPanelMethods().then((m) => m.showDataExport()),
        onOnboardingClick: () => void import('./ui/onboarding.ui.js').then((m) => { m.initOnboardingUI(); m.getOnboardingUI().start(); }),
        onThemeToggle: () => void import('./ui/theme-language-settings.ui.js').then((m) => m.showThemeLanguageSettings()),
        onNotificationSettingsClick: () => void openNotificationSettings(),
        onSleepSettingsClick: () => void import('./ui/sleep-settings.ui.js').then((m) => m.show()),
        onTrustJourneyClick: () => void import('./ui/journey.ui.js').then((m) => m.journeyUI.open()),
        onTrustDashboardClick: () =>
          void loadPanelMethods().then((m) => m.showTrustDashboard()).catch((error: unknown) =>
            log.error({ error }, "Couldn't open the trust dashboard")
          ),
        onMusicDashboardClick: () => void openMusicDashboard(),
        onPlayGamesClick: () => void openGamePicker(),
        onOutreachScheduleClick: () => void openOutreachSchedule(),
        onContactSettingsClick: () => void openContactSettings(),
        onCalendarSettingsClick: () => void openCalendarView(),
        onVoiceEnrollmentClick: () => void showVoiceEnrollmentModal(),
        onSubscriptionClick: () => void openSupportFerni(),
        onBillingPortalClick: () => void this.openBillingPortal(),
        onHouseholdClick: () => void showHouseholdManager(),
        onFamilyCallersClick: () => void showFamilyIdentities(),
        onConversationMemoryClick: () => void showConversationMemory(),
        onWellbeingClick: () => void showWellbeingDashboard(),
        onLifeContextClick: () =>
          void import('./services/life-context-updates.service.js').then((m) =>
            m.openLifeContextDashboard()
          ),
        onTeamInsightsClick: () => void import('./app/ferni-eq-boot.js').then((m) => m.toggleTeamInsights()),
        onSupportFerniClick: () => void openSupportFerni(),
        onPersonalizeClick: () => void openPersonalize(),
        onYourStoryClick: () => void loadPanelMethods().then((m) => m.showYourStoryDashboard()),
        onActivityClick: () => void import('./ui/activity.ui.js').then((m) => { m.initActivityUI(); m.showActivity(); }),
        onYourYearClick: () => {
          openYourYear().catch((err) => log.error({ error: String(err) }, 'YourYear error'));
        },
        onFutureInsightsClick: () => void openFutureInsights(),
        onDeepInsightsClick: () => {
          import('./ui/semantic-intelligence-panel.ui.js').then(
            ({ showSemanticIntelligencePanel }) => {
              showSemanticIntelligencePanel();
            }
          );
        },
        onShareFerniClick: () => void openReferral(),
        onAccentSettingsClick: () => void import('./ui/accent-settings.ui.js').then((m) => m.default.open()),
        onWearableSettingsClick: () => void showWearableSettings(),
        onLinkedInClick: LINKEDIN_ENABLED ? () => void showLinkedInSettings() : undefined,
        onVibeControllerClick: () => void showVibeController(),
        onSmartHomeClick: () => void showSmartHomeSettings(),
        onOuraClick: () => void showOuraSettings(),
        onAppleHealthClick: () => void showAppleHealthSettings(),
        onVideoSettingsClick: () => void showVideoSettings(),
        onGroupCoachingClick: () => void showGroupCoaching(),
        onMarketplaceAdminClick: () => {
          const adminId = localStorage.getItem('ferni_admin_id');
          if (adminId) {
            void openMarketplaceAdmin({ id: adminId, name: t('menu.sections.admin') });
          }
        },
        onCreativeYouClick: () => {
          const userId = appState.get('deviceId') || 'anonymous';
          void openCreativeYouDashboard(userId);
        },
        onDiscoverAgentsClick: () => void openMarketplace(),
        onJournalClick: () => void openChronicle(),
        onHubClick: () => {
          void import('./ui/ferni-hub.ui.js').then(({ show }) => {
            void show();
          });
        },
        onWhatIDoForYouClick: () => {
          void import('./ui/ferni-care/index.js').then(({ showFerniCareDashboard }) => {
            showFerniCareDashboard();
          });
        },
        onConnectionsClick: () =>
          void Promise.all([
            import('./ui/integrations-settings.ui.js'),
            import('./app/integrations-callbacks.js'),
          ]).then(([ui, cb]) => {
            ui.getIntegrationsSettingsUI().initialize();
            ui.getIntegrationsSettingsUI().setCallbacks(cb.createIntegrationsCallbacks());
            void ui.showIntegrationsSettings();
          }),
        onContactsClick: () => void openYourPeople(),
        onGiftsClick: () => void openYourPeople(),
        onTogetherSessionsClick: () => void showGroupCoaching(),
        onAllConnectionsClick: () => void import('./ui/everything-connected.js').then((m) => m.openEverythingConnected()),
        onMemoryLaneClick: () => void openMemoryLane(),
        onPatternInsightsClick: () => {
          void showPatternInsights(document.getElementById('main-content') ?? document.body);
        },
        onConversationInsightsClick: async () => {
          const { openFeedbackInsightsPanel } = await import('./ui/feedback-insights-panel.ui.js');
          const userId = appState.get('firebaseUid');
          if (userId) {
            void openFeedbackInsightsPanel(userId);
          }
        },
        onKnowledgeQuizClick: () => void openKnowledgeQuiz(),
        onGrowthJournalClick: () => void openGrowthJournal(),
      });
    });

    // 🔔 Push Notifications
    this.safeInit('NotificationSettingsUI', async () => {
      const [{ initNotificationSettingsUI }] = await Promise.all([
        import('./ui/notification-settings.ui.js'),
        ensurePanelTranslations(),
      ]);
      await initNotificationSettingsUI();
    });
    this.safeInit('PushNotifications', () => void initPushNotifications().then(watchPushOwnership));

    // 📬 Listen for push notification navigation events
    this.addTrackedListener(window, 'ferni:open-engagement', () => {
      void Promise.all([import('./ui/insights-view.ui.js'), ensurePanelTranslations()]).then(
        ([m]) => m.getInsightsView().show()
      );
    });
    // Panels menu-visibility can hide: each listener asks it first, so a hidden panel opens from no path
    bindPanelOpeners((name, listener) => this.addTrackedListener(window, name, listener), {
      'ferni:open-patterns': () =>
        void showPatternInsights(document.getElementById('main-content') ?? document.body),
      'ferni:open-quiz': () => void openKnowledgeQuiz(),
      'ferni:open-music': () => void openMusicDashboard(),
      'ferni:open-household': () => void showHouseholdManager(),
      'ferni:open-voice-id': () => void showVoiceEnrollmentModal(),
      'ferni:open-predictions': () => this.openPredictionsPanel(),
      'ferni:open-marketplace': () => void openMarketplace(),
    });

    // 🎤 Voice-Activated Navigation - Handle panel open events from voice commands
    this.addTrackedListener(window, 'ferni:open-your-story', () => {
      void loadPanelMethods().then((m) => m.showYourStoryDashboard());
    });
    this.addTrackedListener(window, 'ferni:open-memory-lane', () => {
      void openMemoryLane();
    });
    this.addTrackedListener(window, 'ferni:open-history', () => {
      void loadPanelMethods().then((m) => m.showConversationHistory());
    });
    this.addTrackedListener(window, 'ferni:open-calendar', () => void openCalendarView());
    this.addTrackedListener(window, 'ferni:open-contacts', () => {
      void openYourPeople();
    });
    this.addTrackedListener(window, 'ferni:open-journal', () => {
      void openChronicle();
    });
    this.addTrackedListener(window, 'ferni:open-year-with-ferni', () => {
      Promise.all([import('./ui/your-year-with-ferni.ui.js'), ensurePanelTranslations()])
        .then(([{ openYourYearWithFerni }]) => openYourYearWithFerni())
        .catch((err) => {
          log.error({ error: String(err) }, 'Failed to open Your Year with Ferni');
        });
    });
    this.addTrackedListener(window, 'ferni:open-settings', () => {
      void Promise.all([import('./ui/settings-menu.ui.js'), ensurePanelTranslations()]).then(
        ([m]) => m.getSettingsMenuUI().show()
      );
    });
    this.addTrackedListener(window, 'ferni:open-practices', () => {
      void openSanctuary();
    });
    this.addTrackedListener(window, 'ferni:open-notifications', () => {
      void openNotificationSettings();
    });
    this.addTrackedListener(window, 'ferni:close-panel', () => {
      // Close any open modal by dispatching escape key event
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    // Hub Talk/persona buttons, Chronicle voice switch, outreach cards: start a call like Connect
    const startConversation = createConversationStarter({
      connect: () => this.connect(),
      selectPersona: (id) => this.selectPersona(id),
    });
    for (const name of START_CONVERSATION_EVENTS.window) {
      this.addTrackedListener(window, name, startConversation);
    }
    for (const name of START_CONVERSATION_EVENTS.document) {
      this.addTrackedListener(document, name, startConversation);
    }

    // A notification that opened a fresh window lands on /?panel=<name>
    setTimeout(openPanelFromUrl, 500);

    // 🔄 Persona Switch - connects dispatched events to actual handoff
    // Multiple UI components dispatch this event (team-unlock-celebration, command-palette, etc.)
    // but it wasn't triggering the voice agent handoff - this fixes that!
    this.addTrackedListener(window, 'ferni:switch-persona', ((e: CustomEvent) => {
      const personaId = e.detail?.personaId || e.detail?.persona;
      if (personaId) {
        log.info({ personaId }, '🔄 ferni:switch-persona event received, triggering selectPersona');
        this.selectPersona(personaId as PersonaId);
      }
    }) as EventListener);

    // 🌱 Handle garden payment result routes (Stripe redirects here)
    const gardenPathname = window.location.pathname;
    if (gardenPathname === '/garden/success') {
      // Show thank you message for successful payment
      // Wait a moment for UI to initialize
      setTimeout(() => {
        announceMonthlyGiftPaid();
        void showFerniFundThankYou({ conversationsSponsored: 1, message: t('app.gardenThankYou') });
        // Clean up the URL without reload
        window.history.replaceState({}, '', '/');
      }, 500);
    } else if (gardenPathname === '/garden/cancel') {
      // Payment was cancelled - just redirect to home
      window.history.replaceState({}, '', '/');
    }

    // 🌱 Handle ?garden=true query param from landing page CTA
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('garden') === 'true') {
      // Wait for UI to initialize, then open Ferni Fund modal
      setTimeout(() => {
        const userId = appState.get('deviceId');
        if (userId) {
          void openFerniFund(userId);
        }
        // Clean up the URL without reload
        window.history.replaceState({}, '', window.location.pathname);
      }, 800);
    }

    // 📅 Handle Calendar OAuth callback
    const calendarStatus = urlParams.get('calendar');
    const calendarResult = urlParams.get('status');
    const calendarError = urlParams.get('calendar_error');
    if (calendarStatus && calendarResult === 'connected') {
      setTimeout(() => {
        const providerKeys: Record<string, string> = {
          google: 'accessibility.googleCalendar',
          apple: 'accessibility.appleCalendar',
          outlook: 'app.outlookCalendar',
        };
        const integration = t(providerKeys[calendarStatus] ?? 'accessibility.calendar');
        toast.success(t('toasts.integrationNowConnected', { integration }));
        // Clean up the URL without reload
        window.history.replaceState({}, '', window.location.pathname);
      }, 500);
    } else if (calendarError) {
      setTimeout(() => {
        toast.error(t('app.calendarConnectFailed'));
        // Clean up the URL without reload
        window.history.replaceState({}, '', window.location.pathname);
      }, 500);
    }

    // 💼 LinkedIn and wearable OAuth returns (lazy-loaded only when URL has query params)
    if (window.location.search) {
      void import('./app/oauth-return.js').then((m) => m.handleOAuthReturns());
    }

    // 📊 Dev Panel modal event listeners
    this.addTrackedListener(window, 'ferni:open-analytics', () => {
      void loadPanelMethods().then((m) => m.showAnalyticsDashboard());
    });
    this.addTrackedListener(window, 'ferni:open-insights', () => {
      void loadPanelMethods().then((m) => m.showCognitiveInsights());
    });
    this.addTrackedListener(window, 'ferni:start-tour', () => {
      void import('./ui/onboarding.ui.js').then((m) => { m.initOnboardingUI(); m.getOnboardingUI().start(); });
    });
    this.addTrackedListener(window, 'ferni:open-daily-practice', () => {
      void import('./ui/insights-view.ui.js').then((m) => m.getInsightsView().show());
    });
    this.addTrackedListener(window, 'ferni:open-sanctuary', () => {
      void openSanctuary();
    });
    this.addTrackedListener(window, 'ferni:start-practice', async (e: Event) => {
      const customEvent = e as CustomEvent<{
        practiceId: string;
        prompt: string;
        practice: { id: string; name: string };
      }>;
      const { practice, prompt } = customEvent.detail;
      log.info('Practice started from Sanctuary', { id: practice.id, name: practice.name });

      const roomState = connectionService.getRoomState();
      const room = connectionService.getRoom();

      if (!roomState.isConnected || !room?.localParticipant) {
        messageUI.show(t('app.connectFirstForPractice'), 'info', 3000);
        return;
      }

      const message = JSON.stringify({
        type: 'practice_start_request',
        commandId: practice.id,
        commandName: practice.name,
        prompt,
        timestamp: Date.now(),
      });

      try {
        await room.localParticipant.publishData(new TextEncoder().encode(message), {
          reliable: true,
        });
        messageUI.show(t('app.startingPractice', { name: practice.name }), 'success', 2500);
      } catch (err) {
        log.error('Failed to start practice from Sanctuary', err);
        messageUI.show(t('app.practiceStartFailed'), 'error', 4000);
      }
    });

    // 📱 Mobile Bottom Sheet - Quick action event handlers
    this.addTrackedListener(window, 'ferni:open-team', () => {
      void import('./ui/team-intro.ui.js').then((m) => { m.initTeamIntro(); void m.showTeamIntro(); });
    });
    this.addTrackedListener(window, 'ferni:open-people', () => {
      void openYourPeople();
    });

    // 🌱 Garden Widget - Plant seed flow integration
    this.addTrackedListener(window, 'ferni:open-plant-seed', ((e: CustomEvent) => {
      const detail = e.detail as { type: 'one-time' | 'monthly' } | undefined;
      const userId = appState.get('deviceId');
      if (userId) {
        // Open Ferni Fund modal - user can choose contribution type
        log.debug('Plant seed requested', { type: detail?.type });
        void openFerniFund(userId);
      }
    }) as EventListener);

    // 💬 Live transcript (live-transcription.service) and dev panel injection
    this.addTrackedListener(window, 'ferni:transcript', ((e: CustomEvent) => {
      const { type, text, isFinal } = e.detail as { type: string; text: string; isFinal?: boolean };
      // transcriptUI.show() handles both user and agent messages
      // User messages are interim until the final one; agent text defaults to final
      if (type === 'user') {
        transcriptUI.show(text, isFinal ?? false);
      } else if (type === 'agent') {
        transcriptUI.show(text, isFinal ?? true);
      }
    }) as EventListener);

    // 📶 Dev Panel connection quality simulation
    this.addTrackedListener(window, 'ferni:connection-quality', ((e: CustomEvent) => {
      const { quality } = e.detail;
      // Map dev panel values to ConnectionQuality type
      const qualityMap: Record<string, 'excellent' | 'good' | 'fair' | 'poor' | 'disconnected'> = {
        excellent: 'excellent',
        good: 'good',
        poor: 'poor',
        offline: 'disconnected', // Map 'offline' to 'disconnected'
      };
      const mappedQuality = qualityMap[quality] ?? 'good';
      void import('./ui/connection-quality.ui.js').then((cq) => {
        connectionQualityCache = cq;
        cq.connectionQualityUI.setQuality(mappedQuality);
        cq.connectionQualityUI.show();
      });
    }) as EventListener);

    // 🎊 Dev Panel streak milestone simulation
    this.addTrackedListener(window, 'ferni:streak-milestone', ((e: CustomEvent) => {
      const { days, intensity } = e.detail;
      void import('./ui/notifications.ui.js').then((m) => m.showStreakMilestone(t('app.dailyCheckIn'), days, 'ferni'));
      if (intensity === 'large' || intensity === 'epic') {
        void import('./ui/streak-celebrations.ui.js').then((m) => m.celebrateStreak(days, 'ferni'));
      }
    }) as EventListener);

    // 📊 Load engagement data (API first, demo fallback in dev)
    void this.loadEngagementData();

    // 🔊 Check for voice profile re-enrollment needs
    void this.checkVoiceReEnrollment();

    // 💚 Connection Heart - Listen for connect requests
    this.addTrackedListener(window, 'ferni:request-connect', () => {
      if (appState.get('connection') === 'disconnected') {
        void this.connect();
      }
    });

    // ⌨️ Keyboard Shortcuts - Global hotkeys for power users
    this.addTrackedListener(window, 'ferni:toggle-mute', () => {
      if (appState.get('connection') === 'connected') {
        this.toggleMute();
      }
    });

    this.addTrackedListener(window, 'ferni:reconnect', () => {
      const connectionState = appState.get('connection');
      if (connectionState === 'disconnected' || connectionState === 'error') void this.connect();
    });

    this.addTrackedListener(window, 'ferni:toggle-call', () => {
      const connectionState = appState.get('connection');
      if (connectionState === 'connected') {
        void this.disconnect();
      } else if (connectionState === 'disconnected' || connectionState === 'error') {
        void this.connect();
      }
    });

    this.addTrackedListener(window, 'ferni:escape', () => {
      // First check if any modal is open (they have their own escape handlers)
      const openModal = document.querySelector('[role="dialog"][aria-modal="true"]');
      if (openModal) {
        // Let the modal handle escape itself
        return;
      }
      // If connected and no modal, end the call
      if (appState.get('connection') === 'connected') {
        void this.disconnect();
      }
    });

    // 🌅 Conversation End - Auto-disconnect after agent says goodbye
    this.addTrackedListener(window, 'ferni:conversation-end-disconnect', (e) => {
      if (appState.get('connection') === 'connected') {
        const detail = (e as CustomEvent<{ agentInitiated?: boolean; exitType?: string }>).detail;

        // 📞 Agent-initiated disconnect - show tactile button press
        if (detail?.agentInitiated) {
          log.info('🛑 Agent-initiated disconnect', { exitType: detail.exitType });
          controlsUI.showAgentHangupState();
        }

        void this.disconnect();
      }
    });

    // Show personalized greeting and track visit
    this.showWelcome();

    // Keyboard shortcuts with app callbacks (disabled for now)
    // initKeyboardUI({
    //   onConnect: () => { void this.connect(); },
    //   onDisconnect: () => { void this.disconnect(); },
    //   onSelectPersona: (personaId: PersonaId) => { this.selectPersona(personaId); },
    // });

    // Gesture support for mobile with swipe navigation (deferred off first paint)
    this.deferredInit('GesturesUI', 200, async () => {
      const g = await import('./ui/gestures.ui.js');
      gesturesCache = g;
      g.initGesturesUI({
        onSwipeLeft: () => {
          const next = g.gesturesUI.getNextPersona();
          if (!next) return; // No other unlocked persona to swipe to
          this.selectPersona(next);
          soundUI.play('switch');
        },
        onSwipeRight: () => {
          const prev = g.gesturesUI.getPreviousPersona();
          if (!prev) return;
          this.selectPersona(prev);
          soundUI.play('switch');
        },
        onLongPress: (_element) => {},
        onPullDown: () => {
          log.debug('Pull-to-refresh triggered');
          messageUI.show(t('toasts.refreshing'), 'info');
          void relationshipStageService
            .loadFromBackend()
            .then((synced) => messageUI.show(synced ? t('app.syncedWithCloud') : t('app.upToDate'), 'success'))
            .catch(() => messageUI.show(t('app.syncFailed'), 'info'));
        },
        onMenuClose: () => {
          void import('./ui/settings-menu.ui.js').then((m) => m.getSettingsMenuUI()?.hide());
        },
      });
      this.deferredDisposers.push(() => g.gesturesUI.dispose());
    });

    // Marketplace button - opens agent marketplace modal
    const marketplaceBtn = document.getElementById('marketplaceBtn');
    if (marketplaceBtn) {
      this.addTrackedListener(marketplaceBtn, 'click', ((e: MouseEvent) => {
        e.stopPropagation(); // Prevent team roster from handling this
        void openMarketplace();
      }) as EventListener);
    }
  }

  /**
   * Select a persona (for keyboard shortcuts and gestures).
   * Now with character-quality transition animations!
   */
  selectPersona(personaId: PersonaId): void {
    const currentPersona = appState.get('selectedPersona');
    const persona = getPersona(personaId);

    void import('./app/narrative-boot.js').then((m) =>
      m.animatePersonaTransition(currentPersona.id, personaId)
    );

    setSelectedPersona(personaId);
    applyPersonaTheme(personaId);

    coachUI.updatePersona(persona);
    waveformUI.setPersona(personaId);
    teamUI.setActive(personaId);
    gesturesCache?.gesturesUI.setCurrentPersona(personaId);
    statsCache?.statsUI.setPersona(persona.name);
    thinkingUI.setPersona(personaId);
    avatarFeedback.setPersona(personaId);
    void import('./ui/sanctuary.ui.js').then((m) => m.getSanctuaryUI().setPersonaId(personaId));

    // Play sound
    soundUI.play('switch');

    // If connected, request handoff
    if (appState.get('connection') === 'connected') {
      this.requestHandoff(personaId);
    }
  }

  /**
   * Show personalized welcome message and track engagement.
   * FIRST CONVERSATION IS ONBOARDING - keep it simple for new users.
   */
  private showWelcome(): void {
    // Record visit
    greetingUI.recordVisit();

    // Get personalized greeting - but only show for returning users
    // First-time users get a clean, simple experience
    if (modalCoordinator.hasMinimumConversations(1)) {
      const greeting = greetingUI.getGreeting();
      messageUI.setHelper(greeting);

      void import('./app/ferni-eq-boot.js').then((m) => {
        m.handleMomentTrigger('recognition');
      });

      const streakMilestone = greetingUI.checkStreakMilestone();
      if (streakMilestone) {
        setTimeout(() => {
          const message = greetingUI.getMilestoneMessage('streak', streakMilestone);
          messageUI.show(message, 'success', 4000);
          celebrationsUI.warmthGlow({ intensity: 'warm' });
          soundUI.play('success');
        }, 2000);
      }
    }

    // 🆕 Auto-start onboarding for returning users only (gated in onboarding.ui.ts)
    setTimeout(() => {
      void import('./ui/onboarding.ui.js').then((m) => m.startOnboardingIfNeeded());
    }, 1500);
  }

  private async loadEngagementData(): Promise<void> {
    const userId = localStorage.getItem('ferni_user_id');

    if (userId) {
      try {
        const data = await engagementService.fetchEngagementData(userId);
        if (data && (data.ritualStreaks.length > 0 || data.weatherHistory.length > 0)) {
          log.info('Loaded engagement data from API', {
            streaks: data.ritualStreaks.length,
            weather: data.weatherHistory.length,
          });
          void import('./ui/engagement.ui.js').then((m) => m.getEngagementUI().update(data));

          // Update badges from real data
          const dueCount = data.ritualStreaks.filter((s) => s.dueToday).length;
          engagementTriggerUI.updateBadges({ ritualsdue: dueCount });

          disableDemoData();
          return;
        }
      } catch (err) {
        log.warn('Failed to load engagement data from API', err);
      }
    }

    // Fall back to demo data in development only
    if (shouldUseDemoData()) {
      log.debug('No API data available - loading demo data (development mode)');
      enableDemoData();

      const demoData = getDemoEngagementData();
      void import('./ui/engagement.ui.js').then((m) => m.getEngagementUI().update(demoData));

      const dueCount = demoData.ritualStreaks.filter((s) => s.dueToday).length;
      engagementTriggerUI.updateBadges({ ritualsdue: dueCount });

      const demoPredictions = getDemoPredictions();
      const pendingCount = demoPredictions.filter((p) => p.status === 'pending').length;
      engagementTriggerUI.updateBadges({ predictionsReady: pendingCount });

      if (import.meta.env.DEV) {
        void import('./ui/predictions.ui.js').then((m) =>
          m.getPredictionsUI().update({
            predictions: demoPredictions,
            accuracy: 78,
            totalResolved: demoPredictions.filter((p) => p.status === 'resolved').length,
            currentStreak: 4,
          })
        );
      }
    } else {
      log.info('No engagement data available - showing empty state');
      disableDemoData();
    }
  }

  /**
   * A voice print that can't verify anyone gets a one-time card offering a fresh
   * one; otherwise a low-quality print gets a toast. Both wait 5 s after load.
   */
  private async checkVoiceReEnrollment(): Promise<void> {
    // Recognizing You is hidden (config/menu-visibility.ts): a card or toast about it would lead nowhere
    if (!isPanelVisible('voice-id')) return;
    if (!import.meta.env.DEV) return;
    try {
      const [{ getVoiceAuthService }, { offerVoiceReenroll, shouldOfferVoiceReenroll }] =
        await Promise.all([
          import('./services/voice-auth.service.js'),
          import('./ui/voice-reenroll-card.ui.js'),
        ]);
      const voiceAuth = getVoiceAuthService();
      const profile = await voiceAuth.getProfile();
      if (shouldOfferVoiceReenroll(profile)) {
        setTimeout(() => offerVoiceReenroll(profile, () => void showVoiceEnrollmentModal()), 5000);
        return;
      }
      const result = await voiceAuth.checkReEnrollmentNeeded();
      if (result.needed && result.message) {
        setTimeout(() => {
          if (result.severity === 'high') {
            toast.warning(t('app.voiceProfileNeedsRefresh'));
          } else {
            toast.info(t('app.voiceProfileCouldBeSharper'));
          }
        }, 5000);
      }
    } catch (error) {
      log.debug('Voice re-enrollment check skipped:', error);
    }
  }

  /**
   * Show streak badge.
   * @deprecated DISABLED: Streak now consolidated into Connection Heart indicator.
   * The heart shows a fire badge (top-left) with streak count.
   * Journey modal shows full stats when user taps the heart.
   */
  private showStreakBadge(_streak: number): void {
    // DISABLED - streak now shown in Connection Heart
    // The connection heart shows both streak and milestones
    // return;
    // Legacy code kept for reference:
    // Check if badge already exists
    // if (document.getElementById('streakBadge')) return;
    // const badge = document.createElement('div');
    // badge.id = 'streakBadge';
    // badge.className = 'streak-badge';
    // badge.innerHTML = `
    //   <span class="streak-count">${streak}</span>
    //   <span class="streak-label">day streak</span>
    // `;
    // document.body.appendChild(badge);
    // setTimeout(() => badge.classList.add('visible'), 1000);
  }

  /**
   * Open the subscription management modal.
   * Handles both Stripe and Apple subscriptions with appropriate actions:
   * - Stripe: Opens billing portal for payment/cancellation
   * - Apple: Shows instructions (must cancel through iOS Settings)
   */
  private async openBillingPortal(): Promise<void> {
    const deviceId = appState.get('deviceId');
    if (!deviceId) {
      toast.error(t('app.connectFirstToManage'));
      return;
    }

    // Open the unified subscription management modal
    await openManageSubscription(deviceId, {
      onUpgrade: () => void import('./app/subscription-boot.js').then((m) => m.showUpgradeModal()),
      onClose: () => log.debug('Subscription management closed'),
    });
  }

  /**
   * Record conversation usage for subscription tracking.
   * Called after each conversation ends.
   */
  private async recordConversationUsage(sessionStart: number | null): Promise<void> {
    // Server contract: { durationMinutes } for the Bearer-token user (subscription-routes)
    const body = buildConversationUsageBody(sessionStart);
    if (!body) return;

    // 🤝 Process any pending referral on first/early conversation
    // This ensures referrer gets credit after new user completes a meaningful conversation
    const convCount = modalCoordinator.getConversationCount();
    if (convCount <= 2) {
      const referralResult = await processPendingReferral();
      if (referralResult.processed) {
        log.info({ bonus: referralResult.bonusAwarded }, 'Referral bonus applied');
        // Show toast after a short delay so it doesn't conflict with conversation end UI
        setTimeout(() => {
          toast.success(tp('app.referralBonus', referralResult.bonusAwarded ?? 0));
        }, 1500);
      }
    }

    try {
      const response = await fetch('/usage/conversation', {
        method: 'POST',
        headers: await getApiHeadersAsync(), // not under /api/, so the fetch hook adds no token
        body: JSON.stringify(body),
      });

      if (response.ok) {
        log.debug('Conversation usage recorded', { minutes: body.durationMinutes });
        // Refresh subscription badge to show updated count
        void import('./app/subscription-boot.js').then((m) => m.subscriptionBadgeUI.refresh());
      } else {
        log.warn('Conversation usage not recorded', { status: response.status });
      }
    } catch (error) {
      // Don't interrupt the user for tracking, but don't hide it either
      log.warn('Failed to record conversation usage:', error);
    }
  }

  /**
   * Check subscription status before connecting.
   *
   * Philosophy: "Limits feel like natural breaks, not walls." Without a paywall
   * (services/paywall.service.ts) every call is allowed and nothing counts down.
   */
  private async checkSubscriptionBeforeConnect(): Promise<ConnectGate> {
    try {
      const sub = await import('./app/subscription-boot.js');
      const gate = connectGate(await sub.loadStatus(), t('app.monthlyLimitReached'));
      if (gate.limitMessage) {
        const nextMonth = new Date();
        nextMonth.setMonth(nextMonth.getMonth() + 1, 1);
        sub.showLimitReachedModal(gate.limitMessage, nextMonth.toISOString());
      }
      return gate;
    } catch (error) {
      log.warn('Could not check subscription status:', error);
      return { allowed: true, approaching: false, remaining: null };
    }
  }

  /**
   * Check microphone permission and show helpful message if denied.
   */
  private checkMicrophoneStatus(): void {
    try {
      // Check if we have an audio track enabled
      const room = connectionService.getRoom();
      const localParticipant = room?.localParticipant;

      if (localParticipant) {
        const audioTracks = localParticipant.getTrackPublications() as Array<{
          kind?: string;
          track?: unknown;
        }>;
        const hasAudio = audioTracks.some((pub) => pub.kind === 'audio' && pub.track);

        if (!hasAudio) {
          // Mic permission was likely denied - show subtle prompt
          setTimeout(() => {
            messageUI.show(t('app.enableMicPrompt'), 'info', 4000);
          }, 3000);
        }
      }
    } catch {
      // Ignore errors in permission check
    }
  }

  /**
   * Request handoff to a different persona while connected.
   * FIX BUG: Now routes through handoffService for proper rate limiting,
   * validation, retry logic, and state management.
   */
  private requestHandoff(targetPersonaId: PersonaId): void {
    // Use handoffService for proper rate limiting, validation, and retry logic
    void handoffService.sendHandoffRequest(targetPersonaId, {
      onFailure: (error) => {
        log.error('Handoff request failed:', error);
        // Don't show toast here - handoffService already handles feedback
      },
    });
  }

  /**
   * Set up callbacks for service events.
   */
  private setupServiceCallbacks(): void {
    // Connection service callbacks
    const liveCall = {
      endCall: () => this.performStandardDisconnect(),
      connect: () => this.connect(),
    };
    connectionService.setCallbacks({
      onStateChange: (state) => {
        this.callOrchestrator.onConnectionState(state);
        // Update presence and waveform based on connection state
        if (state === 'connecting') {
          waveformUI.setThinking(true);
          // 🚀 Ferni EQ: Dispatch thinking state
          dispatchThinking(true);
        } else if (state === 'connected') {
          thinkingUI.hide();
          waveformUI.setThinking(false);
          // 🚀 Ferni EQ: Dispatch thinking state
          dispatchThinking(false);
        } else if (state === 'disconnected') {
          presenceUI.setConnected(false);
          connectionQualityCache?.connectionQualityUI.hide();
          waveformUI.stop();
        }
      },

      onAgentConnected: () => {
        const persona = appState.get('activePersona');
        const isFirstConnection = !localStorage.getItem('voiceai_has_connected');
        if (isFirstConnection) {
          localStorage.setItem('voiceai_has_connected', 'true');
        }
        // Single-writer arrival via call-machine + conductor (latched once per attempt).
        if (this.callOrchestrator.onAgentConnected(persona.id, connectionService.getRoom())) return;

        // Legacy fallback when the conductor has fallen back after repeated adapter errors
        presenceUI.bounce();
        soundUI.play('enter', 'arrival');
        ferniExpressions.heldPose('happy', 400);
        void import('./app/narrative-boot.js').then((nb) => {
          nb.updateNarrativeContext({
            personaId: persona.id as
              | 'ferni'
              | 'jack'
              | 'peter'
              | 'alex'
              | 'maya'
              | 'jordan'
              | 'nayan',
            totalConversations: isFirstConnection ? 0 : 1,
          });
          void nb.playBeat(isFirstConnection ? 'first_launch' : 'connected');
        });

        // 🎭 Dispatch ferni:connected for Ritual Engine and other listeners
        document.dispatchEvent(new CustomEvent('ferni:connected'));
      },

      onAgentDisconnected: () => {
        if (wrapUpOwnsAgentLeaving()) return presenceUI.setSpeaking(false); // the goodbye or the reconnect prompt
        presenceUI.setSpeaking(false);
        if (this.callOrchestrator.onAgentDisconnected()) return;

        messageUI.show(t('app.seeYouNextTime'), 'info', 2000);
        ferniExpressions.setExpression('empathetic', 400, 2000);
        document.dispatchEvent(new CustomEvent('ferni:disconnected'));
      },

      onDataMessage: (message: DataMessage) => {
        this.callOrchestrator.onDataMessage(message);
        if (dataHandlersCache) {
          dataHandlersCache.handleDataMessage(message);
        } else {
          void loadDataHandlers().then((m) => m.handleDataMessage(message));
        }
        statsCache?.statsUI.incrementMessages();
      },

      onAudioTrack: (audioElement, _participantId, mediaStreamTrack) => {
        // Enable audio visualization using the MediaStreamTrack (works better for WebRTC)
        // Falls back to audio element if track not available
        log.info('🎙️ onAudioTrack called - attaching visualization', {
          hasMediaStreamTrack: !!mediaStreamTrack,
          trackId: mediaStreamTrack?.id,
          trackReadyState: mediaStreamTrack?.readyState,
        });
        void this.attachAudioVisualization(audioElement, mediaStreamTrack);
        // Avatar and waveform follow lk.agent.state (turn-driver); this only acts under its kill switch
        trackTurnFallback('agent-audio');

        // 🎚️ Duck music when agent is speaking
        dataHandlersCache?.getMusicAudioController().duckForAgent();

        // 🚀 Ferni EQ: Dispatch agent speech start
        dispatchAgentSpeechStart();
      },

      onAudioTrackEnd: (_participantId) => {
        trackTurnFallback('agent-audio-end'); // avatar + waveform, only under the turn-driver kill switch

        // 🎚️ Unduck music when agent stops speaking
        dataHandlersCache?.getMusicAudioController().unduckForAgent();

        // 🚀 Ferni EQ: Dispatch agent speech end
        dispatchAgentSpeechEnd();
      },

      // 🎚️ Music track detected - attach for ducking control
      // NOTE: Now Playing UI is shown by handleMusic() when music_state message arrives,
      // NOT here. This callback ONLY handles Web Audio attachment for ducking.
      onMusicTrack: (audioElement, trackId) => {
        log.info('🎚️ Music track detected - attaching Web Audio for ducking', { trackId });

        const isExpectingMusic = connectionService.isExpectingMusic();

        // 🎚️ Attach ducking control AND start visualization
        void (async () => {
          try {
            const { getMusicAudioController } = await loadDataHandlers();
            const controller = getMusicAudioController();
            await controller.initialize();
            await controller.attachMusicTrack(audioElement, trackId);

            // 🎚️ DIAGNOSTIC: Log ducking readiness after attachment
            const diagnostics = controller.getDuckingDiagnostics();
            if (diagnostics.hasTrack && diagnostics.hasGainNode) {
              log.info('🎚️ ✅ Music ducking READY', { trackId, ...diagnostics });
            } else {
              log.error('🎚️ ❌ Music ducking FAILED - track attachment did not succeed', {
                trackId,
                ...diagnostics,
                hint: 'Ducking will NOT work! Check for Web Audio API errors.',
              });
            }

            // 🎵 Start visualization loop to drive waveform with actual music audio
            // This makes the waveform respond to real music levels instead of canned animation
            if (isExpectingMusic) {
              controller.startVisualization((volume) => {
                // Route music volume to waveform for reactive visualization
                waveformUI.setVolume(volume);
              });
              log.info('🎵 Music visualization started', { trackId });
            }
          } catch (err) {
            log.error(
              '🎚️ ❌ Failed to attach music track for ducking - DUCKING WILL NOT WORK',
              err
            );
          }
        })();
      },

      // 🎚️ Music track ended - hide Now Playing UI
      onMusicTrackEnd: (trackId) => {
        log.info('🎚️ Music track ended', { trackId });

        // 🎵 Stop music visualization loop
        dataHandlersCache?.getMusicAudioController().stopVisualization();

        // Controller handles cleanup automatically via the returned cleanup function

        // 🎵 Hide Now Playing UI when music track ends
        void (async () => {
          try {
            const { stopNowPlaying } = await loadDataHandlers();
            log.info('🎵 Hiding Now Playing UI - music track ended');
            stopNowPlaying();
            waveformUI.setMusicPlaying(false);
            avatarFeedback.stopDancing();
            expressiveEyes.stopDancing();
          } catch (err) {
            log.warn('Failed to hide Now Playing UI on track end', err);
          }
        })();
      },

      onLocalMicActive: (isActive) => {
        trackTurnFallback(isActive ? 'mic-on' : 'mic-off'); // avatar + waveform, under the kill switch only

        // 🎚️ Duck/unduck music when user is speaking
        const controller = dataHandlersCache?.getMusicAudioController();
        if (isActive) {
          controller?.duckForUser();
          // 🚀 Ferni EQ: Dispatch user speech start
          dispatchUserSpeechStart();
        } else {
          controller?.unduckForUser();
          // 🚀 Ferni EQ: Dispatch user speech end
          dispatchUserSpeechEnd();
        }
      },

      // connect() reports a failed attempt itself (one classified notice), so this only logs.
      onError: (error) => {
        log.error('Connection error:', error);
      },

      // The call dropped on its own: same cleanup as hang-up, then offer to reconnect.
      // After a planned goodbye (wrap-up on) it's the planned end: the goodbye, no notice.
      onUnexpectedDisconnect: (reason) => {
        if (afterConversationEnd()) return void this.disconnect();
        log.warn('Call dropped unexpectedly', { reason });
        noteCallDropped();
        this.callOrchestrator.onCallDropped(reason);
        void this.performStandardDisconnect().then(() =>
          showCallNotice(connectFailure('dropped'), { onRetry: () => void this.connect() })
        );
      },
      // Ferni's side ended with the caller still here (services/agent-drop-watch.ts)
      onAgentLost: () => {
        noteCallDropped();
        showAgentLostPrompt(liveCall);
        this.callOrchestrator.onAgentLost('agent_lost');
      },
      // Ferni is here but none of his audio plays (services/audio-start-watch.ts)
      onAudioNotStarted: () => showAudioNotStartedPrompt(liveCall),
    });

    // Handoff service callbacks

    // When handoff starts - show transitioning state
    // FIX BUG: Store timeout ID for cleanup
    let handoffUITimeout: ReturnType<typeof setTimeout> | null = null;

    handoffService.onHandoffStart((toPersona, fromPersona) => {
      log.debug('onHandoffStart:', { toPersona });
      this.callOrchestrator.onHandoffStart(toPersona, fromPersona);
      waveformUI.setTransitioning(true);
      if (!this.callOrchestrator.isActive()) {
        ferniExpressions.contemplation(1500);
      }
      if (handoffUITimeout) clearTimeout(handoffUITimeout);
      handoffUITimeout = setTimeout(() => {
        log.warn('Safety timeout - forcing handoff UI cleanup');
        waveformUI.setTransitioning(false);
        thinkingUI.hide();
      }, 20000);
    });

    handoffService.onSoftOpenComplete((toPersona, fromPersona) => {
      this.callOrchestrator.onHandoffSoftOpen(toPersona, fromPersona);
    });

    handoffService.onHandoffComplete((toPersona) => {
      log.debug('onHandoffComplete:', { toPersona });
      this.callOrchestrator.onHandoffComplete(toPersona);
      if (handoffUITimeout) {
        clearTimeout(handoffUITimeout);
        handoffUITimeout = null;
      }
      waveformUI.setTransitioning(false);
      if (!this.callOrchestrator.isActive()) {
        ferniExpressions.heldPose('happy', 500);
      }
      thinkingUI.hide();
    });

    handoffService.onHandoffFailed((error, targetPersona, rollbackTo, userMessage) => {
      log.error('onHandoffFailed:', { error, targetPersona, rollbackTo });
      this.callOrchestrator.onHandoffFailed(rollbackTo);
      if (handoffUITimeout) {
        clearTimeout(handoffUITimeout);
        handoffUITimeout = null;
      }
      waveformUI.setTransitioning(false);
      if (rollbackTo) {
        log.info('Restoring UI systems to rollback persona:', rollbackTo);
        waveformUI.setPersona(rollbackTo);
        gesturesCache?.gesturesUI.setCurrentPersona(rollbackTo);
        applyPersonaTheme(rollbackTo);
      }
      thinkingUI.hide();
      if (userMessage) toast.show({ message: userMessage, duration: 6000 });
      else messageUI.show(t('app.handoffFailed'), 'error', 3000);
    });

    handoffService.onHandoffCancelled((targetPersona, reason) => {
      log.info('onHandoffCancelled:', { targetPersona, reason });
      this.callOrchestrator.onHandoffCancelled();
      if (handoffUITimeout) {
        clearTimeout(handoffUITimeout);
        handoffUITimeout = null;
      }
      waveformUI.setTransitioning(false);
      thinkingUI.hide();
    });

    // Main handoff callback (plays sounds, updates UI)
    handoffService.onHandoff((handoff) => {
      log.debug('onHandoff:', { toPersona: handoff.toPersona, fromPersona: handoff.fromPersona });

      // Get the NEW persona directly from the handoff, not from state
      const newPersona = getPersona(handoff.toPersona);
      const enhanced = handoff as { entrancePhrase?: string; isFirstMeeting?: boolean };

      // FIX BUG: Clean up any stuck transition UI state
      // This handles legacy single-message handoffs that don't have separate start/complete
      waveformUI.setTransitioning(false);
      // Also hide thinking indicator in case it's stuck
      thinkingUI.hide();

      // The avatar's entrance is coach.ui's single persona bounce (activePersona
      // subscription). A second 'joy' bounce and a brightness flash here doubled
      // the motion and animated filter, which repaints every frame.

      // Update theme persona colors
      applyPersonaTheme(newPersona.id);

      // Update all UI systems
      waveformUI.setPersona(newPersona.id);
      gesturesCache?.gesturesUI.setCurrentPersona(newPersona.id);
      statsCache?.statsUI.setPersona(newPersona.name);
      void import('./ui/sanctuary.ui.js').then((m) => m.getSanctuaryUI().setPersonaId(newPersona.id));

      if (!this.callOrchestrator.isActive()) {
        soundUI.play('switch');
      }

      // Show entrance phrase or welcome message
      if (enhanced.isFirstMeeting && enhanced.entrancePhrase) {
        messageUI.show(enhanced.entrancePhrase, 'success', 3000);
        celebrationsUI.connectionWarmth();
      } else {
        messageUI.show(t('app.personaBack', { name: newPersona.name }), 'success', 2000);
      }

      // Update waveform colors to match persona
      if (newPersona.colors) {
        waveformUI.setEmotion('neutral', 0.7);
      }
    });

    // Engagement service callbacks
    engagementService.setCallbacks({
      onEngagementUpdate: (data) => {
        void import('./ui/engagement.ui.js').then((m) => m.getEngagementUI().update(data));

        const dueCount = data.ritualStreaks.filter((s) => s.dueToday).length;
        engagementTriggerUI.updateBadges({ ritualsdue: dueCount });

        const atRisk = data.ritualStreaks.some((s) => s.currentStreak >= 3 && s.dueToday);
        if (atRisk) {
          engagementTriggerUI.updateBadges({ streakAtRisk: true });
        }
      },

      onEngagementTrigger: (trigger: EngagementTriggerEvent) => {
        if (dataHandlersCache) {
          dataHandlersCache.handleEngagementTrigger(trigger);
        } else {
          void loadDataHandlers().then((m) => m.handleEngagementTrigger(trigger));
        }
      },

      onPredictionsUpdate: (predictions) => {
        engagementTriggerUI.updateBadges({ predictionsReady: pendingPredictionCount(predictions) });
        if (import.meta.env.DEV) {
          void import('./ui/predictions.ui.js').then((m) =>
            m.getPredictionsUI().update({
              predictions,
              accuracy: engagementService.calculateAccuracy(),
              totalResolved: predictions.filter((p) => p.status === 'resolved').length,
              currentStreak: scoredStreak(predictions),
            })
          );
        }
      },

      onStreakMilestone: (streak) => {
        void import('./ui/streak-celebrations.ui.js').then((sc) => {
          if (sc.isStreakMilestone(streak.count)) {
            sc.celebrateStreak(streak.count, streak.personaId);
            void import('./ui/notifications.ui.js').then((n) =>
              n.showStreakMilestone(streak.ritualName, streak.count, streak.personaId)
            );
          }
        });
        celebrationsUI.warmthGlow({ intensity: streak.count >= 30 ? 'intense' : 'warm' });
        delightService.haptic(streak.count >= 7 ? 'heavy' : 'medium');
        presenceUI.bounce();
        if (import.meta.env.DEV) {
          void import('./services/roadmap.service.js').then((m) =>
            m.roadmapService.checkStreakReward(streak.count).then((result) => {
              if (result.awarded && result.seedsAwarded) {
                const msg = result.message || tp('app.seedsEarned', result.seedsAwarded);
                messageUI.show(msg, 'success', 4000);
              }
            })
          );
        }
      },
    });
  }

  /**
   * Attach audio visualization to an audio element or track.
   * Uses MediaStreamTrack for better WebRTC support, falls back to audio element.
   */
  private async attachAudioVisualization(
    audioElement: HTMLAudioElement,
    mediaStreamTrack?: MediaStreamTrack
  ): Promise<void> {
    log.info('🎚️ attachAudioVisualization called', {
      hasMediaStreamTrack: !!mediaStreamTrack,
      trackId: mediaStreamTrack?.id,
      trackReadyState: mediaStreamTrack?.readyState,
      hadPreviousCleanup: !!this.audioCleanup,
    });

    // Clean up previous
    if (this.audioCleanup) {
      log.debug('🧹 Cleaning up previous audio visualization');
      this.audioCleanup();
    }

    const volumeCallback = (volume: number) => {
      waveformUI.setVolume(volume);
      coachUI.setVolume(volume);
      // 🔊 Bass speaker effect - avatar pulses with voice
      presenceUI.setVoiceVolume(volume);
    };

    // Prefer MediaStreamTrack - works better for WebRTC streams
    if (mediaStreamTrack) {
      log.debug('📡 Using MediaStreamTrack for visualization');
      this.audioCleanup = await audioService.attachVisualization(mediaStreamTrack, volumeCallback);
    } else {
      log.debug('📻 Using audio element for visualization');
      this.audioCleanup = audioService.attachAudioElementVisualization(
        audioElement,
        volumeCallback
      );
    }
    log.info('✅ Audio visualization attached successfully');
  }

  /**
   * Prompt for user name if not set.
   */
  private promptForUserName(): void {
    const currentName = appState.get('userName');
    if (currentName) return;

    // For now, use a default name
    // In production, you'd show a modal or use the name input
    const defaultName = 'User';
    setUserName(defaultName);
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    // Clean up audio
    if (this.audioCleanup) {
      this.audioCleanup();
      this.audioCleanup = null;
    }

    // Dispose services
    audioService.dispose();

    // 🎚️ Clean up music audio controller
    dataHandlersCache?.resetMusicAudioController();

    // Disconnect if connected
    void connectionService.disconnect();

    // Dispose core UI components
    teamUI.dispose();
    messageUI.dispose();
    controlsUI.dispose();
    waveformUI.dispose();
    coachUI.dispose();

    // Dispose premium UI features
    soundUI.dispose();
    presenceUI.dispose();
    import('./ui/command-palette.ui.js')
      .then(({ disposeCommandPalette }) => disposeCommandPalette())
      .catch((error: unknown) => log.debug('Command palette was not loaded', error));
    transcriptUI.dispose();
    thinkingUI.dispose();
    avatarFeedback.dispose();

    // Dispose every deferred module that actually loaded
    for (const dispose of this.deferredDisposers.splice(0)) {
      try {
        dispose();
      } catch (error: unknown) {
        log.debug('Deferred module dispose skipped', error);
      }
    }
    disposeSpeechEventDispatcher();
    this.callOrchestrator.dispose();
    ferniExpressions.dispose();

    // Dispose ambient experience managers
    circadianManager.dispose();
    warmthManager.dispose();
    personaAura.dispose();
    visualStorytellingService.dispose();

    // FIX: Clean up all tracked event listeners to prevent memory leaks
    for (const { target, event, handler } of this.trackedListeners) {
      target.removeEventListener(event, handler);
    }
    log.debug(`Cleaned up ${this.trackedListeners.length} tracked event listeners`);
    this.trackedListeners = [];

    this.isInitialized = false;
  }
}

// ============================================================================
// SINGLETON EXPORT
// ============================================================================

/**
 * Singleton application instance.
 */
export const app = new VoiceAIApp();

// ============================================================================
// AUTO-INITIALIZE ON DOM READY
// ============================================================================

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      void app.initialize();
    });
  } else {
    // DOM already ready
    void app.initialize();
  }
}
