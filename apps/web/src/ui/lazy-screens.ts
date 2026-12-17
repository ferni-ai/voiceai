/**
 * Screens loaded the first time someone opens them.
 *
 * Every visitor used to download these (~600 KB) before the app ran. Opening
 * one now fetches its chunk, so a fetch can fail: almost always a tab left
 * open across a deploy, whose old chunk names are gone. We say so instead of
 * leaving the button dead, and don't reload for them (they may be mid-call).
 *
 * @module ui/lazy-screens
 */
import { t } from '../i18n/index.js';
import { ritualsService } from '../services/rituals.service.js';
import { messageUI } from './message.ui.js';
import { toast, toastInfo } from './whisper.ui.js';
import { startOAuthConnect } from '../services/oauth-connect.service.js';
import { isPaywallOn } from '../services/paywall.service.js';
import { isVenmoChipInEnabled, openSupport } from './support/open-support.js';
import { createLogger } from '../utils/logger.js';
import { isPatternInsightsOn } from '../config/pattern-insights-flag.js';
import { isPanelVisible } from '../config/menu-visibility.js';
import { openWithLoadingShell } from './components/panel-loading-shell.js';

let loadedSanctuary: typeof import('./sanctuary.ui.js') | null = null;
let pendingSanctuaryPersonaId: string | null = null;

export function setSanctuaryPersona(personaId: string): void {
  pendingSanctuaryPersonaId = personaId;
  loadedSanctuary?.getSanctuaryUI().setPersonaId(personaId);
}

const log = createLogger('LazyScreens');

/** `screenKey` is the i18n key of the screen's name (`lazyScreens.screens.*`). */
async function loadScreen<T>(screenKey: string, importer: () => Promise<T>): Promise<T | null> {
  try {
    return await importer();
  } catch (error) {
    log.error(`Couldn't load ${screenKey}`, error);
    toastInfo(t('lazyScreens.updated', { screen: t(screenKey) }));
    return null;
  }
}

export async function openCalendarView(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.calendar', () => import('./calendar-view.ui.js'));
  if (!m) return;
  // The view's connect button starts Google's OAuth flow for the signed-in user.
  m.setCalendarViewCallbacks({
    onConnectCalendar: () => {
      void startOAuthConnect('google_calendar').then((result) => {
        if (!result.success) toast.error(result.error ?? t('toasts.couldNotConnect'));
      });
    },
  });
  m.showCalendarView();
}

export async function openCalendarSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.calendarSettings', () => import('./calendar-settings.ui.js'));
  await m?.openCalendarSettings();
}

export async function openMusicDashboard(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.music', () => import('./music-dashboard.ui.js'));
  await m?.musicDashboard.show();
}

export async function openGamePicker(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.games', () => import('./game-picker.ui.js'));
  m?.showGamePicker();
}

export async function openNotificationSettings(options?: {
  tab?: 'settings' | 'upcoming';
}): Promise<void> {
  const m = await loadScreen(
    'lazyScreens.screens.notificationSettings',
    () => import('./notification-settings.ui.js')
  );
  m?.showNotificationSettings(options);
}

/** The Your Story dashboard, its data service and its charts (~300 KB). */
export function loadYourStory() {
  return loadScreen('lazyScreens.screens.yourStory', () =>
    Promise.all([
      import('./your-story-dashboard.ui.js'),
      import('../services/your-story.service.js'),
      import('./visualizations/index.js'),
    ])
  );
}

// Settings-menu and event-driven panels. app.ts imported each of these
// statically, which kept them (and everything they import) in the entry chunk
// even where another module already loaded them with import().

export async function openYourPeople(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.yourPeople', () => import('./your-people.ui.js'));
  await m?.openYourPeople();
}

export async function openChronicle(options?: {
  agentId?: string;
  initialPrompt?: string;
}): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.journal', () => import('./chronicle.ui.js'));
  m?.openChronicle(options?.agentId ?? 'ferni', options?.initialPrompt ? { initialPrompt: options.initialPrompt } : undefined);
}

