export interface SettingsMenuItem {
  id: string;
  label: string;
  icon: string;
  badge?: string | number;
  action: () => void;
  section: 'primary' | 'engagement' | 'insights' | 'settings';
}

export interface SettingsMenuUICallbacks {
  onHistoryClick?: () => void;
  onAnalyticsClick?: () => void;
  onCognitiveClick?: () => void;
  onRitualBuilderClick?: () => void;
  onCommandsClick?: () => void;
  onPredictionTrackerClick?: () => void;
  onExportDataClick?: () => void;
  onOnboardingClick?: () => void;
  onThemeToggle?: () => void;
  onNotificationSettingsClick?: () => void;
  onSleepSettingsClick?: () => void;
  onVibeControllerClick?: () => void;
  onSmartHomeClick?: () => void;
  onOuraClick?: () => void;
  onAppleHealthClick?: () => void;
  onTrustJourneyClick?: () => void;
  onTrustDashboardClick?: () => void;
  onMusicDashboardClick?: () => void;
  onPlayGamesClick?: () => void;
  onOutreachScheduleClick?: () => void;
  onContactSettingsClick?: () => void;
  onCalendarSettingsClick?: () => void;
  onVoiceEnrollmentClick?: () => void;
  onSubscriptionClick?: () => void;
  onBillingPortalClick?: () => void;
  onHouseholdClick?: () => void;
  onFamilyCallersClick?: () => void;
  onConversationMemoryClick?: () => void;
  onWellbeingClick?: () => void;
  onLifeContextClick?: () => void;
  onTeamInsightsClick?: () => void;
  onSupportFerniClick?: () => void;
  onPersonalizeClick?: () => void;
  onYourStoryClick?: () => void;
  /**
   * @deprecated Activity has been integrated into Your Story dashboard.
   * This callback is no longer used - activity clicks redirect to Your Story.
   */
  onActivityClick?: () => void;
  onYourYearClick?: () => void;
  onFutureInsightsClick?: () => void;
  onDeepInsightsClick?: () => void;
  onShareFerniClick?: () => void;
  onAccentSettingsClick?: () => void;
  onWearableSettingsClick?: () => void;
  onVideoSettingsClick?: () => void;
  onGroupCoachingClick?: () => void;
  onMarketplaceAdminClick?: () => void;
  onCreativeYouClick?: () => void;
  onDiscoverAgentsClick?: () => void;
  onConnectionsClick?: () => void;
  onContactsClick?: () => void;
  onGiftsClick?: () => void;
  onJournalClick?: () => void;
  onHubClick?: () => void;
  onWhatIDoForYouClick?: () => void;
  onLinkedInClick?: () => void;
  onMemoryLaneClick?: () => void;
  onPatternInsightsClick?: () => void;
  onConversationInsightsClick?: () => void;
  onKnowledgeQuizClick?: () => void;
  onGrowthJournalClick?: () => void;
  onClose?: () => void;
  onTogetherSessionsClick?: () => void;
  onAllConnectionsClick?: () => void;
}
