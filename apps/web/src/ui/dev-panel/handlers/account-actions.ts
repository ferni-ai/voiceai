/**
 * Dev Panel Account, Tier, Stage, Roster & Handoff Handlers
 */

import {
  relationshipStageService,
  type RelationshipStage,
} from '../../../services/relationship-stage.service.js';
import { rosterPreferences } from '../../../services/roster-preferences.service.js';
import { teamUnlockService } from '../../../services/team-unlock.service.js';
import { appState } from '../../../state/app.state.js';
import { apiPost } from '../../../utils/api.js';
import {
  DEV_MODE_ENABLED,
  devPanelState,
  log,
  requestRefreshPanel,
  showDevToast,
  type DevTier,
} from '../state.js';
import {
  openBTHAnalyticsDashboard,
  openEvalOpsDashboard,
  triggerLimitModal,
  triggerUpgradeModal,
} from './ftue-games.js';
import {
  addCurrentUserToWhitelist,
  clearWhitelist,
  removeCurrentUserFromWhitelist,
  saveWhitelistFromInput,
  updateWhitelistInput,
} from './subscription-controls.js';

export function setTierOverride(tier: DevTier): void {
  devPanelState.tierOverride = tier;
  teamUnlockService.setTier(tier);
  void updateServerSubscription(tier);
  void syncDevModeToBackend(tier === 'partner', tier);
  log.info({ tier }, 'Tier override set');
  requestRefreshPanel();
}

export function setStageOverride(stage: RelationshipStage): void {
  devPanelState.stageOverride = stage;

  const stageConversations: Record<RelationshipStage, number> = {
    'first-meeting': 0,
    'getting-started': 2,
    'building-trust': 7,
    established: 20,
    'deep-partnership': 50,
  };

  devPanelState.conversationsOverride = stageConversations[stage];

  for (
    let i = 0;
    i <
    devPanelState.conversationsOverride - relationshipStageService.getMetrics().totalConversations;
    i++
  ) {
    relationshipStageService.recordConversation();
  }

  void teamUnlockService.update();
  log.info({ stage, conversations: devPanelState.conversationsOverride }, 'Stage override set');
  requestRefreshPanel();
}

async function updateServerSubscription(tier: DevTier): Promise<void> {
  if (!import.meta.env.DEV) {
    log.debug('Skipping server subscription update (production mode)');
    return;
  }

  const deviceId = appState.getState().deviceId;
  if (!deviceId) return;

  try {
    await apiPost('/subscription/upgrade', {
      device_id: deviceId,
      tier,
      admin_key: 'dev-mode',
    });
  } catch (e) {
    log.warn('Could not update server subscription:', e);
  }
}

export function handleAction(action: string): void {
  switch (action) {
    case 'unlock-all':
      quickUnlockAll();
      break;
    case 'reset':
      resetToFree();
      break;
    case 'add-conversations':
      addConversations(5);
      break;
    case 'trigger-limit':
      triggerLimitModal();
      break;
    case 'trigger-upgrade':
      triggerUpgradeModal();
      break;
    case 'save-whitelist':
      saveWhitelistFromInput();
      break;
    case 'add-to-whitelist':
      addCurrentUserToWhitelist();
      break;
    case 'remove-from-whitelist':
      removeCurrentUserFromWhitelist();
      break;
    case 'clear-whitelist':
      clearWhitelist();
      updateWhitelistInput();
      break;
    case 'open-evalops':
      void openEvalOpsDashboard();
      break;
    case 'open-bth-analytics':
      void openBTHAnalyticsDashboard();
      break;
  }
}

export function handleRosterAction(action: string): void {
  switch (action) {
    case 'show-all':
      rosterPreferences.setShowAll(true);
      log.info('Showing all team members in roster');
      break;
    case 'show-minimal': {
      rosterPreferences.setShowAll(false);
      const prefs = rosterPreferences.getPreferences();
      prefs.addedMembers.forEach((m) => rosterPreferences.removeMember(m));
      log.info('Showing minimal roster (Ferni only)');
      break;
    }
    case 'reset':
      rosterPreferences.reset();
      log.info('Reset roster preferences');
      break;
  }
  requestRefreshPanel();
}

export function quickUnlockAll(): void {
  setTierOverride('partner');
  setStageOverride('deep-partnership');
  void syncDevModeToBackend(true, 'partner');
  log.info('All team members unlocked');
}

export async function syncDevModeToBackend(
  bypassUnlocks: boolean,
  simulatedTier?: DevTier
): Promise<void> {
  try {
    const state = appState.getState() as unknown as Record<string, unknown>;
    const room = state.room as
      | {
          localParticipant?: {
            publishData: (data: Uint8Array, options: { reliable: boolean }) => Promise<void>;
          };
        }
      | undefined;

    if (!room?.localParticipant) {
      log.debug('No active voice session - dev mode will sync when connected');
      return;
    }

    const message = JSON.stringify({
      type: 'dev_mode_sync',
      enabled: DEV_MODE_ENABLED,
      bypassUnlocks,
      simulatedTier,
      timestamp: Date.now(),
    });

    await room.localParticipant.publishData(new TextEncoder().encode(message), { reliable: true });
    log.info({ bypassUnlocks, simulatedTier }, 'Dev mode synced to backend voice agent');
    showDevToast('Dev mode synced to voice agent', 'info');
  } catch (error) {
    log.warn({ error }, 'Failed to sync dev mode to backend - voice agent may not bypass unlocks');
  }
}

export function resetToFree(): void {
  devPanelState.tierOverride = 'free';
  devPanelState.stageOverride = 'first-meeting';
  devPanelState.conversationsOverride = 0;
  teamUnlockService.setTier('free');
  relationshipStageService.reset();
  void teamUnlockService.update();
  void updateServerSubscription('free');
  void syncDevModeToBackend(false, 'free');
  log.info('Reset to free tier');
  requestRefreshPanel();
}

function addConversations(count: number): void {
  for (let i = 0; i < count; i++) {
    relationshipStageService.recordConversation();
  }
  void teamUnlockService.update();
  devPanelState.conversationsOverride = (devPanelState.conversationsOverride ?? 0) + count;
  log.info({ count }, 'Added conversations');
  requestRefreshPanel();
}

export function triggerHandoff(personaId: string): void {
  window.dispatchEvent(
    new CustomEvent('ferni:switch-persona', {
      detail: { personaId },
    })
  );
  log.info({ personaId }, 'Triggered handoff');
}
