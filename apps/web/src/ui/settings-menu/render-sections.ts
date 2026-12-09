import { LINKEDIN_ENABLED } from '../../config/linkedin.js';
import { isMenuActionVisible } from '../../config/menu-visibility.js';
import { isVenmoChipInEnabled } from '../../config/venmo-chip-in.js';
import { t } from '../../i18n/index.js';
import { timeOfDayGreeting } from '../../i18n/time-of-day.js';
import { isPaywallOn } from '../../services/paywall.service.js';
import { roadmapService } from '../../services/roadmap.service.js';
import { renderMenuSwitch } from '../components/menu-switch.js';
import { memoryControlEnabled } from '../memory/remembered.js';
import { soundUI } from '../sound.ui.js';
import { canOpenSupport } from '../support/open-support.js';
import { transcriptUI } from '../transcript.ui.js';
import { ICONS } from './icons.js';

function renderMenuItem(
  pinnedItems: Set<string>,
  action: string,
  icon: string,
  label: string,
  extraClasses = ''
): string {
  if (!isMenuActionVisible(action) || roadmapService.isRoadmapFeature(action)) {
    return '';
  }

  const pinnedClass = pinnedItems.has(action) ? 'settings-menu__item--pinned' : '';

  return `
    <button aria-label="${label}" class="settings-menu__item ${pinnedClass} ${extraClasses}" data-action="${action}" data-pinnable="true">
      <span class="settings-menu__icon">${icon}</span>
      <span class="settings-menu__label">${label}</span>
    </button>
  `;
}

function renderMenuItemWithBadge(
  action: string,
  icon: string,
  label: string,
  badge: string
): string {
  if (!isMenuActionVisible(action)) return '';

  return `
    <button aria-label="${label}" class="settings-menu__item" data-action="${action}">
      <span class="settings-menu__icon">${icon}</span>
      <span class="settings-menu__label">${label}</span>
      <span class="settings-menu__badge">${badge}</span>
    </button>
  `;
}

function renderReachMeItem(): string {
  const label = t('menu.items.howIReachYou');
  const hint = t('menu.items.howIReachYouHint');
  return `
    <div class="settings-menu__section settings-menu__section--reach-me">
      <button aria-label="${label}" class="settings-menu__item settings-menu__item--reach-me" data-action="contact-settings">
        <span class="settings-menu__icon">${ICONS.phone}</span>
        <span class="settings-menu__text">
          <span class="settings-menu__label">${label}</span>
          <span class="settings-menu__hint">${hint}</span>
        </span>
      </button>
    </div>
  `;
}

function renderCollapsibleSection(
  id: string,
  title: string,
  isExpanded: boolean,
  content: string
): string {
  return `
    <section class="settings-menu__section ${isExpanded ? 'settings-menu__section--expanded' : ''}">
      <button aria-label="${t(isExpanded ? 'menu.collapseSection' : 'menu.expandSection', { title })}" class="settings-menu__section-header" data-section="${id}" aria-expanded="${isExpanded}">
        <h3>${title}</h3>
        <span class="settings-menu__section-chevron">${ICONS.chevronRight}</span>
      </button>
      <div class="settings-menu__section-content">
        ${content}
      </div>
    </section>
  `;
}

