/**
 * Dev Panel Core Account, Subscription, FTUE, Roster, Games & Music Bindings
 */

import type { RelationshipStage } from '../../../services/relationship-stage.service.js';
import { TEAM_MEMBERS, type TeamMemberId } from '../../../services/team-unlock.service.js';
import { teamUnlockCelebration } from '../../team-unlock-celebration.ui.js';
import {
  handleAction,
  handleRosterAction,
  setStageOverride,
  setTierOverride,
} from '../handlers/account-actions.js';
import { handleFTUEAction, handleGameAction } from '../handlers/ftue-games.js';
import {
  handleMusicStatusAction,
  triggerMusicAction,
  updateMusicStatusDisplay,
} from '../handlers/music-diagnostics.js';
import { setupSubscriptionControlListeners } from '../handlers/subscription-controls.js';
import type { DevTier } from '../state.js';

export function bindCorePanelEvents(container: HTMLElement, onHidePanel: () => void): void {
  container.querySelector('.dev-panel__close')?.addEventListener('click', onHidePanel);

  container.querySelectorAll('.dev-tier-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tier = (btn as HTMLElement).dataset.tier as DevTier | undefined;
      if (tier) setTierOverride(tier);
    });
  });

  container.querySelectorAll('.dev-stage-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const stage = (btn as HTMLElement).dataset.stage as RelationshipStage | undefined;
      if (stage) setStageOverride(stage);
    });
  });

  container.querySelectorAll('.dev-team-member__celebrate').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const memberId = (btn as HTMLElement).dataset.member as TeamMemberId | undefined;
      const member = TEAM_MEMBERS.find((m) => m.id === memberId);
      if (member) teamUnlockCelebration.show(member);
    });
  });

  container.querySelectorAll('.dev-action-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.action;
      if (action) handleAction(action);
    });
  });

  container.querySelectorAll('[data-ftue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.ftue;
      if (action) handleFTUEAction(action);
    });
  });

  container.querySelectorAll('button.dev-dashboard-link[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.action;
      if (action) handleAction(action);
    });
  });

  container.querySelectorAll('.dev-roster-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.roster;
      if (action) handleRosterAction(action);
    });
  });

  container.querySelectorAll('[data-game]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const game = (btn as HTMLElement).dataset.game;
      if (game) void handleGameAction(game);
    });
  });

  container.querySelectorAll('.dev-music-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.action;
      if (action) triggerMusicAction(action);
    });
  });

  container.querySelectorAll('[data-music-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = (btn as HTMLElement).dataset.musicAction;
      if (action) void handleMusicStatusAction(action);
    });
  });

  void updateMusicStatusDisplay();
  setupSubscriptionControlListeners();
}
