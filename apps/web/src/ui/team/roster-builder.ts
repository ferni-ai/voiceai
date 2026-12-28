import { isPanelVisible } from '../../config/menu-visibility.js';
import { getPersona } from '../../config/personas.js';
import { t } from '../../i18n/index.js';
import { fetchAgents } from '../../services/agents.service.js';
import * as marketplaceService from '../../services/marketplace.service.js';
import { rosterPreferences } from '../../services/roster-preferences.service.js';
import { isFullTeamUnlocked, TEAM_MEMBERS } from '../../services/team-unlock.service.js';
import { appState } from '../../state/app.state.js';
import type { PersonaId, SpeakerId } from '../../types/persona.js';
import { createLogger } from '../../utils/logger.js';
import { captureRosterLayout, playRosterFlip } from '../roster-motion.js';
import { isRosterStable, orderRoster } from '../roster-order.js';
import {
  addMarketplaceButton,
  attachAddableMemberListener,
  attachMarketplaceAgentListeners,
  createAddableTeamMemberElement,
  createMarketplaceAgentElement,
  createTeamMemberElement,
  getAddableMemberIds,
} from './member-elements.js';
import {
  attachEventListenersToElement,
  handleDroppedAgent,
  revealRosterWhenReady,
} from './roster-events.js';
import { getRosterContainer, teamMemberElements } from './state.js';

export { attachEventListenersToElement, revealRosterWhenReady };

const log = createLogger('TeamUI');

let usingDynamicAgents = false;

export function isDynamicAgentsEnabled(): boolean {
  return usingDynamicAgents;
}

export function markActiveTeamMember(personaId: SpeakerId): SpeakerId | null {
  let previousActiveId: SpeakerId | null = null;
  for (const [id, element] of teamMemberElements.entries()) {
    if (element.classList.contains('active') && id !== personaId) previousActiveId = id;
    const isActive = id === personaId;
    element.classList.toggle('active', isActive);
    element.setAttribute('aria-pressed', String(isActive));
    if (isActive) element.setAttribute('aria-current', 'true');
    else element.removeAttribute('aria-current');
  }
  return previousActiveId;
}

export function buildTeamRoster(): void {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer) return;

  loadDynamicAgents().catch((err) => {
    log.warn('Failed to load dynamic agents, using static HTML:', err);
    attachEventListenersToExistingElements();
  });
}

export async function loadDynamicAgents(): Promise<void> {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer) return;

  rosterContainer.classList.add('roster-loading');

  try {
    const agents = await fetchAgents();

    if (agents.length === 0) {
      throw new Error('No agents returned from API');
    }

    const stable = isRosterStable();
    const agentById = new Map(agents.map((a) => [a.id, a]));
    const coordinator = agents.find((a) => a.isCoordinator)?.id ?? 'ferni';
    const visible = [coordinator, ...rosterPreferences.getVisibleMembers()].filter((id) =>
      agentById.has(id)
    );
    const slots = orderRoster({
      canonical: [coordinator, ...TEAM_MEMBERS.map((m) => m.id)],
      visible,
      addable: getAddableMemberIds(),
      stable,
    });
    const layoutBefore =
      stable && rosterContainer.childElementCount > 0 ? captureRosterLayout(rosterContainer) : null;

    teamMemberElements.clear();
    rosterContainer.innerHTML = '';
    for (const [i, slot] of slots.entries()) {
      const agent = agentById.get(slot.id);
      const member = TEAM_MEMBERS.find((m) => m.id === slot.id);
      if (slot.state === 'addable') {
        if (!member) continue;
        const element = createAddableTeamMemberElement(member, agent);
        rosterContainer.appendChild(element);
        attachAddableMemberListener(element, member);
      } else if (agent) {
        const element = createTeamMemberElement(agent);
        rosterContainer.appendChild(element);
        teamMemberElements.set(agent.id as PersonaId, element);
        attachEventListenersToElement(element, agent.id as PersonaId);
      }
      if (i === 0 && slots.length > 1) {
        const divider = document.createElement('span');
        divider.className = 'team-divider';
        rosterContainer.appendChild(divider);
      }
    }

    markActiveTeamMember(appState.get('activePersona').id);
    if (layoutBefore) {
      rosterContainer.classList.add('roster-settled');
      playRosterFlip(rosterContainer, layoutBefore);
    }

    loadInstalledMarketplaceAgents();
    addMarketplaceButton();

    usingDynamicAgents = true;
    log.debug('Rendered roster:', slots.map((x) => `${x.id}:${x.state}`).join(' '));

    rosterContainer.classList.remove('roster-loading');
    rosterContainer.classList.add('entrance-roster');
    revealRosterWhenReady(rosterContainer);
  } catch (err) {
    log.warn('Dynamic agent loading failed:', err);
    rosterContainer.classList.remove('roster-loading');
    throw err;
  }
}

export function loadInstalledMarketplaceAgents(): void {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer || !isPanelVisible('marketplace')) return;

  const installed = marketplaceService.getInstalledAgents();
  if (installed.length === 0) return;

  if (!isFullTeamUnlocked()) {
    log.debug('Marketplace agents hidden - full team not yet unlocked');
    return;
  }

  const divider = document.createElement('span');
  divider.className = 'team-divider team-divider--marketplace';
  divider.setAttribute('data-label', 'installed');
  rosterContainer.appendChild(divider);

  for (const installedAgent of installed) {
    const element = createMarketplaceAgentElement(installedAgent);
    rosterContainer.appendChild(element);
    teamMemberElements.set(installedAgent.id as PersonaId, element);
    attachMarketplaceAgentListeners(element, installedAgent);
  }

  log.debug('Loaded installed marketplace agents:', installed.length);
}

export function attachEventListenersToExistingElements(): void {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer) return;

  teamMemberElements.clear();
  const existingElements = rosterContainer.querySelectorAll('.team-member');

  for (const element of existingElements) {
    const personaId = element.getAttribute('data-persona-id') as PersonaId | null;
    if (!personaId) continue;

    const htmlElement = element as HTMLElement;
    teamMemberElements.set(personaId, htmlElement);

    const persona = getPersona(personaId);
    htmlElement.setAttribute('role', 'button');
    htmlElement.setAttribute('tabindex', '0');
    htmlElement.setAttribute('aria-label', t('teamRoster.switchTo', { name: persona.name }));
    htmlElement.setAttribute('aria-pressed', 'false');

    attachEventListenersToElement(htmlElement, personaId);
  }

  revealRosterWhenReady(rosterContainer);
  usingDynamicAgents = false;
  log.debug('Attached listeners to existing elements:', existingElements.length);
}

export function handleAgentDropped(agentId: string): void {
  handleDroppedAgent(agentId, () => {
    void loadDynamicAgents().catch((err) => {
      log.warn('Failed to refresh roster after removal:', err);
    });
  });
}

export async function refreshMarketplaceAgents(): Promise<void> {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer) return;

  const existingAgents = rosterContainer.querySelectorAll('[data-marketplace-agent="true"]');
  const existingDivider = rosterContainer.querySelector('.team-divider--marketplace');

  existingAgents.forEach((el) => {
    const id = el.getAttribute('data-persona-id');
    if (id) teamMemberElements.delete(id as PersonaId);
    el.remove();
  });
  existingDivider?.remove();

  document.getElementById('marketplaceBtn')?.remove();

  loadInstalledMarketplaceAgents();
  addMarketplaceButton();

  log.debug('Refreshed marketplace agents in roster');
}