function renderPinnedItems(pinnedItems: Set<string>): string {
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

function renderAdminSection(expandedSections: Set<string>): string {
  if (!localStorage.getItem('ferni_admin_id')) return '';

  return renderCollapsibleSection(
    'admin',
    t('menu.sections.admin'),
    expandedSections.has('admin'),
    renderMenuItemWithBadge('marketplace-admin', ICONS.analytics, 'Marketplace Queue', 'ADMIN')
  );
}

import { renderLanguageSelector } from './render-language.js';

export { renderLanguageSelector };

export function renderSettingsMenuMarkup(
  expandedSections: Set<string>,
  pinnedItems: Set<string>
): string {
  const chipIn = isVenmoChipInEnabled() && !isPaywallOn();
  const item = (action: string, icon: string, label: string, extraClasses = '') =>
    renderMenuItem(pinnedItems, action, icon, label, extraClasses);

  return `
    <div class="settings-menu__backdrop"></div>
    <div class="settings-menu__card">
      <header class="settings-menu__header">
        <div class="settings-menu__header-content">
          <span class="settings-menu__header-eyebrow">${timeOfDayGreeting()}</span>
          <h2>${t('menu.title')}</h2>
        </div>
        <button class="settings-menu__close" aria-label="${t('accessibility.closeMenu')}">${ICONS.close}</button>
      </header>

      <nav class="settings-menu__nav">
        ${renderReachMeItem()}
        ${renderPinnedItems(pinnedItems)}

        ${renderCollapsibleSection(
          'yourPractices',
          t('menu.sections.yourPractices'),
          expandedSections.has('yourPractices'),
          `
          ${item('hub', ICONS.hub, t('ui.yourDay'))}
          ${item('commands', ICONS.commands, t('menu.items.guidedPractices'))}
          ${item('what-i-do-for-you', ICONS.care, t('ferniCare.whatIDoForYou'))}
          ${item('ritual', ICONS.ritual, t('menu.items.createPractice'))}
          ${item('calendar-settings', ICONS.calendar, t('menu.items.whatsAhead'))}
          ${item('notifications', ICONS.bell, t('menu.items.notifications'))}
          ${item('outreach-schedule', ICONS.outreach, t('menu.items.outreachSchedule'))}
        `
        )}

        ${renderCollapsibleSection(
          'understandingYou',
          t('menu.sections.ourStory'),
          expandedSections.has('understandingYou'),
          `
          ${item('your-story', ICONS.heart, t('menu.items.yourStory'))}
          ${item('trust-dashboard', ICONS.ring, t('menu.items.trustDashboard'))}
          ${item('wellbeing', ICONS.wellbeing, t('menu.items.wellbeingDashboard'))}
          ${item('memory-lane', ICONS.book, t('menu.items.memoryLane'))}
          ${item('pattern-insights', ICONS.analytics, t('menu.items.patternInsights'))}
          ${item('history', ICONS.history, t('menu.items.conversationHistory'))}
          ${item('your-year', ICONS.sparkles, t('menu.items.yourYear'))}
        `
        )}

        ${renderCollapsibleSection(
          'waysToConnect',
          t('menu.sections.waysToConnect'),
          expandedSections.has('waysToConnect'),
          `
          ${item('journal', ICONS.journal, t('menu.items.journaling'))}
          ${item('knowledge-quiz', ICONS.lightbulb, t('menu.items.knowledgeQuiz'))}
          ${item('music-dashboard', ICONS.music, t('menu.items.musicalYou'))}
          ${item('play-games', ICONS.sparkles, t('menu.items.playGames'))}
          ${item('vibe-controller', ICONS.sparkles, t('menu.items.setTheVibe'))}
          ${item('discover-agents', ICONS.compass, t('menu.items.discoverAgents'))}
        `
        )}

        ${renderCollapsibleSection(
          'yourPeople',
          t('menu.sections.yourPeople'),
          expandedSections.has('yourPeople'),
          `
          ${item('contacts', ICONS.users, t('menu.items.contacts'))}
          ${item('household-members', ICONS.home, t('menu.items.householdMembers'))}
          ${item('family-callers', ICONS.phone, t('menu.items.familyCallers'))}
          ${item('all-connections', ICONS.link, t('menu.items.allConnections'))}
        `
        )}

        ${renderCollapsibleSection(
          'settings',
          t('menu.sections.settings'),
          expandedSections.has('settings'),
          `
          ${item('personal-settings', ICONS.palette, t('menu.items.personalize'))}
          ${item('theme', ICONS.theme, t('menu.items.themeLanguage'))}
          ${renderMenuSwitch('toggle-transcription', ICONS.transcript, t('menu.items.showTranscript'), transcriptUI.isEnabled())}
          ${renderMenuSwitch('toggle-sounds', ICONS.speaker, t('menu.items.soundEffects'), !soundUI.getMuted())}
          ${item('voice-id-settings', ICONS.fingerprint, t('menu.items.voiceId'))}
          ${chipIn ? '' : item('billing', ICONS.creditCard, t('menu.items.accountBilling'))}
          ${memoryControlEnabled() ? item('cognitive', ICONS.brain, t('ferniKnows.panelTitle')) : ''}
          ${item('export', ICONS.shield, t('menu.items.exportData'))}
        `
        )}

        ${renderAdminSection(expandedSections)}

        <div class="settings-menu__quick-actions" role="group" aria-label="${t('menu.sections.connect')}">
          ${item('whats-growing', ICONS.seedling, t('menu.items.whatsGrowing'))}
          ${item('share-ferni', ICONS.share, t('menu.items.shareFerni'))}
          ${chipIn ? item('support-ferni', ICONS.heart, t('buttons.chipIn')) : ''}
          ${item('help', ICONS.help, t('menu.items.takeTour'))}
          ${item('sign-out', ICONS.signOut, t('buttons.signOut'))}
        </div>
      </nav>
    </div>
  `;
}
