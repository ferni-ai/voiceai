/**
 * Marketplace Tab Renderers
 *
 * Orchestrates rendering for the Discover, Installed, and My Creations tabs.
 *
 * @module marketplace/tab-renderers
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { listCustomAgents, type CustomAgent } from '../../services/custom-agent.service.js';
import { marketplaceService, type MarketplaceAgent } from '../../services/marketplace.service.js';
import { isFullTeamUnlocked } from '../../services/team-unlock.service.js';
import { createLogger } from '../../utils/logger.js';
import { attachCreationsListeners } from './creations-actions.js';
import { buildCreationsHtml } from './creations-view.js';
import { renderAgentCards, renderAgentGrid } from './discover-grid.js';
import { runtimeState, showEmpty } from './runtime-state.js';
import { renderTeamLockedMessage, renderTeamNarrative } from './team-section.js';

const log = createLogger('Marketplace');

/** Render the browse tab content. */
export async function renderBrowseTab(): Promise<void> {
  if (!isFullTeamUnlocked()) {
    await renderTeamLockedMessage();
    return;
  }

  let agents: MarketplaceAgent[];

  if (runtimeState.searchQuery) {
    agents = await marketplaceService.searchAgents(runtimeState.searchQuery);
  } else if (runtimeState.currentCategory) {
    agents = await marketplaceService.getAgentsByCategory(runtimeState.currentCategory);
  } else {
    agents = await marketplaceService.getAvailableAgents();
  }

  const installedIds = marketplaceService.getInstalledAgentIds();

  if (agents.length === 0) {
    showEmpty(!runtimeState.searchQuery && !runtimeState.currentCategory);
    return;
  }

  renderAgentGrid(
    agents.map((agent) => ({
      ...agent,
      isInstalled: installedIds.has(agent.id),
    }))
  );
}

/** Render the installed tab content with "Meet the Team" narrative. */
export async function renderInstalledTab(): Promise<void> {
  const installed = marketplaceService.getInstalledAgents();
  const registry = await marketplaceService.fetchRegistry();
  const teamUnlocked = isFullTeamUnlocked();

  const grid = runtimeState.modal?.querySelector('.marketplace-grid');
  const empty = runtimeState.modal?.querySelector('.marketplace-empty') as HTMLElement | null;

  if (!grid) return;
  if (empty) empty.style.display = 'none';

  let html = renderTeamNarrative();

  if (installed.length > 0) {
    const agents = installed
      .map((installedAgent) => {
        const marketplaceAgent = registry.agents.find((a) => a.id === installedAgent.id);
        return marketplaceAgent
          ? {
              ...marketplaceAgent,
              isInstalled: true,
              installedAt: installedAgent.installed_at,
            }
          : null;
      })
      .filter(Boolean) as (MarketplaceAgent & { isInstalled: boolean; installedAt: string })[];

    if (agents.length > 0) {
      if (teamUnlocked) {
        html += `<div class="team-section-divider"><span>${t('marketplace.installedCoaches')}</span></div>`;
        html += renderAgentCards(agents);
      } else {
        html += `
          <div class="team-section-divider"><span>${t('marketplace.installedCoachesLocked')}</span></div>
          <div class="installed-agents-locked">
            <p class="installed-agents-locked-message">
              ${t('marketplace.installedLockedMessage', { coaches: `<strong>${tp('marketplace.coachCount', agents.length)}</strong>` })}
            </p>
          </div>
        `;
      }
    }
  }

  grid.innerHTML = html;
  grid.setAttribute('style', 'display: block;');
}

/** Render the "My Creations" tab showing custom agents. */
export async function renderCreationsTab(
  closeMarketplace: () => void,
  refreshContent: () => Promise<void>
): Promise<void> {
  const grid = runtimeState.modal?.querySelector('.marketplace-grid');
  const empty = runtimeState.modal?.querySelector('.marketplace-empty') as HTMLElement | null;

  if (!grid) return;
  if (empty) empty.style.display = 'none';

  let customAgents: CustomAgent[] = [];
  try {
    customAgents = await listCustomAgents();
  } catch (err) {
    log.debug('Failed to fetch custom agents (API may not be ready):', err);
  }

  grid.innerHTML = buildCreationsHtml(customAgents);
  grid.setAttribute('style', 'display: block;');

  attachCreationsListeners(grid, { closeMarketplace, refreshContent });
}
