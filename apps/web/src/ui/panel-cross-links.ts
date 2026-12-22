/**
 * Shared warm cross-navigation bar for retrospective & insight panels
 * (Your Story, What I'm Noticing, Trust & Growth) leading to Your Day and What Ferni Knows.
 * Uses only design-system CSS custom properties (zero hard-coded design values).
 *
 * @module ui/panel-cross-links
 */

import { t } from '../i18n/index.js';
import { escapeHtml } from './trust-dashboard-data.js';

export type CrossPanelTarget = 'hub' | 'known' | 'your-story' | 'trust';

const STYLE_ID = 'panel-cross-links-styles';
const TARGET_META: Record<CrossPanelTarget, { labelKey: string; eventName: string }> = {
  hub: { labelKey: 'panelLinks.seePromisesInYourDay', eventName: 'ferni:open-hub' },
  known: { labelKey: 'panelLinks.reviewFactsInWhatFerniKnows', eventName: 'ferni:open-known' },
  'your-story': { labelKey: 'panelLinks.openYourStory', eventName: 'ferni:open-your-story' },
  trust: { labelKey: 'panelLinks.openTrustDashboard', eventName: 'ferni:open-trust-dashboard' },
};

const CROSS_LINKS_CSS = `
  .panel-cross-links {
    display: flex; flex-wrap: wrap; gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border-top: var(--space-px) solid var(--color-border-subtle);
    background: var(--color-background-secondary); flex-shrink: 0;
  }
  .panel-cross-links--inline { padding: var(--space-4) 0 0; margin-top: var(--space-6); background: transparent; }
  .panel-cross-links--footer { padding: 0; border-top: none; background: transparent; }
  .panel-cross-links__btn {
    display: inline-flex; align-items: center; min-height: var(--space-11);
    padding: var(--space-1_5) var(--space-3_5);
    background: var(--color-background-elevated);
    border: var(--space-px) solid var(--color-border-medium);
    border-radius: var(--radius-full); color: var(--color-accent-text);
    font-family: var(--font-body); font-size: var(--text-xs);
    font-weight: var(--font-weight-medium); cursor: pointer;
    transition: var(--transition-all-fast);
  }
  .panel-cross-links__btn:hover {
    background: var(--color-background-hover); color: var(--color-text-primary);
    border-color: var(--color-border-strong);
  }
  .panel-cross-links__btn:focus-visible {
    outline: var(--space-0_5) solid var(--color-utility-focus-ring); outline-offset: var(--space-0_5);
  }
`;

export function injectPanelCrossLinksStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CROSS_LINKS_CSS;
  document.head.appendChild(style);
}

/** Render a cross-navigation bar as HTML (for template-based panels). */
export function renderPanelCrossLinksHtml(
  targets: readonly CrossPanelTarget[],
  variant: 'bar' | 'footer' = 'bar'
): string {
  injectPanelCrossLinksStyles();
  const variantClass = variant === 'footer' ? ' panel-cross-links--footer' : '';
  const buttons = targets
    .map(
      (target) =>
        `<button type="button" class="panel-cross-links__btn" data-cross-nav="${target}">${escapeHtml(t(TARGET_META[target].labelKey))}</button>`
    )
    .join('');
  return `<nav class="panel-cross-links${variantClass}" aria-label="${escapeHtml(t('panelLinks.eyebrow'))}">${buttons}</nav>`;
}

/** Build a cross-navigation bar using pure DOM nodes (for DOM-built panels like Your Story). */
export function buildPanelCrossLinksElement(
  targets: readonly CrossPanelTarget[],
  onNavigate: () => void
): HTMLElement {
  injectPanelCrossLinksStyles();
  const nav = document.createElement('nav');
  nav.className = 'panel-cross-links panel-cross-links--inline';
  nav.setAttribute('aria-label', t('panelLinks.eyebrow'));
  for (const target of targets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'panel-cross-links__btn';
    btn.dataset.crossNav = target;
    btn.textContent = t(TARGET_META[target].labelKey);
    btn.addEventListener('click', () => {
      onNavigate();
      window.dispatchEvent(new CustomEvent(TARGET_META[target].eventName));
    });
    nav.appendChild(btn);
  }
  return nav;
}

/** Delegate clicks on `[data-cross-nav]` buttons inside `root`. */
export function bindPanelCrossLinks(root: ParentNode, onNavigate: () => void): void {
  root.querySelector('.panel-cross-links')?.addEventListener('click', (event) => {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-cross-nav]');
    const target = btn?.dataset.crossNav as CrossPanelTarget | undefined;
    if (!target || !(target in TARGET_META)) return;
    onNavigate();
    window.dispatchEvent(new CustomEvent(TARGET_META[target].eventName));
  });
}
