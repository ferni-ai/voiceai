/**
 * Relationship Insights Dashboard UI
 *
 * Thin facade orchestrating the Relationship Insights modal lifecycle, state,
 * and verbatim style tokens while delegating views, data loading, and
 * stylesheets to ./relationship-insights/.
 *
 * @module ui/relationship-insights
 */

import { createLogger } from '../utils/logger.js';
import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { closeOnEscape } from '../utils/accessibility.js';
import { loadInsightsData } from './relationship-insights/data-loader.js';
import { getRelationshipInsightsActivityStyles } from './relationship-insights/styles-activity.js';
import { getRelationshipInsightsSectionStyles } from './relationship-insights/styles-sections.js';
import { getRelationshipInsightsShellStyles } from './relationship-insights/styles-shell.js';
import type {
  PriorityColors,
  RelationshipInsight,
  RelationshipInsightsCssTokens,
  RelationshipInsightsData,
  RelationshipInsightsOptions,
  RelationshipInsightsState,
  RelationshipStats,
} from './relationship-insights/types.js';
import { renderRelationshipInsightsModal } from './relationship-insights/views.js';

export type {
  RelationshipInsight,
  RelationshipInsightsData,
  RelationshipInsightsOptions,
  RelationshipStats,
};

const log = createLogger('RelationshipInsightsUI');

const RELATIONSHIP_INSIGHTS_CSS_TOKENS: RelationshipInsightsCssTokens = {
  backdropBg: `rgba(44, 37, 32, 0.75)`,
  modalBg: 'var(--color-bg-elevated, #FFFDFB)',
  modalBorder: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  modalShadow: `0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)`,
  border08: 'var(--color-border, rgba(44, 37, 32, 0.08))',
  border06: 'var(--color-border, rgba(44, 37, 32, 0.06))',
  textPrimary: 'var(--color-text-primary, #2C2520)',
  textMuted: 'var(--color-text-muted, #a89b8c)',
  textSecondary: 'var(--color-text-secondary, #5a4a42)',
  bgTertiary06: 'var(--color-bg-tertiary, rgba(44, 37, 32, 0.06))',
  bgTertiary04: 'var(--color-bg-tertiary, rgba(44, 37, 32, 0.04))',
  bgSecondary: 'var(--color-bg-secondary, rgba(250, 248, 245, 0.5))',
  bgElevated: 'var(--color-background-elevated, #FFFDFB)',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaTint10: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  nayanPrimary: 'var(--nayan-primary, #b8956a)',
  errorColor: 'var(--color-semantic-error, #c44)',
  spinAnimation: 'ri-spin 1s linear infinite',
  activityLevel1: `rgba(74, 103, 65, 0.2)`,
  activityLevel2: `rgba(74, 103, 65, 0.4)`,
  activityLevel3: `rgba(74, 103, 65, 0.6)`,
};

const PRIORITY_COLORS: PriorityColors = {
  high: RELATIONSHIP_INSIGHTS_CSS_TOKENS.errorColor,
  medium: RELATIONSHIP_INSIGHTS_CSS_TOKENS.nayanPrimary,
  low: RELATIONSHIP_INSIGHTS_CSS_TOKENS.personaPrimary,
};

let state: RelationshipInsightsState = {
  isOpen: false,
  data: null,
  isLoading: false,
  error: null,
  activeTab: 'overview',
};

let modalContainer: HTMLElement | null = null;
let releaseEscape: (() => void) | null = null;
let callbacks: RelationshipInsightsOptions = {};

function injectStyles(): void {
  if (document.getElementById('relationship-insights-styles')) return;

  const style = document.createElement('style');
  style.id = 'relationship-insights-styles';
  style.textContent =
    getRelationshipInsightsShellStyles(RELATIONSHIP_INSIGHTS_CSS_TOKENS) +
    getRelationshipInsightsSectionStyles(RELATIONSHIP_INSIGHTS_CSS_TOKENS) +
    getRelationshipInsightsActivityStyles(RELATIONSHIP_INSIGHTS_CSS_TOKENS);
  document.head.appendChild(style);
}

function render(): void {
  if (!modalContainer) return;

  const modal = modalContainer.querySelector('.relationship-insights-modal');
  if (!modal) return;

  modal.innerHTML = renderRelationshipInsightsModal(
    state,
    PRIORITY_COLORS,
    RELATIONSHIP_INSIGHTS_CSS_TOKENS
  );

  bindEvents();
}

function bindEvents(): void {
  if (!modalContainer) return;

  modalContainer.querySelector('.ri-close')?.addEventListener('click', closeRelationshipInsights);
  modalContainer
    .querySelector('.relationship-insights-backdrop')
    ?.addEventListener('click', closeRelationshipInsights);

  modalContainer.querySelectorAll('.ri-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabId = tab.getAttribute('data-tab') as RelationshipInsightsState['activeTab'];
      if (tabId) {
        state.activeTab = tabId;
        render();
      }
    });
  });

  modalContainer.querySelectorAll('.ri-insight').forEach((el) => {
    el.addEventListener('click', () => {
      const contactId = el.getAttribute('data-contact-id');
      if (contactId && callbacks.onSelectPerson) {
        callbacks.onSelectPerson(contactId);
        closeRelationshipInsights();
      }
    });
  });

  // One Escape closes one dialog: the top one, not every dialog stacked under it
  if (modalContainer)
    releaseEscape = closeOnEscape(modalContainer, () => state.isOpen, closeRelationshipInsights);
}

/**
 * Open the Relationship Insights dashboard
 */
export function openRelationshipInsights(options: RelationshipInsightsOptions = {}): void {
  closeRelationshipInsights();

  injectStyles();

  state = {
    isOpen: true,
    data: null,
    isLoading: false,
    error: null,
    activeTab: 'overview',
  };

  callbacks = options;

  modalContainer = document.createElement('div');
  modalContainer.className = 'relationship-insights-overlay';
  modalContainer.innerHTML = `
    <div class="relationship-insights-backdrop"></div>
    <div class="relationship-insights-modal" role="dialog" aria-modal="true" aria-label="${t('accessibility.relationshipInsights')}">
    </div>
  `;
  document.body.appendChild(modalContainer);

  render();
  void loadInsightsData(state, render);

  requestAnimationFrame(() => {
    modalContainer?.classList.add('open');
  });

  log.info('Opened Relationship Insights');
}

/**
 * Close the Relationship Insights dashboard
 */
export function closeRelationshipInsights(): void {
  // Let go of this modal now: a timer that read modalContainer when it fired removed the
  // next one if it opened within the close animation (the honesty test flaked on this)
  const closing = modalContainer;
  if (!closing) return;
  modalContainer = null;
  const { onClose } = callbacks;
  callbacks = {};
  releaseEscape?.();
  closing.classList.remove('open');
  setTimeout(() => {
    closing.remove();
    onClose?.();
  }, DURATION.NORMAL);

  state.isOpen = false;
  log.info('Closed Relationship Insights');
}

export const relationshipInsights = {
  open: openRelationshipInsights,
  close: closeRelationshipInsights,
};

export default relationshipInsights;
