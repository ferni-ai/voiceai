import { LINKEDIN_ENABLED } from '../../config/linkedin.js';
import { isMenuActionVisible } from '../../config/menu-visibility.js';
import { t } from '../../i18n/index.js';
import { canOpenSupport } from '../support/open-support.js';
import { ICONS } from './icons.js';

export function renderPinnedItems(pinnedItems: Set<string>): string {
  if (pinnedItems.size === 0) return '';

  const menuItems: Record<string, { icon: string; label: string }> = {
    'together-sessions': { icon: ICONS.users, label: t('menu.items.togetherSessions') },
    'all-connections': { icon: ICONS.link, label: t('menu.items.allConnections') },
    'what-i-do-for-you': { icon: ICONS.care, label: t('ferniCare.whatIDoForYou') },
    hub: { icon: ICONS.hub, label: t('ui.yourDay') },
    'your-story': { icon: ICONS.heart, label: t('menu.items.yourStory') },
    'your-year': { icon: ICONS.sparkles, label: t('menu.items.yourYear') },
    'future-insights': { icon: ICONS.sparkles, label: t('menu.items.whatIllKnow') },
    analytics: { icon: ICONS.analytics, label: t('menu.items.progressAnalytics') },
    predictions: { icon: ICONS.target, label: t('menu.items.predictionAccuracy') },
    cognitive: { icon: ICONS.brain, label: t('menu.items.whatILearned') },
    'conversation-memory': { icon: ICONS.memory, label: t('menu.items.memoryBrowser') },
    wellbeing: { icon: ICONS.wellbeing, label: t('menu.items.wellbeingDashboard') },
    'life-context': { icon: ICONS.layers, label: t('menu.items.lifeContext') },
    'team-insights': { icon: ICONS.lightbulb, label: t('menu.items.teamInsights') },
    history: { icon: ICONS.history, label: t('menu.items.conversationHistory') },
    contacts: { icon: ICONS.users, label: t('menu.items.contacts') },
    'video-call-settings': { icon: ICONS.video, label: t('menu.items.videoSessions') },
    'group-coaching': { icon: ICONS.users, label: t('menu.items.groupCoaching') },
    'play-games': { icon: ICONS.sparkles, label: t('menu.items.playGames') },
    'music-dashboard': { icon: ICONS.music, label: t('menu.items.musicalYou') },
    'creative-you': { icon: ICONS.creative, label: t('menu.items.creativeYou') },
    'discover-agents': { icon: ICONS.compass, label: t('menu.items.discoverAgents') },
    journal: { icon: ICONS.journal, label: t('menu.items.journaling') },
    personalize: { icon: ICONS.palette, label: t('menu.items.personalize') },
    'personal-settings': { icon: ICONS.palette, label: t('menu.items.personalize') },
    'accent-settings': { icon: ICONS.globe, label: t('menu.items.voiceAccent') },
    commands: { icon: ICONS.commands, label: t('menu.items.guidedPractices') },
    ritual: { icon: ICONS.ritual, label: t('menu.items.createPractice') },
    'wearable-settings': { icon: ICONS.watch, label: t('menu.items.wearables') },
    'linkedin-settings': { icon: ICONS.linkedin, label: t('menu.items.linkedin') },
    'calendar-settings': { icon: ICONS.calendar, label: t('menu.items.whatsAhead') },
    notifications: { icon: ICONS.bell, label: t('menu.items.notifications') },
    'outreach-schedule': { icon: ICONS.outreach, label: t('menu.items.outreachSchedule') },
    theme: { icon: ICONS.theme, label: t('menu.items.toggleTheme') },
    'support-ferni': { icon: ICONS.heart, label: t('menu.items.supportFerniExpanded') },
    'voice-enrollment': { icon: ICONS.fingerprint, label: t('menu.items.voiceId') },
    'voice-id-settings': { icon: ICONS.fingerprint, label: t('menu.items.voiceId') },
    household: { icon: ICONS.users, label: t('menu.items.householdMembers') },
    'household-members': { icon: ICONS.users, label: t('menu.items.householdMembers') },
    'family-callers': { icon: ICONS.phone, label: t('menu.items.familyCallers') },
    'contact-settings': { icon: ICONS.phone, label: t('menu.items.howIReachYou') },
    export: { icon: ICONS.shield, label: t('menu.items.exportData') },
    'share-ferni': { icon: ICONS.share, label: t('menu.items.shareFerni') },
    help: { icon: ICONS.help, label: t('menu.items.takeTour') },
    billing: { icon: ICONS.creditCard, label: t('menu.items.billingPortal') },
  };
  if (!LINKEDIN_ENABLED) delete menuItems['linkedin-settings'];
  if (!canOpenSupport()) delete menuItems['support-ferni'];

  const pinnedItemsHtml = [...pinnedItems]
    .filter((action) => menuItems[action] && isMenuActionVisible(action))
    .map((action) => {
      const item = menuItems[action];
      if (!item) return '';
      return `
        <button aria-label="${item.label}" class="settings-menu__item settings-menu__item--pinned" data-action="${action}" data-pinnable="true">
          <span class="settings-menu__icon">${item.icon}</span>
          <span class="settings-menu__label">${item.label}</span>
          <button class="settings-menu__unpin-btn" data-unpin="${action}" aria-label="${t('menu.unpinItem')}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </button>
      `;
    })
    .join('');

  if (!pinnedItemsHtml) return '';

  return `
    <section class="settings-menu__section settings-menu__section--pinned settings-menu__section--expanded">
      <div class="settings-menu__section-header settings-menu__section-header--static">
        <h3>${t('menu.sections.pinned')}</h3>
      </div>
      <div class="settings-menu__section-content">
        ${pinnedItemsHtml}
      </div>
    </section>
  `;
}
