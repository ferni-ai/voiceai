/**
 * Team UI Component
 *
 * Manages the team roster display (Ferni and the team, plus the financial legends).
 * Shows which team member is currently active.
 */

import { getPersona } from '../config/personas.js';
import { t } from '../i18n/index.js';
import { handoffService } from '../services/handoff.service.js';
import { rosterPreferences, type TeamMemberId } from '../services/roster-preferences.service.js';
import { teamUnlockService } from '../services/team-unlock.service.js';
import { appState } from '../state/app.state.js';
import type { NormalizedHandoff } from '../types/events.js';
import type { PersonaConfig, PersonaId, SpeakerId } from '../types/persona.js';
import { addClass, getElementById, removeClass } from '../utils/dom.js';
import { createLogger } from '../utils/logger.js';
import { avatarFeedback } from './avatar-feedback.ui.js';
import { initHandoffPresence } from './handoff-presence.ui.js';
import { isRosterStable } from './roster-order.js';
import {
  disposeTeamAnimations,
  playStepBack,
  playStepForward,
  playTeamCheer,
} from './team/animations.js';
import { clearSwitchingFeedback } from './team/handoff-actions.js';
import { getAddableMemberIds } from './team/member-elements.js';
import {
  buildTeamRoster,
  handleAgentDropped,
  isDynamicAgentsEnabled,
  loadDynamicAgents,
  markActiveTeamMember,
  refreshMarketplaceAgents,
} from './team/roster-builder.js';
import {
  announceToScreenReader,
  cleanupFunctions,
  createAriaLiveRegion,
  disposeTeamState,
  getRosterContainer,
  setRosterContainer,
  teamMemberElements,
} from './team/state.js';
import {
  celebrateMemberUnlock,
  syncUnlockedMembersWithRoster,
  updateTeamMemberLockStates,
} from './team/unlock-feedback.js';
import { toast } from './whisper.ui.js';

export {
  isDynamicAgentsEnabled,
  playStepBack,
  playStepForward,
  playTeamCheer,
  refreshMarketplaceAgents,
};

const log = createLogger('TeamUI');
let hasPerformedInitialSync = false;

function handleHandoff(_handoff: NormalizedHandoff): void {
  // Visual transition is triggered by soft_open_complete to sync with voice timing.
}

function updateActiveTeamMember(persona: PersonaConfig): void {
  setActiveTeamMember(persona.id);
}

