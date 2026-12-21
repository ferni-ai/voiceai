/**
 * Wellbeing Dashboard UI
 *
 * Thin facade orchestrating the "State of Me" modal lifecycle, caching,
 * and verbatim style assembly, delegating to ./wellbeing-dashboard/.
 */

import { formatDate, t } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import { fetchDashboardData } from './wellbeing-dashboard/data.js';
import { ICONS } from './wellbeing-dashboard/icons.js';
import { buildModalHtml, renderDashboardSections } from './wellbeing-dashboard/renderers.js';
import { getWellbeingEmptyFooterStyles } from './wellbeing-dashboard/styles-empty-footer.js';
import { getWellbeingEmptyStyles } from './wellbeing-dashboard/styles-empty.js';
import { getWellbeingMidnightStyles } from './wellbeing-dashboard/styles-midnight.js';
import { getWellbeingModalStyles } from './wellbeing-dashboard/styles-modal.js';
import { getWellbeingSectionsStyles } from './wellbeing-dashboard/styles-sections.js';
import {
  DIMENSION_NAME_KEYS,
  type Achievement,
  type DashboardData,
  type MoodCalendarEntry,
  type Prediction,
  type WellbeingCssTokens,
  type WellbeingData,
} from './wellbeing-dashboard/types.js';

export type { DimensionCard } from './wellbeing-cards.js';
export { DIMENSION_NAME_KEYS };
export type { Achievement, DashboardData, MoodCalendarEntry, Prediction, WellbeingData };

const log = createLogger('WellbeingDashboard');

const WELLBEING_CSS_TOKENS: WellbeingCssTokens = {
  cBgElev: '#FFFDFB', cMuted: '#9a8f85',
  cInk75: 'rgba(44, 37, 32, 0.75)', cInk08: 'rgba(44, 37, 32, 0.08)',
  cWarm10: 'rgba(112, 96, 90, 0.1)', cWarm08: 'rgba(112, 96, 90, 0.08)',
  cWarm05: 'rgba(112, 96, 90, 0.05)', cWarm03: 'rgba(112, 96, 90, 0.03)',
  cBlk04: 'rgba(0, 0, 0, 0.04)',
  cWht90: 'rgba(255, 255, 255, 0.9)', cWht60: 'rgba(255, 255, 255, 0.6)',
  cWht40: 'rgba(255, 255, 255, 0.4)', cWht10: 'rgba(255, 255, 255, 0.1)',
  cWht08: 'rgba(255, 255, 255, 0.08)', cWht06: 'rgba(255, 255, 255, 0.06)',
  cDrk95: 'rgba(30, 30, 35, 0.95)', cDrk80: 'rgba(30, 30, 35, 0.8)', cDrk60: 'rgba(25, 25, 30, 0.6)',
  cFrn80: 'rgba(74, 103, 65, 0.8)', cFrn20: 'rgba(74, 103, 65, 0.2)', cFrn10: 'rgba(74, 103, 65, 0.1)',
  cFrn08: 'rgba(74, 103, 65, 0.08)', cFrn05: 'rgba(74, 103, 65, 0.05)',
  cFrn04: 'rgba(74, 103, 65, 0.04)', cFrn03: 'rgba(74, 103, 65, 0.03)',
  cPtr08: 'rgba(58, 107, 115, 0.08)', cPtr05: 'rgba(58, 107, 115, 0.05)', cPtr03: 'rgba(58, 107, 115, 0.03)',
  cMya60: 'rgba(166, 122, 106, 0.6)', cMya30: 'rgba(166, 122, 106, 0.3)', cMya10: 'rgba(166, 122, 106, 0.1)',
  cMya08: 'rgba(166, 122, 106, 0.08)', cMya05: 'rgba(166, 122, 106, 0.05)',
  cMya04: 'rgba(166, 122, 106, 0.04)', cMya03: 'rgba(166, 122, 106, 0.03)',
  cNyn70: 'rgba(184, 149, 106, 0.7)', cNyn10: 'rgba(184, 149, 106, 0.1)', cNyn08: 'rgba(184, 149, 106, 0.08)',
  cNyn05: 'rgba(184, 149, 106, 0.05)', cNyn04: 'rgba(184, 149, 106, 0.04)', cNyn03: 'rgba(184, 149, 106, 0.03)',
  cJck80: 'rgba(154, 123, 90, 0.8)',
  cSge80: 'rgba(124, 179, 107, 0.8)', cSge20: 'rgba(124, 179, 107, 0.2)',
  cSge15: 'rgba(124, 179, 107, 0.15)', cSge08: 'rgba(124, 179, 107, 0.08)',
  cGld50: 'rgba(201, 162, 85, 0.5)', cGld25: 'rgba(201, 162, 85, 0.25)', cGld15: 'rgba(201, 162, 85, 0.15)',
  s1: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  s2: '0 2px 8px rgba(0, 0, 0, 0.04),\n      0 0 0 1px rgba(255, 255, 255, 0.4) inset',
  s3: '0 8px 24px rgba(0, 0, 0, 0.08),\n      0 0 0 1px rgba(255, 255, 255, 0.7) inset,\n      0 0 24px var(--_glow-color, rgba(74, 103, 65, 0.15))',
  s4: '0 4px 24px rgba(0, 0, 0, 0.04),\n      inset 0 1px 0 rgba(255, 255, 255, 0.8)',
  s5: '0 4px 24px rgba(0, 0, 0, 0.3),\n      0 0 0 1px rgba(255, 255, 255, 0.05) inset,\n      0 0 40px var(--_glow-color, rgba(74, 103, 65, 0.15))',
  s6: '0 12px 40px rgba(0, 0, 0, 0.4),\n      0 0 0 1px rgba(255, 255, 255, 0.1) inset,\n      0 0 60px var(--_glow-color, rgba(74, 103, 65, 0.3))',
  s7: '0 8px 32px rgba(0, 0, 0, 0.3),\n      inset 0 1px 0 rgba(255, 255, 255, 0.05)',
  ds1: 'drop-shadow(0 0 16px rgba(74, 103, 65, 0.3))',
  ds2: 'drop-shadow(0 0 6px currentColor)',
  ds3: 'drop-shadow(0 0 10px currentColor)',
  ds4: 'drop-shadow(0 0 16px rgba(74, 103, 65, 0.6))',
  ds5: 'drop-shadow(0 0 12px currentColor)',
  eGentle: 'var(--ease-gentle, cubic-bezier(0.25, 0.1, 0.25, 1))',
  dFast: 'var(--duration-fast, 100ms)', dNormal: 'var(--duration-normal, 200ms)',
  dSlow: 'var(--duration-slow, 300ms)', dEnt: 'var(--duration-entrance, 1000ms)',
  t0: '0s', t01: '0.1s', t02: '0.2s', t03: '0.3s', t04: '0.4s', t06: '0.6s', t09: '0.9s',
  t12: '1.2s', t15: '1.5s', t18: '1.8s', t2: '2s', t25: '2.5s', t3: '3s', t4: '4s', t15s: '15s',
  f10: '10px', f11: '11px', f12: '12px', f13: '13px', f14: '14px', f15: '15px',
  f16: '16px', f22: '22px', f24: '24px', f28: '28px', f48: '48px',
};

