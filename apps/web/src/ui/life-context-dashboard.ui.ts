/**
 * Life Context Dashboard UI
 *
 * Thin facade orchestrating the Cross-Domain Life Context Synthesis modal
 * lifecycle and state while delegating renderers and verbatim styles to
 * ./life-context-dashboard/.
 *
 * @module life-context-dashboard.ui
 */

import { createLogger } from '../utils/logger.js';
import {
  renderLifeContextContent,
  renderLifeContextModal,
} from './life-context-dashboard/render-shell.js';
import { getLifeContextCardStyles } from './life-context-dashboard/styles-cards.js';
import { getLifeContextEmptyStyles } from './life-context-dashboard/styles-empty.js';
import { getLifeContextLayoutStyles } from './life-context-dashboard/styles-layout.js';
import { getLifeContextStateStyles } from './life-context-dashboard/styles-states.js';
import {
  buildTriggerCategoryConfig,
  formatTimestamp,
  type CrossDomainPattern,
  type DomainStressIndicator,
  type LifeContextCssTokens,
  type LifeContextDashboardState,
  type LifeContextSnapshot,
  type SynthesisTrigger,
} from './life-context-dashboard/types.js';

export type {
  CrossDomainPattern,
  DomainStressIndicator,
  LifeContextDashboardState,
  LifeContextSnapshot,
  SynthesisTrigger,
};

const log = createLogger('LifeContextDashboard');

const LIFE_CONTEXT_CSS_TOKENS: LifeContextCssTokens = {
  c1: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  c2: 'var(--color-jordan-tint, rgba(203, 161, 53, 0.1))',
  c3: 'var(--color-maya-tint, rgba(166, 122, 106, 0.1))',
  c4: 'var(--color-nayan-tint, rgba(90, 96, 106, 0.1))',
  c5: 'var(--color-alex-tint, rgba(58, 107, 115, 0.1))',
  c6: 'rgba(44, 37, 32, 0.75)',
  c7: 'var(--color-bg-elevated, #FFFDFB)',
  c8: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c9: 'var(--color-border-subtle, rgba(112, 96, 90, 0.1))',
  c10: 'var(--color-background-secondary, rgba(112, 96, 90, 0.05))',
  c11: 'var(--color-background-tertiary, rgba(112, 96, 90, 0.1))',
  c12: 'var(--color-background-secondary, rgba(112, 96, 90, 0.03))',
  c13: 'var(--color-maya-tint, rgba(166, 122, 106, 0.15))',
  c14: 'var(--gradient-prediction, linear-gradient(135deg, rgba(74, 103, 65, 0.03), rgba(58, 107, 115, 0.03)))',
  c15: 'var(--color-background-tertiary, rgba(112, 96, 90, 0.08))',
  c16: 'var(--color-background-subtle, rgba(112, 96, 90, 0.03))',
  c17: 'var(--color-border-subtle, rgba(255, 255, 255, 0.1))',
  s1: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  d1: 'var(--duration-normal, 200ms)',
  d2: 'var(--duration-slow, 300ms)',
  d3: 'var(--duration-fast, 100ms)',
  d4: 'var(--duration-entrance, 1000ms)',
  fs10: '10px',
  fs11: '11px',
  fs12: '12px',
  fs13: '13px',
  fs14: '14px',
  fs15: '15px',
  fs18: '18px',
  fs24: '24px',
  fs36: '36px',
};

const TRIGGER_CATEGORY_CONFIG = buildTriggerCategoryConfig(LIFE_CONTEXT_CSS_TOKENS);

let modalElement: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let currentState: LifeContextDashboardState = {
  data: null,
  isLoading: false,
  error: null,
};

function buildStyles(): string {
  return `${getLifeContextLayoutStyles(LIFE_CONTEXT_CSS_TOKENS)}\n\n${getLifeContextCardStyles(LIFE_CONTEXT_CSS_TOKENS)}\n\n${getLifeContextEmptyStyles(LIFE_CONTEXT_CSS_TOKENS)}\n\n${getLifeContextStateStyles(LIFE_CONTEXT_CSS_TOKENS)}`;
}

export function initLifeContextDashboard(): void {
  if (!styleElement) {
    styleElement = document.createElement('style');
    styleElement.textContent = buildStyles();
    document.head.appendChild(styleElement);
    log.debug('Life context dashboard styles injected');
  }
}

export function showLifeContextDashboard(data?: LifeContextSnapshot): void {
  if (data) {
    currentState = { data, isLoading: false, error: null };
  }

  if (!modalElement) {
    modalElement = document.createElement('div');
    modalElement.className = 'life-context-modal-overlay';
    modalElement.innerHTML = renderLifeContextModal(currentState, TRIGGER_CATEGORY_CONFIG);
    document.body.appendChild(modalElement);

    modalElement.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (
        target.classList.contains('life-context-modal-backdrop') ||
        target.closest('[data-action="close"]')
      ) {
        hideLifeContextDashboard();
      }
    });

    modalElement.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideLifeContextDashboard();
      }
    });

    modalElement.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (target.closest('[data-action="start-conversation"]')) {
        hideLifeContextDashboard();
        window.dispatchEvent(new CustomEvent('ferni:request-connect'));
      }
    });
  } else {
    modalElement.innerHTML = renderLifeContextModal(currentState, TRIGGER_CATEGORY_CONFIG);
  }

  requestAnimationFrame(() => {
    modalElement?.classList.add('visible');
    const closeBtn = modalElement?.querySelector<HTMLButtonElement>('.life-context-modal__close');
    closeBtn?.focus();
  });

  log.debug('Life context dashboard shown');
}

export function hideLifeContextDashboard(): void {
  if (modalElement) {
    modalElement.classList.remove('visible');
    setTimeout(() => {
      modalElement?.remove();
      modalElement = null;
    }, 300); // Match transition duration
  }
  window.dispatchEvent(new CustomEvent('ferni:life-context-hidden')); // ends the live stream
}

export function updateLifeContextDashboard(data: LifeContextSnapshot): void {
  currentState = { data, isLoading: false, error: null };
  if (modalElement) {
    const content = modalElement.querySelector('.life-context-modal__content');
    if (content) {
      content.innerHTML = renderLifeContextContent(currentState, TRIGGER_CATEGORY_CONFIG);
    }
    const footer = modalElement.querySelector('.life-context-modal__footer-info');
    if (footer) {
      footer.textContent = `Updated ${formatTimestamp(new Date(data.timestamp))}`;
    }
  }
}

export function setLifeContextLoading(isLoading: boolean): void {
  currentState = { ...currentState, isLoading, error: null };
  if (modalElement) {
    const content = modalElement.querySelector('.life-context-modal__content');
    if (content) {
      content.innerHTML = renderLifeContextContent(currentState, TRIGGER_CATEGORY_CONFIG);
    }
  }
}

export function setLifeContextError(error: string): void {
  currentState = { ...currentState, isLoading: false, error };
  if (modalElement) {
    const content = modalElement.querySelector('.life-context-modal__content');
    if (content) {
      content.innerHTML = renderLifeContextContent(currentState, TRIGGER_CATEGORY_CONFIG);
    }
  }
}

export function getLifeContextState(): LifeContextDashboardState {
  return { ...currentState };
}

export default {
  init: initLifeContextDashboard,
  show: showLifeContextDashboard,
  hide: hideLifeContextDashboard,
  update: updateLifeContextDashboard,
  setLoading: setLifeContextLoading,
  setError: setLifeContextError,
  getState: getLifeContextState,
};