export function initTeamUI(): void {
  try {
    setRosterContainer(getElementById('teamRoster'));
    createAriaLiveRegion();

    hasPerformedInitialSync = syncUnlockedMembersWithRoster();

    cleanupFunctions.push(
      teamUnlockService.onStateChange((state) => {
        if (!hasPerformedInitialSync) {
          hasPerformedInitialSync = true;
          if (syncUnlockedMembersWithRoster()) {
            void loadDynamicAgents().catch((err) => {
              log.warn('Failed to refresh roster after initial sync:', err);
            });
            return;
          }
        }
        updateTeamMemberLockStates(state);
      })
    );

    cleanupFunctions.push(
      teamUnlockService.onUnlock((member) => {
        const memberId = member.id as TeamMemberId;
        if (!rosterPreferences.isMemberVisible(memberId)) {
          rosterPreferences.addMember(memberId);
          void loadDynamicAgents().catch((err) => {
            log.warn('Failed to refresh roster after unlock:', err);
          });
        }
        celebrateMemberUnlock(member.id as PersonaId);
      })
    );

    cleanupFunctions.push(
      teamUnlockService.onAlmostThere((member, progress) => {
        const progressPercent = Math.round(progress * 100);
        toast.show({
          message: t('teamRoster.almostThere', {
            percent: progressPercent,
            name: member.displayName,
          }),
          duration: 4000,
        });
        log.debug('Showed almost there notification:', {
          memberId: member.id,
          progress: progressPercent,
        });
      })
    );

    const rosterChangedHandler = () => {
      log.debug('Roster changed event received, rebuilding roster');
      void loadDynamicAgents().catch((err) => {
        log.warn('Failed to refresh roster after roster change:', err);
      });
    };
    document.addEventListener('ferni:roster-changed', rosterChangedHandler);
    cleanupFunctions.push(() =>
      document.removeEventListener('ferni:roster-changed', rosterChangedHandler)
    );

    cleanupFunctions.push(
      rosterPreferences.onChange(() => {
        log.debug('Roster preferences changed, rebuilding roster');
        void loadDynamicAgents().catch((err) => {
          log.warn('Failed to refresh roster after preferences change:', err);
        });
      })
    );

    buildTeamRoster();

    cleanupFunctions.push(handoffService.onHandoff(handleHandoff));
    cleanupFunctions.push(appState.subscribe('activePersona', updateActiveTeamMember));

    cleanupFunctions.push(
      handoffService.onHandoffStart((toPersona) => {
        const persona = getPersona(toPersona);
        announceToScreenReader(t('teamRoster.switchingTo', { name: persona.name }));
      })
    );

    cleanupFunctions.push(
      handoffService.onHandoffComplete((toPersona) => {
        const persona = getPersona(toPersona);
        announceToScreenReader(t('teamRoster.nowSpeakingWith', { name: persona.name }));
        setActiveTeamMember(toPersona);
      })
    );

    cleanupFunctions.push(
      handoffService.onHandoffFailed((error, targetPersona, rollbackTo) => {
        const rollbackPersonaName = rollbackTo ? getPersona(rollbackTo).name : undefined;
        const announcement = rollbackPersonaName
          ? t('teamRoster.switchFailedStaying', { error, name: rollbackPersonaName })
          : t('teamRoster.switchFailed', { error });
        announceToScreenReader(announcement);
        clearSwitchingFeedback(targetPersona);
      })
    );

    cleanupFunctions.push(
      handoffService.onHandoffCancelled((targetPersona) => {
        clearSwitchingFeedback(targetPersona);
      })
    );

    cleanupFunctions.push(
      handoffService.onHandoffRateLimited(() => {
        void import('./sound.ui.js').then(({ soundUI }) => {
          soundUI.play('click');
        });
        void import('../services/haptics.service.js').then(({ getHapticsService }) => {
          getHapticsService().play('tap');
        });
        const avatarContainer = document.querySelector('.avatar-container');
        if (avatarContainer) {
          avatarContainer.classList.add('wiggle');
          setTimeout(() => avatarContainer.classList.remove('wiggle'), 400);
        }
        toast.show({ message: t('teamRoster.rateLimited'), duration: 2000 });
      })
    );

    cleanupFunctions.push(
      handoffService.onSoftOpenComplete((toPersona, fromPersona) => {
        log.debug('Soft open complete - triggering visual transition:', { toPersona, fromPersona });
        setActiveTeamMember(toPersona);
        clearSwitchingFeedback(toPersona);
      })
    );

    cleanupFunctions.push(initHandoffPresence());
    avatarFeedback.setupDropZone(handleAgentDropped);
  } catch (error) {
    log.error('Failed to initialize Team UI:', error);
  }
}

export function setActiveTeamMember(personaId: SpeakerId): void {
  if (
    isRosterStable() &&
    !teamMemberElements.has(personaId) &&
    getAddableMemberIds().includes(personaId)
  ) {
    rosterPreferences.addMember(personaId as TeamMemberId);
  }
  const previousActiveId = markActiveTeamMember(personaId);

  if (previousActiveId && previousActiveId !== personaId) {
    playStepBack(previousActiveId);
    playStepForward(personaId);
    playTeamCheer(personaId);
  }
}

export function setRosterVisible(visible: boolean): void {
  const rosterContainer = getRosterContainer();
  if (!rosterContainer) return;

  if (visible) {
    removeClass(rosterContainer, 'hidden');
  } else {
    addClass(rosterContainer, 'hidden');
  }
}

export function dispose(): void {
  disposeTeamState();
  disposeTeamAnimations();
}

export const teamUI = {
  init: initTeamUI,
  setActive: setActiveTeamMember,
  setVisible: setRosterVisible,
  refreshMarketplaceAgents,
  dispose,
};
