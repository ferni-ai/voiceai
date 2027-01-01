import { isMenuRegroupOn } from '../../config/menu-regroup-flag.js';
import { isMenuActionVisible } from '../../config/menu-visibility.js';
import { isVenmoChipInEnabled } from '../../config/venmo-chip-in.js';
import { t } from '../../i18n/index.js';
import { timeOfDayGreeting } from '../../i18n/time-of-day.js';
import { isPaywallOn } from '../../services/paywall.service.js';
import { roadmapService } from '../../services/roadmap.service.js';
import { renderMenuSwitch } from '../components/menu-switch.js';
import { memoryControlEnabled } from '../memory/remembered.js';
import { soundUI } from '../sound.ui.js';
import { transcriptUI } from '../transcript.ui.js';
import { menuGroups } from './groups.js';
import { ICONS } from './icons.js';
import { renderLanguageSelector } from './render-language.js';
import { renderPinnedItems } from './render-pinned.js';

export { renderLanguageSelector };

function renderMenuItem(
  pinnedItems: Set<string>,
  action: string,
  icon: string,
  label: string,
  extraClasses = '',
  hint?: string
): string {
  if (!isMenuActionVisible(action) || roadmapService.isRoadmapFeature(action)) {
    return '';
  }

  const pinnedClass = pinnedItems.has(action) ? 'settings-menu__item--pinned' : '';
  const body = hint
    ? `<span class="settings-menu__text"><span class="settings-menu__label">${label}</span><span class="settings-menu__hint">${hint}</span></span>`
    : `<span class="settings-menu__label">${label}</span>`;

  // With a hint the visible words name the button (WCAG 2.5.3, label in name).
  const name = hint ? '' : `aria-label="${label}" `;
  return `
    <button ${name}class="settings-menu__item ${pinnedClass} ${extraClasses}" data-action="${action}" data-pinnable="true">
      <span class="settings-menu__icon">${icon}</span>
      ${body}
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
      <button class="settings-menu__item settings-menu__item--reach-me" data-action="contact-settings">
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

/** The regrouped layout (config/menu-regroup-flag.ts): the same rows in five groups. */
function renderMenuGroups(
  expandedSections: Set<string>,
  pinnedItems: Set<string>,
  chipIn: boolean
): string {
  const switchOn = { transcription: transcriptUI.isEnabled(), sounds: !soundUI.getMuted() };
  return menuGroups({ chipIn, memoryControl: memoryControlEnabled() })
    .map(({ id, titleKey, rows }) => {
      const content = rows
        .map(({ action, icon, labelKey, toggle, hero, hintKey }) =>
          toggle
            ? renderMenuSwitch(action, ICONS[icon], t(labelKey), switchOn[toggle])
            : renderMenuItem(
                pinnedItems,
                action,
                ICONS[icon],
                t(labelKey),
                hero ? 'settings-menu__item--hero' : '',
                hintKey ? t(hintKey) : undefined
              )
        )
        .join('');
      return renderCollapsibleSection(id, t(titleKey), expandedSections.has(id), content);
    })
    .join('');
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

type RenderItem = (
  action: string,
  icon: string,
  label: string,
  extraClasses?: string,
  hint?: string
) => string;

/** Today's five groups, shown while the menu regroup flag is off. */
function legacySections(item: RenderItem, expandedSections: Set<string>, chipIn: boolean): string {
  return `
        ${renderCollapsibleSection(
          'yourPractices',
          t('menu.sections.yourPractices'),
          expandedSections.has('yourPractices'),
          `
          ${item('hub', ICONS.hub, t('ui.yourDay'), 'settings-menu__item--hero', t('menu.items.yourDayHeroHint'))}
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
          ${memoryControlEnabled() ? item('cognitive', ICONS.brain, t('ferniKnows.panelTitle'), 'settings-menu__item--hero', t('menu.items.whatFerniKnowsHeroHint')) : ''}
          ${item('export', ICONS.shield, t('menu.items.exportData'))}
        `
        )}
  `;
}

export function renderSettingsMenuMarkup(
  expandedSections: Set<string>,
  pinnedItems: Set<string>
): string {
  const chipIn = isVenmoChipInEnabled() && !isPaywallOn();
  const item = (
    action: string,
    icon: string,
    label: string,
    extraClasses = '',
    hint?: string
  ) => renderMenuItem(pinnedItems, action, icon, label, extraClasses, hint);
  const regrouped = isMenuRegroupOn()
    ? renderMenuGroups(expandedSections, pinnedItems, chipIn)
    : null;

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

        ${regrouped ?? legacySections(item, expandedSections, chipIn)}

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
