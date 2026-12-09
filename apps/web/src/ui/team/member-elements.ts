import { DURATION } from '../../config/animation-constants.js';
import { isPanelVisible } from '../../config/menu-visibility.js';
import { getPersonaColorConfig } from '../../config/persona-colors.js';
import { t } from '../../i18n/index.js';
import type { ApiAgent } from '../../services/agents.service.js';
import type * as marketplaceService from '../../services/marketplace.service.js';
import {
  getMemberStatus,
  isTeamMemberUnlocked,
  type TeamMemberId as UnlockTeamMemberId,
} from '../../services/team-unlock.service.js';
import { addListener } from '../../utils/dom.js';
import { createLogger } from '../../utils/logger.js';
import { openMarketplace } from '../lazy-screens.js';
import { applyLockState } from '../team-lock-state.js';
import { createAvatarEyesSVG, getFirstName } from './member-eyes.js';
import { cleanupFunctions, trackedTimeout } from './state.js';

export {
  addMarketplaceButton,
  attachAddableMemberListener,
  createAddableTeamMemberElement,
  createAvatarEyesSVG,
  getAddableMemberIds,
  getFirstName,
} from './member-eyes.js';

const log = createLogger('TeamUI');

export function createMarketplaceAgentElement(
  agent: marketplaceService.InstalledAgent
): HTMLElement {
  const manifest = agent.manifest ?? {};
  const element = document.createElement('div');

  const manifestIdentity = (manifest as { identity?: { name?: string } })?.identity;
  const name =
    manifestIdentity?.name ||
    agent.id
      .split('-')
      .map((w) => (w[0] ?? '').toUpperCase() + w.slice(1))
      .join(' ');
  const initials = name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const displayName = getFirstName(name);

  element.className = 'team-member team-member--marketplace-agent';
  element.setAttribute('data-persona-id', agent.id);
  element.setAttribute('data-marketplace-agent', 'true');
  element.setAttribute('role', 'button');
  element.setAttribute('tabindex', '0');
  element.setAttribute('aria-label', t('teamRoster.talkToDragRemove', { name }));
  element.setAttribute('aria-pressed', 'false');
  element.setAttribute('draggable', 'true');

  const marketplaceInfo = (manifest as { marketplace?: { colors?: { gradient?: string } } })
    ?.marketplace;
  const gradient =
    marketplaceInfo?.colors?.gradient ||
    'linear-gradient(135deg, var(--color-natural-stone, #7a6f63), var(--color-natural-wood, #9a8f82))';

  element.innerHTML = `
    <div class="team-avatar-container">
      <div class="team-avatar-ring"></div>
      <div class="team-avatar" style="--persona-gradient: ${gradient};">
        ${initials}
      </div>
    </div>
    <span class="team-name">${displayName}</span>
    <span class="drag-hint" aria-hidden="true">${t('teamRoster.dragToRemove')}</span>
  `;

  return element;
}

export function attachMarketplaceAgentListeners(
  element: HTMLElement,
  agent: marketplaceService.InstalledAgent
): void {
  const name = agent.manifest?.identity?.name || agent.id;

  cleanupFunctions.push(
    addListener(element, 'click', (e) => {
      e.stopPropagation();
      if (!isPanelVisible('marketplace')) return;
      log.debug('Clicked marketplace agent:', name);

      element.classList.add('team-member--clicked');
      trackedTimeout(() => element.classList.remove('team-member--clicked'), DURATION.SLOW);
      void openMarketplace();
    })
  );

  cleanupFunctions.push(
    addListener(element, 'dragstart', (e) => {
      if (!e.dataTransfer) return;

      e.dataTransfer.setData('text/plain', agent.id);
      e.dataTransfer.effectAllowed = 'move';
      element.classList.add('team-member--dragging');

      const avatarEl = element.querySelector('.team-avatar') as HTMLElement | null;
      if (avatarEl) {
        const clone = avatarEl.cloneNode(true) as HTMLElement;
        clone.style.cssText = `
          position: absolute;
          top: -1000px;
          width: 48px;
          height: 48px;
          border-radius: 50%;
          background: ${avatarEl.style.getPropertyValue('--persona-gradient') || 'linear-gradient(135deg, var(--color-natural-stone, #7a6f63), var(--color-natural-wood, #9a8f82))'};
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 600;
          color: var(--persona-text, white);
          font-size: var(--text-sm, 14px);
        `;
        document.body.appendChild(clone);
        e.dataTransfer.setDragImage(clone, 24, 24);
        requestAnimationFrame(() => clone.remove());
      }
    })
  );

  cleanupFunctions.push(
    addListener(element, 'dragend', () => {
      element.classList.remove('team-member--dragging');
    })
  );
}