export async function openCreativeYouDashboard(userId: string): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.creativeYou', () => import('./creative-you-dashboard.ui.js'));
  m?.openCreativeYouDashboard(userId);
}

export async function openMarketplace(): Promise<void> {
  // Hidden panels open from nowhere: an old localStorage install still renders a
  // roster tile for its marketplace agent, and that tile used to open this anyway.
  if (!isPanelVisible('marketplace')) return;
  const m = await loadScreen('lazyScreens.screens.marketplace', () => import('./marketplace.ui.js'));
  await m?.openMarketplace();
}

export async function openMarketplaceAdmin(session: { id: string; name: string }): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.marketplaceQueue', () => import('./marketplace-admin.ui.js'));
  await m?.openAdminQueue(session);
}

export async function openSupportFerni(): Promise<void> {
  if (isVenmoChipInEnabled()) return openSupport(); // voluntary chip-in, paywall or not
  if (!isPaywallOn()) return; // Ferni is free: no Stripe Support Ferni
  const m = await loadScreen('lazyScreens.screens.supportFerni', () => import('./support-ferni.ui.js'));
  await m?.supportFerniUI.open();
}

export async function openFerniFund(userId: string): Promise<void> {
  if (isVenmoChipInEnabled()) return openSupport(); // voluntary chip-in, paywall or not
  if (!isPaywallOn()) return; // Ferni is free: no Stripe Ferni Fund
  const m = await loadScreen('lazyScreens.screens.garden', () => import('./ferni-fund.ui.js'));
  await m?.ferniFundUI.open(userId);
}

type ThankYouOptions = Parameters<typeof import('./ferni-fund.ui.js').ferniFundUI.showThankYou>[0];
export async function showFerniFundThankYou(options: ThankYouOptions): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.garden', () => import('./ferni-fund.ui.js'));
  m?.ferniFundUI.showThankYou(options);
}

export async function openMemoryLane(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.memoryLane', () => import('./memory-lane.ui.js'));
  await m?.memoryLaneUI.open();
}

export async function showPatternInsights(container: HTMLElement): Promise<void> {
  if (!isPatternInsightsOn()) return; // no data path yet: see config/pattern-insights-flag.ts
  const m = await loadScreen('lazyScreens.screens.patterns', () => import('./pattern-insights.ui.js'));
  await m?.patternInsightsUI.show(container);
}

export async function openKnowledgeQuiz(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.quiz', () => import('./knowledge-quiz.ui.js'));
  await m?.openKnowledgeQuiz();
}

export async function openGrowthJournal(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.growthJournal', () => import('./growth-journal.ui.js'));
  await m?.openGrowthJournal();
}

export async function openOutreachSchedule(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.outreachSchedule', () => import('./outreach-schedule.ui.js'));
  await m?.openOutreachSchedule();
}

export async function openContactSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.contactSettings', () => import('./contact-settings.ui.js'));
  await m?.openContactSettings();
}

export async function showFamilyIdentities(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.familyCallers', () => import('./family-identities.ui.js'));
  await m?.FamilyIdentities.show();
}

export async function showGroupCoaching(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.groupSessions', () => import('./group-coaching.ui.js'));
  m?.showGroupCoaching();
}

export async function showVibeController(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.vibeController', () => import('./vibe-controller.ui.js'));
  await m?.show();
}

export async function showSmartHomeSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.smartHomeSettings', () => import('./smart-home-settings.ui.js'));
  await m?.showSmartHomeSettings();
}

export async function showSiriShortcuts(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.siriShortcuts', () => import('./webhook-settings.ui.js'));
  m?.showWebhookSettings({ tab: 'siri' });
}

export async function showAppleHealthSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.appleHealthSettings', () => import('./apple-health-settings.ui.js'));
  await m?.showAppleHealthSettings();
}

