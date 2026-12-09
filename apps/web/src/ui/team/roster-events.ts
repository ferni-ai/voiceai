import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { handoffService } from '../../services/handoff.service.js';
import * as marketplaceService from '../../services/marketplace.service.js';
import { rosterPreferences, type TeamMemberId } from '../../services/roster-preferences.service.js';
import {
  getTeamMember,
  type TeamMemberId as UnlockTeamMemberId,
} from '../../services/team-unlock.service.js';
import type { PersonaId } from '../../types/persona.js';
import { addListener } from '../../utils/dom.js';
import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import { startMagneticHover, stopMagneticHover, updateMagneticPull } from './animations.js';
import {
  focusNextTeamMember,
  focusPreviousTeamMember,
  onTeamMemberClick,
} from './handoff-actions.js';
import {
  announceToScreenReader,
  cleanupFunctions,
  getRosterContainer,
  teamMemberElements,
  trackedTimeout,
} from './state.js';

const log = createLogger('TeamUI');

const CORE_TEAM_IDS = new Set([
  'ferni',
  'peter-john',
  'maya-santos',
  'jordan-taylor',
  'alex-chen',
  'nayan-patel',
]);

export function attachEventListenersToElement(element: HTMLElement, personaId: PersonaId): void {
  cleanupFunctions.push(addListener(element, 'click', () => onTeamMemberClick(personaId)));

  cleanupFunctions.push(
    addListener(element, 'keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (handoffService.isTransitioning) {
          announceToScreenReader(
            t('teamRoster.waitTransitioning', {
              name: handoffService.targetPersona || t('teamRoster.newAgent'),
            })
          );
          return;
        }
        onTeamMemberClick(personaId);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        focusNextTeamMember(personaId);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        focusPreviousTeamMember(personaId);
      }
    })
  );

  cleanupFunctions.push(addListener(element, 'mouseenter', () => startMagneticHover(element)));
  cleanupFunctions.push(addListener(element, 'mouseleave', () => stopMagneticHover(element)));
  cleanupFunctions.push(addListener(element, 'mousemove', (e) => updateMagneticPull(element, e)));

  if (
    element.getAttribute('draggable') === 'true' &&
    element.getAttribute('data-core-team') === 'true'
  ) {
    cleanupFunctions.push(
      addListener(element, 'dragstart', (e) => {
        if (!e.dataTransfer) return;
        e.dataTransfer.setData('text/plain', personaId);
        e.dataTransfer.effectAllowed = 'move';
        element.classList.add('team-member--dragging');

        const avatarEl = element.querySelector('.team-avatar') as HTMLElement | null;
        if (avatarEl) {
          const clone = avatarEl.cloneNode(true) as HTMLElement;
          const gradient = avatarEl.style.getPropertyValue('--persona-gradient');
          clone.style.cssText = `
            position: absolute;
            top: -1000px;
            width: 48px;
            height: 48px;
            border-radius: 50%;
            background: ${gradient || 'linear-gradient(135deg, var(--persona-secondary, #3d5a35), var(--persona-primary, #4a6741))'};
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
}

export function revealRosterWhenReady(container: HTMLElement): void {
  container.style.removeProperty('visibility');
  container.style.removeProperty('opacity');

  if (document.body.classList.contains('app-loaded')) {
    container.classList.remove('roster-initializing');
    trackedTimeout(() => {
      container.classList.add('entrance-complete');
    }, DURATION.CELEBRATION);
    return;
  }

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (
        mutation.type === 'attributes' &&
        mutation.attributeName === 'class' &&
        document.body.classList.contains('app-loaded')
      ) {
        observer.disconnect();
        container.classList.remove('roster-initializing');
        trackedTimeout(() => {
          container.classList.add('entrance-complete');
        }, DURATION.CELEBRATION);
        break;
      }
    }
  });

  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  trackedTimeout(() => {
    observer.disconnect();
    container.classList.remove('roster-initializing');
    container.classList.add('entrance-complete');
  }, 5000);
}

export function handleDroppedAgent(agentId: string, onRefreshRoster: () => void): void {
  const rosterContainer = getRosterContainer();
  log.debug('Avatar is eating:', agentId);

  const element = teamMemberElements.get(agentId as PersonaId);

  if (CORE_TEAM_IDS.has(agentId)) {
    if (agentId === 'ferni') {
      log.debug('Cannot remove Ferni from roster');
      toast.show({ message: t('teamRoster.alwaysHere'), duration: 2000 });
      return;
    }

    const memberConfig = getTeamMember(agentId as UnlockTeamMemberId);
    const name = memberConfig?.displayName || agentId;

    rosterPreferences.removeMember(agentId as TeamMemberId);
    log.info('Removed from roster:', name);
    toast.show({ message: t('teamRoster.removedFromRoster', { name }), duration: 2000 });

    if (element && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void element
        .animate(
          [
            { transform: 'scale(1)', opacity: '1' },
            { transform: 'scale(0)', opacity: '0' },
          ],
          {
            duration: DURATION.SLOW,
            easing: EASING.EASE_IN,
            fill: 'forwards',
          }
        )
        .finished.then(onRefreshRoster);
    } else {
      onRefreshRoster();
    }
    return;
  }

  const installedAgents = marketplaceService.getInstalledAgents();
  const agent = installedAgents.find((a) => a.id === agentId);
  const name = agent?.manifest?.identity?.name || agentId;

  marketplaceService.uninstallAgent(agentId);

  if (element) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      element.remove();
      teamMemberElements.delete(agentId as PersonaId);
      return;
    }

    void element
      .animate(
        [
          { transform: 'scale(1)', opacity: '1' },
          { transform: 'scale(0)', opacity: '0' },
        ],
        {
          duration: DURATION.SLOW,
          easing: EASING.EASE_IN,
          fill: 'forwards',
        }
      )
      .finished.then(() => {
        element.remove();
        teamMemberElements.delete(agentId as PersonaId);

        const marketplaceDivider = rosterContainer?.querySelector('.team-divider--marketplace');
        const remainingMarketplaceAgents = rosterContainer?.querySelectorAll(
          '.team-member--marketplace-agent'
        );
        if (marketplaceDivider && remainingMarketplaceAgents?.length === 0) {
          marketplaceDivider.remove();
        }
      });
  }

  log.info('Uninstalled:', name);
}