export function createTeamMemberElement(agent: ApiAgent): HTMLElement {
  const element = document.createElement('div');

  const isLocked = !agent.isCoordinator && !isTeamMemberUnlocked(agent.id as UnlockTeamMemberId);
  const memberStatus = getMemberStatus(agent.id as UnlockTeamMemberId);

  const classes = ['team-member'];
  if (agent.isCoordinator) classes.push('team-member--coach');
  if (isLocked) classes.push('team-member--locked');
  if (memberStatus.progress >= 0.8 && isLocked) classes.push('team-member--almost-unlocked');

  element.className = classes.join(' ');
  element.setAttribute('data-persona-id', agent.id);
  element.setAttribute('data-locked', isLocked.toString());
  element.setAttribute('role', 'button');
  element.setAttribute('tabindex', '0');

  const canDragToRemove = !agent.isCoordinator && !isLocked;
  if (canDragToRemove) {
    element.setAttribute('draggable', 'true');
    element.setAttribute('data-core-team', 'true');
  }

  const ariaLabel = isLocked
    ? t('teamRoster.lockedAria', { name: agent.name })
    : canDragToRemove
      ? t('teamRoster.talkToDragRemoveRoster', { name: agent.name })
      : t('teamRoster.talkTo', { name: agent.name });
  element.setAttribute('aria-label', ariaLabel);
  element.setAttribute('aria-pressed', 'false');

  const colors = agent.colors || getPersonaColorConfig(agent.id);
  const gradient =
    colors?.gradient ||
    `linear-gradient(135deg, ${colors?.secondary || 'var(--persona-secondary, #3d5a35)'}, ${colors?.primary || 'var(--persona-primary, #4a6741)'})`;

  const displayName = getFirstName(agent.name);
  const mysteryIndicator = isLocked
    ? `<div class="team-mystery-indicator" aria-hidden="true">?</div>`
    : '';

  const progressPercent = Math.round(memberStatus.progress * 100);
  const progressHint =
    isLocked && memberStatus.progress > 0
      ? `<div class="team-progress-hint">${t('teamRoster.percentDiscovered', { percent: progressPercent })}</div>`
      : isLocked
        ? `<div class="team-progress-hint">${t('teamRoster.keepChattingToMeet', { name: displayName })}</div>`
        : '';

  const progressRing =
    isLocked && memberStatus.progress > 0
      ? `
    <svg class="team-progress-ring" viewBox="0 0 36 36">
      <circle cx="18" cy="18" r="16" fill="none" stroke="var(--color-border-subtle, rgba(255,255,255,0.1))" stroke-width="2"/>
      <circle cx="18" cy="18" r="16" fill="none" stroke="var(--persona-primary, #4a6741)" stroke-width="2"
        stroke-dasharray="${memberStatus.progress * 100}, 100"
        stroke-linecap="round"
        transform="rotate(-90 18 18)"/>
    </svg>
  `
      : '';

  const avatarContainer = document.createElement('div');
  avatarContainer.className = 'team-avatar-container';

  const avatarRing = document.createElement('div');
  avatarRing.className = 'team-avatar-ring';
  avatarContainer.appendChild(avatarRing);

  if (progressRing) {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = progressRing;
    if (tempDiv.firstElementChild) avatarContainer.appendChild(tempDiv.firstElementChild);
  }

  const avatar = document.createElement('div');
  avatar.className = `team-avatar${isLocked ? ' team-avatar--locked' : ''}`;
  avatar.style.setProperty('--persona-gradient', gradient);
  avatar.appendChild(createAvatarEyesSVG());
  avatarContainer.appendChild(avatar);

  if (mysteryIndicator) {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = mysteryIndicator;
    if (tempDiv.firstElementChild) avatarContainer.appendChild(tempDiv.firstElementChild);
  }

  if (progressHint) {
    const tempDiv = document.createElement('div');
    tempDiv.innerHTML = progressHint;
    if (tempDiv.firstElementChild) avatarContainer.appendChild(tempDiv.firstElementChild);
  }

  element.appendChild(avatarContainer);

  const nameSpan = document.createElement('span');
  nameSpan.className = 'team-name';
  nameSpan.textContent = displayName;
  element.appendChild(nameSpan);
  applyLockState(element, agent.id as UnlockTeamMemberId, isLocked, agent.isCoordinator);

  return element;
}