const WELLBEING_BTN_CSS = `  .wellbeing-btn {
    padding: var(--space-3, 12px) var(--space-5, 20px);
    border-radius: var(--radius-full, 9999px);
    font-size: 15px;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--duration-fast, 100ms) ease;
    border: none;
    background: var(--color-ferni);
    color: var(--color-ferni-on-primary);
  }`;

const WELLBEING_BTN_MIDNIGHT_CSS = `  [data-theme="midnight"] .wellbeing-btn {
    background: var(--color-accent-primary); /* light sage, so on-accent ink text */
    color: var(--color-text-on-accent);
  }`;

let modal: HTMLElement | null = null;
let data: DashboardData | null = null;
let dataCacheTime = 0;
const DATA_CACHE_TTL_MS = 2 * 60 * 1000; // 2 minute cache
let isLoading = false;
let loadError = false;

function isCacheValid(): boolean {
  return data !== null && Date.now() - dataCacheTime < DATA_CACHE_TTL_MS;
}

function buildWellbeingStyles(): string {
  return [
    getWellbeingModalStyles(WELLBEING_CSS_TOKENS),
    getWellbeingSectionsStyles(WELLBEING_CSS_TOKENS),
    getWellbeingEmptyStyles(WELLBEING_CSS_TOKENS),
    getWellbeingEmptyFooterStyles(WELLBEING_CSS_TOKENS, WELLBEING_BTN_CSS),
    getWellbeingMidnightStyles(WELLBEING_CSS_TOKENS, WELLBEING_BTN_MIDNIGHT_CSS),
  ].join('\n');
}

