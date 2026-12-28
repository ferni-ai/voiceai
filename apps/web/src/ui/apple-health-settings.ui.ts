/**
 * Apple Health Settings UI
 *
 * Thin facade orchestrating the Apple Health modal lifecycle and API calls,
 * delegating DOM helpers, views, and styles to ./apple-health-settings/.
 *
 * @module ui/apple-health-settings
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { asModalDialog } from '../utils/accessibility.js';
import { apiDelete, apiGet } from '../utils/api.js';
import { createElement, createIcon } from './apple-health-settings/dom-helpers.js';
import {
  renderConnectedView,
  renderLoadingView,
  renderNotConnectedView,
} from './apple-health-settings/render-views.js';
import { getAppleHealthLayoutStyles } from './apple-health-settings/styles-layout.js';
import { getAppleHealthMetricsStyles } from './apple-health-settings/styles-metrics.js';
import type {
  AppleHealthCssTokens,
  AppleHealthSettingsCallbacks,
  AppleHealthStatus,
  AppleHealthSummary,
} from './apple-health-settings/types.js';
import { toast } from './whisper.ui.js';

const APPLE_HEALTH_CSS_TOKENS: AppleHealthCssTokens = {
  cBackdrop: 'rgba(44, 37, 32, 0.4)',
  cBgElevated: 'var(--color-background-elevated, #fffdfb)',
  cBorder08: 'rgba(44, 37, 32, 0.08)',
  cBrandPrimary: '#ff2d55',
  cBrandSecondary: '#ff6b8a',
  cTextPrimary: 'var(--color-text-primary, #2c2520)',
  cBgTertiary: 'var(--color-background-tertiary, #ebe6df)',
  cBrandPrimary20: '#ff2d5520',
  cBrandSecondary20: '#ff6b8a20',
  cBgSecondary: 'var(--color-background-secondary, #f5f2ed)',
  cBrandPrimary30: '#ff2d5530',
  cBrandSecondary30: '#ff6b8a30',
  animSpin: 'apple-health-spin 1s linear infinite',
  cErrorBg: 'rgba(220, 53, 69, 0.1)',
  cDarkElevated: 'var(--color-background-elevated, #504540)',
  cDarkTextPrimary: 'var(--color-text-primary, #faf6f0)',
  cDarkBgSecondary: 'var(--color-background-secondary, #1e1a16)',
};

let container: HTMLElement | null = null;
let releaseEscape: (() => void) | null = null;
let styleElement: HTMLStyleElement | null = null;
let callbacks: AppleHealthSettingsCallbacks = {};
let _isLoading = false;

function injectStyles(): void {
  if (styleElement) return;

  styleElement = document.createElement('style');
  styleElement.textContent =
    getAppleHealthLayoutStyles(APPLE_HEALTH_CSS_TOKENS) +
    getAppleHealthMetricsStyles(APPLE_HEALTH_CSS_TOKENS);
  document.head.appendChild(styleElement);
}

function getContentElement(): Element | null {
  return container?.querySelector('.apple-health-settings__content') ?? null;
}

function renderNotConnected(): void {
  const content = getContentElement();
  if (content) renderNotConnectedView(content);
}

function renderConnectedState(
  status: AppleHealthStatus,
  summary: AppleHealthSummary | null
): void {
  const content = getContentElement();
  if (!content) return;
  renderConnectedView(content, status, summary, {
    onRefresh: () => {
      void handleRefresh();
    },
    onDisconnect: () => {
      void handleDisconnect();
    },
  });
}

function renderLoading(): void {
  const content = getContentElement();
  if (content) renderLoadingView(content);
}

async function handleRefresh(): Promise<void> {
  const refreshBtn = container?.querySelector('.apple-health-settings__refresh');
  if (refreshBtn) {
    refreshBtn.classList.add('apple-health-settings__refresh--spinning');
  }

  await loadStatus();

  if (refreshBtn) {
    refreshBtn.classList.remove('apple-health-settings__refresh--spinning');
  }
}

async function handleDisconnect(): Promise<void> {
  if (!confirm('Disconnect Apple Health?')) return;

  _isLoading = true;
  renderLoading();

  try {
    if (!(await apiDelete('/api/apple-health/disconnect')).ok) {
      throw new Error('Disconnect failed');
    }
    toast.success(t('toasts.appleHealthDisconnected'));
    callbacks.onDisconnected?.();
    renderNotConnected();
  } catch {
    toast.error(t('toasts.couldNotDisconnect'));
    await loadStatus();
  } finally {
    _isLoading = false;
  }
}

async function loadStatus(): Promise<void> {
  _isLoading = true;
  renderLoading();

  try {
    const [statusResponse, summaryResponse] = await Promise.all([
      apiGet<AppleHealthStatus>('/api/apple-health/status'),
      apiGet<AppleHealthSummary>('/api/apple-health/summary'),
    ]);

    if (!statusResponse.ok) {
      throw new Error(statusResponse.error ?? 'Failed to load status');
    }

    const status = statusResponse.data;
    if (status?.connected) {
      renderConnectedState(status, summaryResponse.ok ? summaryResponse.data || null : null);
    } else {
      renderNotConnected();
    }
  } catch {
    renderNotConnected();
  } finally {
    _isLoading = false;
  }
}

export async function showAppleHealthSettings(): Promise<void> {
  if (container) return;

  injectStyles();

  const el = (container = createElement('div', { className: 'apple-health-settings' }));
  releaseEscape = asModalDialog(
    el,
    { label: t('menu.items.appleHealth') },
    () => el.classList.contains('apple-health-settings--visible'),
    hideAppleHealthSettings
  );

  const backdrop = createElement('div', { className: 'apple-health-settings__backdrop' });
  backdrop.addEventListener('click', hideAppleHealthSettings);
  container.appendChild(backdrop);

  const panel = createElement('div', { className: 'apple-health-settings__panel' });
  const header = createElement('div', { className: 'apple-health-settings__header' });

  const titleDiv = createElement('div', { className: 'apple-health-settings__title' });
  const titleIconDiv = createElement('div', { className: 'apple-health-settings__title-icon' });
  const heartIcon = createIcon('heart');
  if (heartIcon) titleIconDiv.appendChild(heartIcon);
  titleDiv.appendChild(titleIconDiv);
  titleDiv.appendChild(createElement('h2', { textContent: 'Apple Health' }));
  header.appendChild(titleDiv);

  const closeBtn = createElement('button', {
    className: 'apple-health-settings__close',
    attributes: { 'aria-label': 'Close' },
  });
  const closeIcon = createIcon('close');
  if (closeIcon) closeBtn.appendChild(closeIcon);
  closeBtn.addEventListener('click', hideAppleHealthSettings);
  header.appendChild(closeBtn);

  panel.appendChild(header);
  panel.appendChild(createElement('div', { className: 'apple-health-settings__content' }));
  container.appendChild(panel);
  document.body.appendChild(container);

  requestAnimationFrame(() => {
    container?.classList.add('apple-health-settings--visible');
  });

  await loadStatus();
}

export function hideAppleHealthSettings(): void {
  if (!container) return;

  releaseEscape?.();
  container.classList.remove('apple-health-settings--visible');
  callbacks.onClose?.();

  setTimeout(() => {
    container?.remove();
    container = null;
  }, DURATION.NORMAL);
}

export function setAppleHealthSettingsCallbacks(cbs: AppleHealthSettingsCallbacks): void {
  callbacks = cbs;
}

export default {
  show: showAppleHealthSettings,
  hide: hideAppleHealthSettings,
  setCallbacks: setAppleHealthSettingsCallbacks,
};