export async function showOuraSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.ouraSettings', () => import('./oura-settings.ui.js'));
  await m?.showOuraSettings();
}

export async function showWearableSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.wearableSettings', () => import('./wearable-settings.ui.js'));
  m?.showWearableSettings();
}

export async function showVideoSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.videoSettings', () => import('./video-settings.ui.js'));
  m?.showVideoSettings();
}

export async function showLinkedInSettings(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.linkedInSettings', () => import('./linkedin-settings.ui.js'));
  m?.initLinkedInSettings();
  m?.showLinkedInSettings();
}

export async function openPersonalize(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.personalize', () => import('./personalize.ui.js'));
  m?.personalizeUI.open();
}

// These panels fetch before they draw, so each opens behind a named loading
// shell: the tap answers at once instead of looking dead for seconds.

export async function openReferral(): Promise<void> {
  await openWithLoadingShell({
    label: t('menu.items.shareFerni'),
    readySelector: '.referral-modal',
    open: async () => {
      const m = await loadScreen('lazyScreens.screens.sharing', () => import('./referral.ui.js'));
      await m?.referralUI.open();
    },
    close: () => void import('./referral.ui.js').then((m) => m.referralUI.close()),
  });
}

export async function openSanctuary(): Promise<void> {
  await openWithLoadingShell({
    label: t('menu.items.guidedPractices'),
    readySelector: '.sanctuary-overlay',
    open: async () => {
      const m = await loadScreen('menu.items.guidedPractices', () => import('./sanctuary.ui.js'));
      if (!m) return;
      loadedSanctuary = m;
      const ui = m.getSanctuaryUI();
      if (pendingSanctuaryPersonaId) ui.setPersonaId(pendingSanctuaryPersonaId);
      await ui.open();
    },
    close: () => void loadedSanctuary?.getSanctuaryUI().close(),
  });
}

export async function openYourYear(): Promise<void> {
  await openWithLoadingShell({
    label: t('menu.items.yourYear'),
    readySelector: '.your-year-overlay',
    open: async () => {
      const m = await loadScreen('lazyScreens.screens.yourYear', () => import('./your-year-with-ferni.ui.js'));
      await m?.openYourYearWithFerni();
    },
    close: () => void import('./your-year-with-ferni.ui.js').then((m) => m.closeYourYearWithFerni()),
  });
}

export async function openFutureInsights(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.futureInsights', () => import('./future-insights.ui.js'));
  m?.futureInsightsUI.open();
}

type ManageSubscriptionArgs = Parameters<typeof import('./manage-subscription.ui.js').manageSubscriptionUI.open>;
export async function openManageSubscription(...args: ManageSubscriptionArgs): Promise<void> {
  await openWithLoadingShell({
    label: t('menu.items.accountBilling'),
    readySelector: '.manage-sub',
    open: async () => {
      const m = await loadScreen('lazyScreens.screens.subscription', () => import('./manage-subscription.ui.js'));
      await m?.manageSubscriptionUI.open(...args);
    },
    close: () => void import('./manage-subscription.ui.js').then((m) => m.manageSubscriptionUI.close()),
  });
}

// These screens inject their stylesheet in an init function that app.ts used
// to call at startup. It now runs the first time the screen opens.
const initialized = new Set<string>();
function initOnce(screen: string, init: () => void): void {
  if (initialized.has(screen)) return;
  init();
  initialized.add(screen);
}

export async function showWellbeingDashboard(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.wellbeing', () => import('./wellbeing-dashboard.ui.js'));
  if (!m) return;
  initOnce('wellbeing', m.initWellbeingDashboard);
  await m.showWellbeingDashboard();
}

export async function showConversationMemory(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.conversationMemory', () => import('./conversation-memory.ui.js'));
  if (!m) return;
  initOnce('conversation-memory', m.initConversationMemory);
  await m.showConversationMemory();
}

