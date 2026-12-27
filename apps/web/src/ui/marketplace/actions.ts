/**
 * Marketplace Actions
 *
 * Handles team member clicks, roster toggling, and agent install/uninstall.
 *
 * @module marketplace/actions
 */

import { getPersona, isKnownPersonaId } from '../../config/personas.js';
import { t } from '../../i18n/index.js';
import { marketplaceService } from '../../services/marketplace.service.js';
import {
  rosterPreferences,
  type TeamMemberId as RosterTeamMemberId,
} from '../../services/roster-preferences.service.js';
import {
  getTeamMember,
  isTeamMemberUnlocked,
  type TeamMemberId,
} from '../../services/team-unlock.service.js';
import { appState } from '../../state/app.state.js';
import type { PersonaId } from '../../types/persona.js';
import { createLogger } from '../../utils/logger.js';
import {
  requestPermissionConsent,
  type MarketplaceItem,
  type PermissionScope,
} from '../marketplace-permission-consent.ui.js';
import { soundUI } from '../sound.ui.js';
import { refreshMarketplaceAgents } from '../team.ui.js';
import { toast } from '../whisper.ui.js';

const log = createLogger('Marketplace');

/** Handle clicks on employee cards in the team narrative section. */
export async function handleEmployeeCardClick(
  personaId: string,
  closeMarketplace: () => void
): Promise<void> {
  log.debug('Employee card clicked:', personaId);

  if (!isKnownPersonaId(personaId)) {
    log.warn('Unknown persona ID clicked:', personaId);
    return;
  }

  const isLocked = personaId !== 'ferni' && !isTeamMemberUnlocked(personaId as TeamMemberId);

  if (isLocked) {
    const memberConfig = getTeamMember(personaId as TeamMemberId);
    const name = memberConfig?.displayName || personaId;
    const message = memberConfig?.teaserMessage || t('teamRoster.notAvailableYet', { name });
    toast.info(message);
    soundUI.play('click');
    return;
  }

  const connectionState = appState.get('connection');

  if (connectionState === 'connected') {
    log.debug('Connected - sending handoff request to:', personaId);
    const { handoffService } = await import('../../services/handoff.service.js');

    const success = await handoffService.sendHandoffRequest(personaId as PersonaId, {
      onFailure: (error) => {
        log.error('Handoff request failed:', error);
        toast.error(t('toasts.hmmmTryAgain'));
        soundUI.play('click');
      },
    });

    if (success) {
      log.info('Handoff request sent from marketplace to:', personaId);
      soundUI.play('switch');
      closeMarketplace();
    } else {
      log.debug('Handoff request not sent (rate limited or invalid)');
    }
  } else {
    log.debug('Not connected - previewing theme for:', personaId);
    const persona = getPersona(personaId);

    appState.set('selectedPersona', persona);
    appState.set('activePersona', persona);
    document.body.setAttribute('data-persona', personaId);

    void import('../waveform.ui.js').then(({ waveformUI }) => {
      waveformUI.setPersona(personaId as PersonaId);
    });
    void import('../coach.ui.js').then(({ coachUI }) => {
      coachUI.updatePersona(persona);
    });

    soundUI.play('switch');
    closeMarketplace();
  }
}

/** Handle roster add/remove actions for team members. */
export async function handleRosterAction(
  action: 'add' | 'remove',
  personaId: string,
  refreshContent: () => Promise<void>
): Promise<void> {
  log.debug('Roster action:', { action, personaId });

  const memberConfig = getTeamMember(personaId as TeamMemberId);
  const name = memberConfig?.displayName || personaId;

  if (action === 'add') {
    rosterPreferences.addMember(personaId as RosterTeamMemberId);
    soundUI.play('success');
    toast.success(t('toasts.addedToTeam', { name }));
    log.info('Added team member to roster from marketplace:', personaId);
  } else {
    rosterPreferences.removeMember(personaId as RosterTeamMemberId);
    soundUI.play('click');
    toast.info(t('toasts.removedFromTeam', { name }));
    log.info('Removed team member from roster from marketplace:', personaId);
  }

  await refreshContent();
  document.dispatchEvent(new CustomEvent('ferni:roster-changed'));
}

/** Handle installing or uninstalling a marketplace agent with permission consent. */
export async function handleAgentAction(
  agentId: string,
  isUninstall: boolean,
  refreshContent: () => Promise<void>
): Promise<void> {
  try {
    if (isUninstall) {
      marketplaceService.uninstallAgent(agentId);
      soundUI.play('disconnect');
    } else {
      const registry = await marketplaceService.fetchRegistry();
      const agent = registry.agents.find((a) => a.id === agentId);

      if (agent) {
        const trustLevelMap: Record<string, 'platform' | 'verified' | 'community' | 'unverified'> = {
          official: 'verified',
          verified: 'verified',
          community: 'community',
        };
        const consentItem: MarketplaceItem = {
          id: agent.id,
          name: agent.name,
          type: 'agent',
          publisher: {
            name: agent.publisher.name,
            verified: agent.publisher.verified,
          },
          trustLevel: trustLevelMap[agent.trustLevel] || 'community',
          permissions: {
            required: agent.permissions.required.map((scope) => ({
              scope: scope as unknown as PermissionScope,
              reason: '',
              required: true as const,
            })),
            optional: agent.permissions.optional.map((scope) => ({
              scope: scope as unknown as PermissionScope,
              reason: '',
              required: false as const,
            })),
          },
        };

        const consent = await requestPermissionConsent(consentItem);
        if (!consent.granted) {
          log.info(`Declined to install agent: ${agentId}`);
          return;
        }
        log.info(`Granted permissions for ${agentId}:`, consent.permissions);
      }

      await marketplaceService.installAgent(agentId);
      soundUI.play('success');
    }

    await refreshContent();
    await refreshMarketplaceAgents();
    log.info(`✅ ${isUninstall ? 'Uninstalled' : 'Installed'} agent: ${agentId}`);
  } catch (err) {
    log.error(`❌ Marketplace: Failed to ${isUninstall ? 'uninstall' : 'install'} agent:`, err);
  }
}
