import { isMenuActionVisible } from '../../config/menu-visibility.js';
import { createLogger } from '../../utils/logger.js';
import { setMenuSwitch } from '../components/menu-switch.js';
import { signOutOfThisBrowser } from '../sign-out.js';
import { soundUI } from '../sound.ui.js';
import { transcriptUI } from '../transcript.ui.js';
import type { SettingsMenuUICallbacks } from './types.js';

const log = createLogger('SettingsMenu');

type ActionHandler = (callbacks: SettingsMenuUICallbacks, hideMenu: () => void) => void;

const ACTION_HANDLERS: Record<string, ActionHandler> = {
  history: (c) => c.onHistoryClick?.(),
  analytics: (c) => c.onAnalyticsClick?.(),
  cognitive: (c) => c.onCognitiveClick?.(),
  ritual: (c) => c.onRitualBuilderClick?.(),
  commands: (c) => c.onCommandsClick?.(),
  predictions: (c) => c.onPredictionTrackerClick?.(),
  export: (c) => c.onExportDataClick?.(),
  help: (c) => c.onOnboardingClick?.(),
  'sign-out': (_c, hideMenu) => {
    hideMenu();
    void signOutOfThisBrowser();
  },
  theme: (c) => c.onThemeToggle?.(),
  notifications: (c) => c.onNotificationSettingsClick?.(),
  'sleep-settings': (c) => c.onSleepSettingsClick?.(),
  'vibe-controller': (c) => c.onVibeControllerClick?.(),
  'smart-home': (c) => c.onSmartHomeClick?.(),
  'oura-settings': (c) => c.onOuraClick?.(),
  'apple-health-settings': (c) => c.onAppleHealthClick?.(),
  'trust-dashboard': (c) => c.onTrustDashboardClick?.(),
  'music-dashboard': (c) => c.onMusicDashboardClick?.(),
  'play-games': (c) => c.onPlayGamesClick?.(),
  'outreach-schedule': (c) => c.onOutreachScheduleClick?.(),
  'contact-settings': (c) => c.onContactSettingsClick?.(),
  'calendar-settings': (c) => c.onCalendarSettingsClick?.(),
  'voice-enrollment': (c) => c.onVoiceEnrollmentClick?.(),
  'voice-id-settings': (c) => c.onVoiceEnrollmentClick?.(),
  subscription: (c) => c.onSubscriptionClick?.(),
  billing: (c) => c.onBillingPortalClick?.(),
  household: (c) => c.onHouseholdClick?.(),
  'household-members': (c) => c.onHouseholdClick?.(),
  'family-callers': (c) => c.onFamilyCallersClick?.(),
  'conversation-memory': (c) => c.onConversationMemoryClick?.(),
  wellbeing: (c) => c.onWellbeingClick?.(),
  'life-context': (c) => c.onLifeContextClick?.(),
  'team-insights': (c) => c.onTeamInsightsClick?.(),
  personalize: (c) => c.onPersonalizeClick?.(),
  'personal-settings': (c) => c.onPersonalizeClick?.(),
  'your-story': (c) => c.onYourStoryClick?.(),
  activity: (c) => {
    log.info('Activity is deprecated - redirecting to Your Story');
    c.onYourStoryClick?.();
  },
  'your-year': (c) => c.onYourYearClick?.(),
  'future-insights': (c) => c.onFutureInsightsClick?.(),
  'deep-insights': (c) => c.onDeepInsightsClick?.(),
  'share-ferni': (c) => c.onShareFerniClick?.(),
  'support-ferni': (c) => c.onSupportFerniClick?.(),
  'accent-settings': (c) => c.onAccentSettingsClick?.(),
  'wearable-settings': (c) => c.onWearableSettingsClick?.(),
  'linkedin-settings': (c) => c.onLinkedInClick?.(),
  'video-call-settings': (c) => c.onVideoSettingsClick?.(),
  'video-settings': (c) => c.onVideoSettingsClick?.(),
  'group-coaching': (c) => c.onGroupCoachingClick?.(),
  'marketplace-admin': (c) => c.onMarketplaceAdminClick?.(),
  'creative-you': (c) => c.onCreativeYouClick?.(),
  'discover-agents': (c) => c.onDiscoverAgentsClick?.(),
  journal: (c) => c.onJournalClick?.(),
  hub: (c) => c.onHubClick?.(),
  'what-i-do-for-you': (c) => c.onWhatIDoForYouClick?.(),
  connections: (c) => c.onConnectionsClick?.(),
  contacts: (c) => c.onContactsClick?.(),
  gifts: (c) => c.onGiftsClick?.(),
  'whats-growing': () => {
    if (import.meta.env.DEV) {
      void import('../roadmap-panel.ui.js').then((m) => m.showRoadmapPanel());
    }
  },
  'together-sessions': (c) => c.onTogetherSessionsClick?.(),
  'all-connections': (c) => c.onAllConnectionsClick?.(),
  'memory-lane': (c) => c.onMemoryLaneClick?.(),
  'pattern-insights': (c) => c.onPatternInsightsClick?.(),
  'conversation-insights': (c) => c.onPatternInsightsClick?.(),
  'knowledge-quiz': (c) => c.onKnowledgeQuizClick?.(),
  'growth-journal': (c) => c.onYourStoryClick?.(),
};

export function dispatchSettingsMenuAction(
  action: string | undefined,
  callbacks: SettingsMenuUICallbacks,
  hideMenu: () => void
): void {
  log.info('handleAction called', { action });
  hideMenu();
  if (!action || !isMenuActionVisible(action)) return;
  ACTION_HANDLERS[action]?.(callbacks, hideMenu);
}

export function handleSettingsMenuToggle(action: string, btnElement: HTMLElement): void {
  switch (action) {
    case 'toggle-transcription': {
      const newState = !transcriptUI.isEnabled();
      transcriptUI.setEnabled(newState);
      setMenuSwitch(btnElement, newState);
      break;
    }
    case 'toggle-sounds': {
      const newState = soundUI.toggleMute();
      setMenuSwitch(btnElement, !newState);
      break;
    }
  }
}
