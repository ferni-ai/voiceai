import { DURATION } from '../../config/animation-constants.js';
import { HANDOFF_TIMING } from '../../config/index.js';
import { getPersona, isKnownPersonaId } from '../../config/personas.js';
import { handoffService } from '../../services/handoff.service.js';
import {
  getMemberStatus,
  getTeamMember,
  isTeamMemberUnlocked,
  type TeamMemberId as UnlockTeamMemberId,
} from '../../services/team-unlock.service.js';
import { appState } from '../../state/app.state.js';
import type { PersonaId, SpeakerId } from '../../types/persona.js';
import { addClass, removeClass } from '../../utils/dom.js';
import { createLogger } from '../../utils/logger.js';
import { createEnergyTransfer } from './animations.js';
import { teamMemberElements, trackedTimeout } from './state.js';
import { showLockedMemberFeedback } from './unlock-feedback.js';

const log = createLogger('TeamUI');

export function focusNextTeamMember(currentId: PersonaId): void {
  const ids = Array.from(teamMemberElements.keys());
  const currentIndex = ids.indexOf(currentId);
  const nextId = ids[(currentIndex + 1) % ids.length];
  if (nextId) {
    teamMemberElements.get(nextId)?.focus();
  }
}

export function focusPreviousTeamMember(currentId: PersonaId): void {
  const ids = Array.from(teamMemberElements.keys());
  const currentIndex = ids.indexOf(currentId);
  const prevId = ids[(currentIndex - 1 + ids.length) % ids.length];
  if (prevId) {
    teamMemberElements.get(prevId)?.focus();
  }
}

export function onTeamMemberClick(personaId: PersonaId): void {
  const current = appState.get('activePersona');
  const connectionState = appState.get('connection');
  log.debug('Team member clicked:', { personaId, currentId: current.id, connectionState });

  const isTransitioning = handoffService.isTransitioning;
  const targetPersona = handoffService.targetPersona;
  log.debug('Transition check:', { isTransitioning, targetPersona });

  if (isTransitioning) {
    log.debug('Ignoring click - handoff transition in progress to:', targetPersona);
    const element = teamMemberElements.get(personaId);
    if (element) {
      addClass(element, 'click-blocked');
      trackedTimeout(() => removeClass(element, 'click-blocked'), DURATION.NORMAL);
    }
    return;
  }

  const isLocked =
    personaId !== 'ferni' && !isTeamMemberUnlocked(personaId as UnlockTeamMemberId);
  if (isLocked) {
    log.debug('Team member is locked:', personaId);
    const memberConfig = getTeamMember(personaId as UnlockTeamMemberId);
    const status = getMemberStatus(personaId as UnlockTeamMemberId);
    showLockedMemberFeedback(personaId, memberConfig, status);
    return;
  }

  if (current.id === personaId) {
    const element = teamMemberElements.get(personaId);
    if (element) {
      addClass(element, 'pulse');
      trackedTimeout(() => removeClass(element, 'pulse'), DURATION.SLOW);
    }
    return;
  }

  if (connectionState === 'connected') {
    log.debug('Connected - sending handoff request to:', personaId);
    showSwitchingFeedback(current.id, personaId);
    sendHandoffRequest(personaId);
    return;
  }

  log.debug('Not connected - previewing theme:', { connectionState });
  previewPersonaTheme(personaId);
}

export function clearSwitchingFeedback(targetPersonaId: SpeakerId): void {
  log.debug('Clearing switching feedback for:', targetPersonaId);

  const targetElement = teamMemberElements.get(targetPersonaId);
  if (targetElement) {
    removeClass(targetElement, 'switching-to', 'team-member--switching', 'send-failed');
  }

  for (const [, element] of teamMemberElements.entries()) {
    removeClass(element, 'switching-from');
  }

  const current = appState.get('activePersona');
  const currentElement = teamMemberElements.get(current.id);
  if (currentElement) {
    addClass(currentElement, 'active');
  }
}

export function showSwitchingFeedback(fromId: SpeakerId, toId: PersonaId): void {
  const fromElement = teamMemberElements.get(fromId);
  const toElement = teamMemberElements.get(toId);

  if (fromElement) {
    addClass(fromElement, 'switching-from');
  }

  if (toElement) {
    addClass(toElement, 'switching-to', 'team-member--switching');
  }

  if (fromElement && toElement) {
    createEnergyTransfer(fromElement, toElement, toId);
  }

  previewPersonaTheme(toId);

  trackedTimeout(() => {
    if (fromElement) removeClass(fromElement, 'switching-from');
    if (toElement) removeClass(toElement, 'switching-to');
  }, HANDOFF_TIMING.MAX_FEEDBACK_DELAY);
}

export function previewPersonaTheme(personaId: PersonaId): void {
  const persona = getPersona(personaId);
  const connectionState = appState.get('connection');

  appState.set('selectedPersona', persona);

  if (connectionState !== 'connected') {
    appState.set('activePersona', persona);
  }

  document.body.setAttribute('data-persona', personaId);

  void import('../waveform.ui.js').then(({ waveformUI }) => {
    waveformUI.setPersona(personaId);
  });

  void import('../coach.ui.js').then(({ coachUI }) => {
    coachUI.updatePersona(persona);
  });
}

export function sendHandoffRequest(targetPersonaId: PersonaId): void {
  log.debug('Sending handoff request to:', targetPersonaId);

  const handleSendFailure = (error: Error): void => {
    log.error('Handoff request failed:', error);

    const element = teamMemberElements.get(targetPersonaId);
    if (element) {
      removeClass(element, 'switching-to');
      addClass(element, 'send-failed');
      trackedTimeout(() => removeClass(element, 'send-failed'), DURATION.GLACIAL / 1.5);
    }

    const current = appState.get('activePersona');
    const currentElement = teamMemberElements.get(current.id);
    if (currentElement) {
      removeClass(currentElement, 'switching-from');
    }
  };

  if (!isKnownPersonaId(targetPersonaId)) {
    handleSendFailure(new Error(`Unknown persona: ${targetPersonaId}`));
    return;
  }

  void (async () => {
    const success = await handoffService.sendHandoffRequest(targetPersonaId, {
      onFailure: handleSendFailure,
    });

    if (!success) {
      const element = teamMemberElements.get(targetPersonaId);
      if (element) {
        removeClass(element, 'switching-to');
        addClass(element, 'click-blocked');
        trackedTimeout(() => removeClass(element, 'click-blocked'), DURATION.NORMAL);
      }

      const current = appState.get('activePersona');
      const currentElement = teamMemberElements.get(current.id);
      if (currentElement) {
        removeClass(currentElement, 'switching-from');
      }
    }
  })();
}