export async function showHouseholdManager(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.household', () => import('./household-manager.ui.js'));
  if (!m) return;
  initOnce('household', m.initHouseholdManager);
  await m.showHouseholdManager();
}

export async function showLifeContextDashboard(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.lifeContext', () => import('./life-context-dashboard.ui.js'));
  if (!m) return;
  initOnce('life-context', m.initLifeContextDashboard);
  m.showLifeContextDashboard();
}

export async function openRitualBuilder(): Promise<void> {
  const m = await loadScreen('lazyScreens.screens.ritualBuilder', () => import('./ritual-builder.ui.js'));
  if (!m) return;
  initOnce('ritual-builder', () => {
    m.initRitualBuilderUI();
    m.getRitualBuilderUI().setCallbacks({
      onSave: async (ritual) => {
        const saved = await ritualsService.createRitual(ritual);
        messageUI.show(t('lazyScreens.ritualCreated', { name: saved.name }), 'success', 4000);
        log.info('Ritual created via builder', { id: saved.id, name: saved.name });
      },
      onClose: () => log.debug('Ritual builder closed'),
    });
  });
  m.getRitualBuilderUI().show();
}

export async function openJourney(): Promise<void> {
  const m = await loadScreen('menu.items.yourJourney', () => import('./journey.ui.js'));
  m?.journeyUI.open();
}

export async function openAccentSettings(): Promise<void> {
  const m = await loadScreen('menu.items.voiceAccent', () => import('./accent-settings.ui.js'));
  m?.default.open();
}

export async function openThemeLanguageSettings(): Promise<void> {
  const m = await loadScreen('menu.items.themeLanguage', () => import('./theme-language-settings.ui.js'));
  m?.showThemeLanguageSettings();
}

export async function openActivity(): Promise<void> {
  const m = await loadScreen('menu.items.activity', () => import('./activity.ui.js'));
  if (!m) return;
  initOnce('activity', m.initActivityUI);
  m.showActivity();
}

export async function showVoiceEnrollmentModal(): Promise<void> {
  const m = await loadScreen('menu.items.voiceId', () => import('./voice-enrollment.ui.js'));
  if (!m) return;
  initOnce('voice-enrollment', m.initVoiceEnrollmentUI);
  await m.showVoiceEnrollmentModal();
}

export async function openTeamIntro(): Promise<void> {
  const m = await loadScreen('menu.items.teamSessions', () => import('./team-intro.ui.js'));
  if (!m) return;
  initOnce('team-intro', m.initTeamIntro);
  await m.showTeamIntro();
}

export async function openOnboarding(): Promise<void> {
  const m = await loadScreen('menu.items.takeTour', () => import('./onboarding.ui.js'));
  if (!m) return;
  initOnce('onboarding', m.initOnboardingUI);
  m.getOnboardingUI().start();
}

export async function maybeStartOnboarding(): Promise<void> {
  try {
    const m = await import('./onboarding.ui.js');
    initOnce('onboarding', m.initOnboardingUI);
    m.startOnboardingIfNeeded();
  } catch (error) {
    log.warn('Failed to load onboarding:', error);
  }
}

export async function openTeamInsights(): Promise<void> {
  const m = await loadScreen('menu.items.teamInsights', () => import('./team-insights.ui.js'));
  m?.teamInsightsUI.toggle();
}

export async function openInsightsView(): Promise<void> {
  const m = await loadScreen('menu.items.insights', () => import('./insights-view.ui.js'));
  await m?.getInsightsView().show();
}

export async function openPredictions(mode: 'show' | 'toggle' = 'show'): Promise<void> {
  const m = await loadScreen('menu.items.predictionAccuracy', () => import('./predictions.ui.js'));
  if (!m) return;
  if (mode === 'toggle') m.getPredictionsUI().toggle();
  else await m.getPredictionsUI().show();
}
