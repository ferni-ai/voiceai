/**
 * Your People UI
 *
 * Thin facade orchestrating the relationship management hub and delegating
 * styles, icons, HTML renderers, and event bindings to ./your-people/.
 *
 * @module ui/your-people
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import { openRelationshipCard } from './relationship-card.ui.js';
import { bindYourPeopleEvents, fetchPeopleData } from './your-people/events.js';
import {
  renderError,
  renderHeader,
  renderLoading,
  renderNudges,
  renderPeopleList,
} from './your-people/renderers.js';
import { getYourPeopleContentStyles } from './your-people/styles-content.js';
import { getYourPeopleLayoutStyles } from './your-people/styles-layout.js';
import { getYourPeopleStateStyles } from './your-people/styles-states.js';
import {
  createYourPeopleState,
  type YourPeopleCssTokens,
  type YourPeopleFixedRules,
  type YourPeopleState,
} from './your-people/types.js';

const log = createLogger('YourPeopleUI');

const YOUR_PEOPLE_CSS_TOKENS: YourPeopleCssTokens = {
  cBackdrop: 'rgba(44, 37, 32, 0.75)',
  cBgElevated: 'var(--color-background-elevated, #FFFDFB)',
  cBgElevatedPanel: 'var(--color-bg-elevated, #FFFDFB)',
  cBorderSubtle: 'rgba(44, 37, 32, 0.08)',
  sPanel: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  cTextPrimary: 'var(--color-text-primary, #2C2520)',
  cTextMuted: 'var(--color-text-muted, #a89b8c)',
  cBgHover: 'rgba(44, 37, 32, 0.06)',
  cPersonaPrimary: 'var(--persona-primary, #4a6741)',
  cBorderInput: 'rgba(44, 37, 32, 0.12)',
  sFocusSubtle: '0 0 0 3px var(--color-utility-focus-ring-subtle)',
  cTextMutedDark: 'var(--color-text-muted, #352e28)',
  cTextSecondary: 'var(--color-text-secondary, #5a4a42)',
  cTint04: 'rgba(74, 103, 65, 0.04)',
  sFocusPersona: '0 0 0 2px var(--persona-primary, #4a6741)',
  cPersonaSecondary: 'var(--persona-secondary, #3d5a35)',
  cErrorBg: 'rgba(204, 68, 68, 0.1)',
  cError: 'var(--color-semantic-error, #c44)',
  cHover04: 'rgba(44, 37, 32, 0.04)',
  cTint08: 'rgba(74, 103, 65, 0.08)',
  cBorderDashed: 'rgba(44, 37, 32, 0.15)',
  cTint03: 'rgba(74, 103, 65, 0.03)',
  cSecondaryBg: 'var(--color-background-elevated, #f8f5f2)',
  cSecondaryText: 'var(--color-text-secondary, #5a524a)',
  cSecondaryBorder: 'rgba(0,0,0,0.1)',
  cSecondaryHoverBg: 'var(--color-background-tertiary, #f0ebe4)',
  cWarning: 'var(--color-warning, #d97706)',
  cAccent: 'var(--color-accent, #3D5A45)',
  cAccentHover: 'var(--color-accent-hover, #4a6741)',
};

function buildYourPeopleFixedRules(t: YourPeopleCssTokens): YourPeopleFixedRules {
  return {
    eyebrow: `    .yp-header-text {
      flex: 1;
    }

    .yp-eyebrow {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--persona-text);
      margin-bottom: var(--space-1, 0.25rem);
    }`,
    nudgesHeader: `    .yp-nudges {
      padding: var(--space-4, 1rem) var(--space-6, 1.5rem);
      background: var(--persona-tint, ${t.cTint04});
      border-bottom: 1px solid var(--color-border, ${t.cBgHover});
    }

    .yp-nudges-header {
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
      margin-bottom: var(--space-3, 0.75rem);
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--persona-text);
    }`,
    nudgeBadgeMedium: `    .yp-nudge-badge.medium {
      background: var(--color-semantic-warning-tint);
      color: var(--color-semantic-warning-text);
    }`,
  };
}

let state: YourPeopleState = createYourPeopleState();

let panelContainer: HTMLElement | null = null;
let releaseEscape: (() => void) | null = null;
let previouslyFocusedElement: HTMLElement | null = null;
let focusSearchTimer: ReturnType<typeof setTimeout> | null = null;

function clearFocusSearchTimer(): void {
  if (focusSearchTimer !== null) {
    clearTimeout(focusSearchTimer);
    focusSearchTimer = null;
  }
}

function injectStyles(): void {
  if (document.getElementById('your-people-styles')) return;

  const style = document.createElement('style');
  style.id = 'your-people-styles';
  const rules = buildYourPeopleFixedRules(YOUR_PEOPLE_CSS_TOKENS);
  style.textContent = `${getYourPeopleLayoutStyles(YOUR_PEOPLE_CSS_TOKENS, rules)}${getYourPeopleContentStyles(YOUR_PEOPLE_CSS_TOKENS, rules)}${getYourPeopleStateStyles(YOUR_PEOPLE_CSS_TOKENS)}`;
  document.head.appendChild(style);
}

function render(): void {
  if (!panelContainer) return;

  const panel = panelContainer.querySelector('.your-people-panel');
  if (!panel) return;

  let contentHtml: string;
  if (state.isLoading) {
    contentHtml = renderLoading();
  } else if (state.error) {
    contentHtml = renderError(state.error);
  } else {
    contentHtml = renderPeopleList(state);
  }

  panel.innerHTML = `
    ${renderHeader(state)}
    ${state.error ? '' : renderNudges(state)}
    <div class="yp-content">
      ${contentHtml}
    </div>
  `;

  const view = state.isLoading
    ? 'loading'
    : state.error
      ? 'error'
      : state.people.length
        ? 'ready'
        : 'empty';
  panel.setAttribute('data-state', view); // for tests and the live probe

  releaseEscape = bindYourPeopleEvents(panelContainer, {
    onClose: closeYourPeople,
    onRetry: () => {
      void loadPeopleData();
    },
    onSearchChange: (query) => {
      state.searchQuery = query;
      render();
    },
    onFilterChange: (filter) => {
      state.activeFilter = filter;
      render();
    },
    onOpenPerson: openPersonCard,
    onReload: () => {
      void loadPeopleData();
    },
    isOpen: () => state.isOpen,
  });
}

function openPersonCard(contactId: string): void {
  closeYourPeople();
  setTimeout(() => {
    void openRelationshipCard(contactId, {
      onClose: () => {
        // Optionally reopen Your People when relationship card closes
      },
    });
  }, DURATION.FAST);
}

async function loadPeopleData(): Promise<void> {
  state.isLoading = true;
  state.error = null;
  render();

  const result = await fetchPeopleData((error) => {
    log.error('Failed to load people data:', error);
  });
  state.people = result.people;
  state.nudges = result.nudges;
  state.error = result.error;
  state.isLoading = false;
  render();
}

export async function openYourPeople(): Promise<void> {
  if (state.isOpen) return;
  clearFocusSearchTimer();
  previouslyFocusedElement = document.activeElement as HTMLElement | null;
  document.querySelectorAll('.your-people-overlay').forEach((el) => el.remove());
  injectStyles();
  state = createYourPeopleState(true, true);
  panelContainer = document.createElement('div');
  panelContainer.className = 'your-people-overlay';
  panelContainer.innerHTML = `
    <div class="your-people-backdrop"></div>
    <div class="your-people-panel" role="dialog" aria-modal="true" aria-labelledby="yp-title" aria-describedby="yp-desc">
      <div class="yp-loading">${t('yourPeople.loading')}</div>
    </div>
  `;
  document.body.appendChild(panelContainer);
  requestAnimationFrame(() => panelContainer?.classList.add('open'));
  await loadPeopleData();
  if (!state.isOpen) return;

  // Desktop starts in search; on touch that would throw up the keyboard over the list
  clearFocusSearchTimer();
  focusSearchTimer = setTimeout(() => {
    focusSearchTimer = null;
    if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: fine)').matches) return;
    panelContainer?.querySelector<HTMLInputElement>('.yp-search-input')?.focus();
  }, DURATION.FAST);
  log.info('Opened Your People panel');
}

export function closeYourPeople(): void {
  clearFocusSearchTimer();
  if (!state.isOpen || !panelContainer) return;
  releaseEscape?.();
  panelContainer.classList.remove('open');
  const closing = panelContainer;
  setTimeout(() => {
    closing.remove();
    if (panelContainer !== closing) return; // reopened meanwhile: the new panel stays
    panelContainer = null;
    if (
      previouslyFocusedElement &&
      typeof document !== 'undefined' &&
      document.body.contains(previouslyFocusedElement)
    ) {
      previouslyFocusedElement.focus();
    }
    previouslyFocusedElement = null;
  }, DURATION.NORMAL);
  state.isOpen = false;
  log.info('Closed Your People panel');
}

export function initYourPeopleUI(): void {
  // ferni:open-contacts is the one open event (voice show_view 'contacts', app.ts, command palette)
  document.addEventListener('ferni:open-contacts', () => {
    void openYourPeople();
  });

  log.debug('Your People UI initialized');
}

export const yourPeople = {
  init: initYourPeopleUI,
  open: openYourPeople,
  close: closeYourPeople,
};

export default yourPeople;
