/**
 * Marketplace Discover Grid & Agent Card Renderers
 *
 * Renders marketplace discover cards and grid layout.
 *
 * @module marketplace/discover-grid
 */

import { t } from '../../i18n/index.js';
import type { MarketplaceAgent } from '../../services/marketplace.service.js';
import { getCategoryGlow, getCategoryGradient } from './constants.js';
import { categoryLabel, runtimeState } from './runtime-state.js';

/** Extract up to 2 uppercase initials from an agent name. */
export function getAgentInitials(name: string): string {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

/** Render agent cards HTML (without the grid wrapper). */
export function renderAgentCards(agents: (MarketplaceAgent & { isInstalled: boolean })[]): string {
  return agents
    .map((agent, index) => {
      const initials = getAgentInitials(agent.name);
      const gradient = getCategoryGradient(agent.category);
      const glow = getCategoryGlow(agent.category);

      const stateClass = agent.isInstalled ? 'installed' : '';
      const badgeHtml = agent.isInstalled
        ? `<span class="agent-badge installed">${t('marketplace.agent.installed')}</span>`
        : '';
      const buttonHtml = agent.isInstalled
        ? `<button class="agent-action uninstall" data-agent-id="${agent.id}">${t('marketplace.agent.remove')}</button>`
        : `<button class="agent-action install" data-agent-id="${agent.id}">${t('marketplace.agent.addToTeam')}</button>`;

      const animationDelay = (index % 6) * 0.5;

      return `
    <article class="marketplace-agent discover-card ${stateClass}" data-agent-id="${agent.id}" data-category="${agent.category}" role="listitem" style="--stagger-delay: ${animationDelay}s;">
      <div class="discover-avatar-container">
        <div class="discover-avatar-ring" style="--avatar-glow: ${glow};"></div>
        <div class="discover-avatar-orb" style="background: ${gradient}; --avatar-glow: ${glow};">
          ${initials}
        </div>
      </div>
      <div class="discover-info">
        <h3 class="agent-name">${agent.name}</h3>
        <span class="agent-category" data-category="${agent.category}">${categoryLabel(agent.category)}</span>
        ${badgeHtml}
      </div>
      <p class="agent-description">${agent.short_description}</p>
      <div class="agent-tags">
        ${agent.tags
          .slice(0, 3)
          .map((tag) => `<span class="agent-tag">${tag}</span>`)
          .join('')}
      </div>
      <footer class="agent-footer">
        <span class="agent-author">${t('marketplace.agent.byAuthor', { author: agent.author })}</span>
        ${buttonHtml}
      </footer>
    </article>
    `;
    })
    .join('');
}

/** Render the agent grid (for browse tab). */
export function renderAgentGrid(agents: (MarketplaceAgent & { isInstalled: boolean })[]): void {
  const grid = runtimeState.modal?.querySelector('.marketplace-grid');
  if (!grid) return;

  grid.innerHTML = `<div class="agent-grid-wrapper">${renderAgentCards(agents)}</div>`;

  const empty = runtimeState.modal?.querySelector('.marketplace-empty') as HTMLElement | null;
  if (empty) empty.style.display = 'none';
  grid.setAttribute('style', 'display: grid;');
}
