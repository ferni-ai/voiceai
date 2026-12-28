/**
 * Marketplace Team Narrative, Locked Preview & Discover Grid Renderers
 *
 * Pure HTML builders and grid renderers for the Discover and Your Team tabs.
 *
 * @module marketplace/team-section
 */

import { formatNumber, t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { marketplaceService } from '../../services/marketplace.service.js';
import {
  rosterPreferences,
  type TeamMemberId as RosterTeamMemberId,
} from '../../services/roster-preferences.service.js';
import {
  getMemberStatus,
  isTeamMemberUnlocked,
  TEAM_MEMBERS,
  type TeamMemberId,
} from '../../services/team-unlock.service.js';
import { getPersonaGlow, getPersonaGradient } from './constants.js';
import { getAgentInitials } from './discover-grid.js';
import { categoryLabel, runtimeState, showEmpty } from './runtime-state.js';

/**
 * Render an employee card for the team narrative section.
 * Shows locked state indicator for team members not yet unlocked, and roster
 * management buttons for unlocked members.
 */
export function renderEmployeeCard(
  personaId: string,
  initials: string,
  name: string,
  role: string
): string {
  const gradient = getPersonaGradient(personaId);
  const glow = getPersonaGlow(personaId);
  const avatarStyle = `background: ${gradient}; --avatar-glow: ${glow}; --avatar-primary: var(--persona-primary);`;

  const isLocked = !isTeamMemberUnlocked(personaId as TeamMemberId);
  const status = getMemberStatus(personaId as TeamMemberId);
  const lockedClass = isLocked ? 'employee-card--locked' : '';
  const isInRoster =
    !isLocked && rosterPreferences.isMemberVisible(personaId as RosterTeamMemberId);

  const lockIcon = isLocked
    ? `<div class="employee-lock-indicator" aria-hidden="true">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
          <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
        </svg>
      </div>`
    : '';

  const progressRing =
    isLocked && status.progress > 0
      ? `<svg class="employee-progress-ring" viewBox="0 0 36 36">
          <circle cx="18" cy="18" r="15" fill="none" stroke="var(--color-border-subtle)" stroke-width="2"/>
          <circle cx="18" cy="18" r="15" fill="none" stroke="var(--persona-primary)" stroke-width="2"
            stroke-dasharray="${status.progress * 94}, 94"
            stroke-linecap="round"
            transform="rotate(-90 18 18)"/>
        </svg>`
      : '';

  const rosterActionHtml =
    !isLocked && personaId !== 'ferni'
      ? isInRoster
        ? `<button class="employee-roster-action employee-roster-action--remove" data-roster-action="remove" data-persona-id="${personaId}" aria-label="${t('marketplace.roster.removeFromRoster', { name })}">
          <svg class="roster-icon roster-icon--check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
          <svg class="roster-icon roster-icon--minus" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          <span class="roster-label">${t('marketplace.roster.inTeam')}</span>
          <span class="roster-label roster-label--hover">${t('marketplace.roster.remove')}</span>
        </button>`
        : `<button class="employee-roster-action employee-roster-action--add" data-roster-action="add" data-persona-id="${personaId}" aria-label="${t('marketplace.roster.addToTeam', { name })}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          <span>${t('marketplace.roster.add')}</span>
        </button>`
      : '';

  return `
    <div class="employee-card ${lockedClass}" data-persona="${personaId}" data-locked="${isLocked}" data-in-roster="${isInRoster}">
      <div class="employee-avatar-container">
        ${progressRing}
        <div class="employee-avatar${isLocked ? ' employee-avatar--locked' : ''}" style="${avatarStyle}">${initials}</div>
        ${lockIcon}
      </div>
      <span class="employee-name">${name}</span>
      <span class="employee-role">${role}</span>
      ${rosterActionHtml}
    </div>
  `;
}

/** Render the "Meet the Team" narrative section. */
export function renderTeamNarrative(): string {
  const getAvatarStyle = (personaId: string): string => {
    const gradient = getPersonaGradient(personaId);
    const glow = getPersonaGlow(personaId);
    return `background: ${gradient}; --avatar-glow: ${glow}; --avatar-primary: var(--persona-primary);`;
  };

  return `
    <section class="team-narrative">
      <div class="team-narrative-header">
        <h3 class="team-narrative-title">${t('marketplace.team.title')}</h3>
        <p class="team-narrative-subtitle">${t('marketplace.team.subtitle')}</p>
      </div>

      <div class="team-leadership">
        <div class="leadership-section">
          <span class="leadership-label">${t('marketplace.team.ceo')}</span>
          <div class="leadership-grid ceo">
            <div class="leader-card ceo-card">
              <div class="leader-avatar" data-persona="ferni" style="${getAvatarStyle('ferni')}">
                FN
              </div>
              <div class="leader-info">
                <h4 class="leader-name">Ferni</h4>
                <span class="leader-title">${t('marketplace.team.ferniRole')}</span>
                <p class="leader-bio">${t('marketplace.team.ferniDesc')}</p>
              </div>
            </div>
          </div>
        </div>

        <div class="leadership-section">
          <span class="leadership-label">${t('marketplace.team.coreTeam')}</span>
          <div class="leadership-grid employees">
            ${renderEmployeeCard('peter-john', 'PJ', 'Peter', t('marketplace.team.roles.peter'))}
            ${renderEmployeeCard('alex-chen', 'AC', 'Alex', t('marketplace.team.roles.alex'))}
            ${renderEmployeeCard('maya-santos', 'MS', 'Maya', t('marketplace.team.roles.maya'))}
            ${renderEmployeeCard('jordan-taylor', 'JT', 'Jordan', t('marketplace.team.roles.jordan'))}
            ${renderEmployeeCard('nayan-patel', 'NP', 'Nayan', t('marketplace.team.roles.nayan'))}
          </div>
        </div>
      </div>

      <p class="team-narrative-footer">
        ${t('marketplace.team.footer')}
      </p>
    </section>
  `;
}

/** Render a message explaining the marketplace is locked until the full team is unlocked. */
export async function renderTeamLockedMessage(): Promise<void> {
  const grid = runtimeState.modal?.querySelector('.marketplace-grid');
  const empty = runtimeState.modal?.querySelector('.marketplace-empty') as HTMLElement | null;

  if (!grid) return;
  if (empty) empty.style.display = 'none';

  const registry = await marketplaceService.fetchRegistry();
  if (registry.agents.length === 0) return showEmpty(true);
  const availableAgents = registry.agents.slice(0, 6);
  const totalAgentCount = registry.agents.length;

  const categories = [...new Set(registry.agents.map((a) => a.category))];
  const categoryLabels = categories.slice(0, 4).map((c) => categoryLabel(c));

  const memberProgressHtml = TEAM_MEMBERS.map((member) => {
    const status = getMemberStatus(member.id);
    const isUnlocked = status.unlocked;

    return `
      <div class="team-progress-member ${isUnlocked ? 'unlocked' : 'locked'}">
        <div class="team-progress-avatar" data-persona="${member.id}">
          ${member.displayName.slice(0, 2).toUpperCase()}
        </div>
        <span class="team-progress-name">${member.displayName}</span>
        ${
          isUnlocked
            ? '<svg class="team-progress-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>'
            : `<span class="team-progress-percent">${formatNumber(status.progress, { style: 'percent' })}</span>`
        }
      </div>
    `;
  }).join('');

  const previewCardsHtml = availableAgents
    .map((agent) => {
      const initials = getAgentInitials(agent.name);
      const gradient = getPersonaGradient(agent.id);

      return `
        <article class="marketplace-agent marketplace-agent--locked" data-agent-id="${agent.id}">
          <div class="agent-locked-overlay">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <div class="agent-header">
            <div class="agent-avatar" style="background: ${gradient};">
              ${initials}
            </div>
            <div class="agent-meta">
              <h3 class="agent-name">${agent.name}</h3>
              <span class="agent-category">${categoryLabel(agent.category)}</span>
            </div>
          </div>
          <p class="agent-description">${agent.short_description}</p>
          <div class="agent-tags">
            ${agent.tags
              .slice(0, 2)
              .map((tag) => `<span class="agent-tag">${tag}</span>`)
              .join('')}
          </div>
        </article>
      `;
    })
    .join('');

  const moreAgentsCount = totalAgentCount - availableAgents.length;

  grid.innerHTML = `
    <section class="marketplace-locked-section">
      <div class="marketplace-locked-header">
        <div class="marketplace-locked-icon">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
        </div>
        <div class="marketplace-locked-text">
          <h3 class="marketplace-locked-title">${t('marketplace.teamLocked.title')}</h3>
          <p class="marketplace-locked-subtitle">
            ${tp('marketplace.teamLocked.coachesWaiting', totalAgentCount)}
          </p>
        </div>
      </div>

      <div class="marketplace-locked-categories">
        ${categoryLabels.map((cat) => `<span class="locked-category-pill">${cat}</span>`).join('')}
        ${categories.length > 4 ? `<span class="locked-category-pill locked-category-more">${t('marketplace.teamLocked.moreCategories', { count: categories.length - 4 })}</span>` : ''}
      </div>

      <div class="marketplace-locked-progress">
        <p class="progress-label">${t('marketplace.teamLocked.unlockProgress')}</p>
        <div class="team-progress-grid">
          ${memberProgressHtml}
        </div>
      </div>
    </section>

    <div class="marketplace-preview-section">
      <div class="preview-header">
        <span class="preview-label">${t('marketplace.teamLocked.comingSoon')}</span>
        <span class="preview-hint">${t('marketplace.teamLocked.completeJourney')}</span>
      </div>
      <div class="marketplace-preview-grid">
        ${previewCardsHtml}
      </div>
      ${
        moreAgentsCount > 0
          ? `
        <div class="preview-more-hint">
          <span>${tp('marketplace.teamLocked.moreCoaches', moreAgentsCount, { categories: categories.length })}</span>
        </div>
      `
          : ''
      }
    </div>
  `;

  grid.setAttribute('style', 'display: block;');
}