export function initWellbeingDashboard(): void {
  cleanupWellbeingDashboard();
  const styleEl = document.createElement('style');
  styleEl.id = 'wellbeing-dashboard-styles';
  styleEl.textContent = buildWellbeingStyles();
  document.head.appendChild(styleEl);
  log.debug('Wellbeing dashboard initialized');
}

export function cleanupWellbeingDashboard(): void {
  document.getElementById('wellbeing-dashboard-styles')?.remove();
  document.querySelector('.wellbeing-modal-overlay')?.remove();
  modal = null;
  data = null;
}

export async function showWellbeingDashboard(): Promise<void> {
  if (!modal) createModal();
  modal?.classList.add('visible');
  document.body.style.overflow = 'hidden';
  await loadData();
}

export function hideWellbeingDashboard(): void {
  if (!modal) return;
  modal.classList.remove('visible');
  document.body.style.overflow = '';
  // Remove modal after animation completes; keep data cached until TTL expiry
  setTimeout(() => {
    modal?.remove();
    modal = null;
  }, 300); // Match --duration-slow
}

function createModal(): void {
  modal = document.createElement('div');
  modal.className = 'wellbeing-modal-overlay';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-labelledby', 'wellbeing-title');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = buildModalHtml();
  modal.querySelector('.wellbeing-modal-backdrop')?.addEventListener('click', hideWellbeingDashboard);
  modal.querySelector('.wellbeing-modal__close')?.addEventListener('click', hideWellbeingDashboard);
  modal.querySelector('[data-action="close"]')?.addEventListener('click', hideWellbeingDashboard);
  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideWellbeingDashboard();
  });
  document.body.appendChild(modal);
}

function renderEmptyState(): string {
  return `
    <div class="wellbeing-empty">
      <div class="wellbeing-empty__hero">
        <div class="wellbeing-empty__icon">${ICONS.heart}</div>
        <div class="wellbeing-empty__text">
          <h3 class="wellbeing-empty__title">${t('wellbeing.emptyTitle')}</h3>
          <p class="wellbeing-empty__subtitle">${t('wellbeing.emptySubtitle')}</p>
        </div>
      </div>

      <div class="wellbeing-empty__vision">
        ${t('wellbeing.emptyVision')}
      </div>

      <div class="wellbeing-empty__cta">
        <button type="button" class="wellbeing-btn" data-action="start-conversation">
          ${t('wellbeing.talkToFerni')}
        </button>
      </div>
    </div>
  `;
}

async function loadData(): Promise<void> {
  loadError = false;
  if (isCacheValid()) {
    renderContent();
    renderFooter();
    return;
  }

  isLoading = true;
  renderContent();

  try {
    data = await fetchDashboardData();
    dataCacheTime = Date.now();
  } catch {
    loadError = true;
    data = null;
  }
  isLoading = false;
  renderContent();
  renderFooter();
}

function renderContent(): void {
  const content = document.getElementById('wellbeing-content');
  if (!content) return;

  if (isLoading) {
    content.innerHTML = `
      <div class="wellbeing-loading">
        <div class="wellbeing-spinner"></div>
      </div>
    `;
    return;
  }

  if (loadError) {
    content.innerHTML = `
      <div class="wellbeing-error" style="text-align: center; padding: var(--space-8, 32px); color: var(--color-text-muted, ${WELLBEING_CSS_TOKENS.cMuted});">
        ${t('wellbeing.couldntLoadData')} <button type="button" class="wellbeing-btn" style="margin-top: var(--space-4);">${t('wellbeing.tryAgain')}</button>
      </div>
    `;
    content.querySelector('button')?.addEventListener('click', () => {
      void loadData();
    });
    return;
  }

  if (!data) {
    content.innerHTML = renderEmptyState();
    content.querySelector('[data-action="start-conversation"]')?.addEventListener('click', () => {
      hideWellbeingDashboard();
      window.dispatchEvent(
        new CustomEvent('ferni:start-conversation', {
          detail: { personaId: 'ferni' },
        })
      );
    });
    return;
  }

  content.innerHTML = renderDashboardSections(data, WELLBEING_CSS_TOKENS.f13);
}

function renderFooter(): void {
  const footerInfo = document.getElementById('wellbeing-footer-info');
  if (!footerInfo || !data) return;

  footerInfo.textContent = t('wellbeing.lastUpdated', {
    date: formatDate(new Date(data.lastUpdated)),
  });
}

export const wellbeingDashboard = {
  init: initWellbeingDashboard,
  cleanup: cleanupWellbeingDashboard,
  show: showWellbeingDashboard,
  hide: hideWellbeingDashboard,
};

export default wellbeingDashboard;
