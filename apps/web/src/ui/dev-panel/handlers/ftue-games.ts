/**
 * Dev Panel FTUE Controls, Music Games & Dashboard Launch Handlers
 */

import { modalCoordinator } from '../../../services/modal-coordinator.service.js';
import { toast } from '../../whisper.ui.js';
import { ICONS } from '../icons.js';
import { log, showDevToast } from '../state.js';

export async function openEvalOpsDashboard(): Promise<void> {
  try {
    const { showEvalOpsDashboard } = await import('../../evalops-dashboard.ui.js');
    showEvalOpsDashboard();
    log.info('Opened EvalOps dashboard');
  } catch (e) {
    log.error('Failed to open EvalOps dashboard:', e);
  }
}

export async function openBTHAnalyticsDashboard(): Promise<void> {
  try {
    const { showBTHAnalyticsDashboard } = await import('../../bth-analytics-dashboard.ui.js');
    await showBTHAnalyticsDashboard();
    log.info('Opened BTH Analytics dashboard');
  } catch (e) {
    log.error('Failed to open BTH Analytics dashboard:', e);
  }
}

export async function handleGameAction(action: string): Promise<void> {
  switch (action) {
    case 'dashboard':
      try {
        const { showMusicDashboard } = await import('../../music-dashboard.ui.js');
        showMusicDashboard();
        log.info('Opened Musical You dashboard');
      } catch (e) {
        log.error('Failed to open music dashboard:', e);
      }
      break;

    case 'name-that-tune':
    case 'one-word-song':
    case 'desert-island':
    case 'this-or-that':
    case 'mood-dj':
      await requestGameStart(action);
      break;
  }
}

async function requestGameStart(gameType: string): Promise<void> {
  const gameTypeMap: Record<string, string> = {
    'name-that-tune': 'name-that-tune',
    'one-word-song': 'one-word-song',
    'desert-island': 'desert-island-discs',
    'this-or-that': 'this-or-that',
    'mood-dj': 'mood-dj-challenge',
  };

  const mappedType = gameTypeMap[gameType] ?? gameType;

  try {
    const { connectionService } = await import('../../../services/connection.service.js');
    const room = connectionService.getRoom();

    if (!room?.localParticipant) {
      showDevToast('Not connected to voice session', 'error');
      return;
    }

    const message = JSON.stringify({
      type: 'game_start_request',
      gameType: mappedType,
      timestamp: Date.now(),
    });

    await room.localParticipant.publishData(new TextEncoder().encode(message), { reliable: true });

    log.info({ gameType: mappedType }, 'Sent game start request');
    showDevToast(`Starting ${gameType.replace(/-/g, ' ')}...`, 'info');
  } catch (error) {
    log.error({ error, gameType }, 'Failed to send game start request');
    showDevToast('Failed to start game - try voice command', 'error');
  }
}

export function renderFTUEStatus(): string {
  const status = modalCoordinator.getFirstTimeUserStatus();
  const convCount = status.conversationCount;

  return `
    <div class="dev-ftue-info">
      <div class="dev-ftue-count">
        <span class="dev-ftue-count__number">${convCount}</span>
        <span class="dev-ftue-count__label">${convCount === 1 ? 'conversation' : 'conversations'}</span>
      </div>
      <div class="dev-ftue-badges">
        ${status.unlockedFeatures
          .map(
            (f) =>
              `<span class="dev-ftue-badge dev-ftue-badge--unlocked" title="Unlocked">${ICONS.check} ${f}</span>`
          )
          .join('')}
        ${status.lockedFeatures
          .map(
            (f) =>
              `<span class="dev-ftue-badge dev-ftue-badge--locked" title="Locked">${ICONS.lock} ${f}</span>`
          )
          .join('')}
      </div>
    </div>
  `;
}

function refreshFTUEStatus(): void {
  const statusEl = document.getElementById('dev-ftue-status');
  if (statusEl) {
    statusEl.innerHTML = renderFTUEStatus();
  }
}

export function handleFTUEAction(action: string): void {
  switch (action) {
    case 'reset':
      modalCoordinator.resetToFirstTimeUser();
      toast.success('Reset to first-time user. Reload the page to test.');
      log.info('Reset to first-time user experience');
      break;
    case 'simulate-1':
      modalCoordinator.simulateConversations(1);
      toast.success('Simulated 1 conversation. Reload to see changes.');
      log.info('Simulated 1 conversation');
      break;
    case 'simulate-3':
      modalCoordinator.simulateConversations(3);
      toast.success('Simulated 3 conversations. Reload to see changes.');
      log.info('Simulated 3 conversations');
      break;
    case 'simulate-5':
      modalCoordinator.simulateConversations(5);
      toast.success('Simulated 5 conversations. Reload to see changes.');
      log.info('Simulated 5 conversations');
      break;
    case 'simulate-10':
      modalCoordinator.simulateConversations(10);
      toast.success('Simulated 10 conversations. Reload to see changes.');
      log.info('Simulated 10 conversations');
      break;
  }
  refreshFTUEStatus();
}

export function triggerLimitModal(): void {
  void import('../../subscription.ui.js').then(({ showLimitReachedModal }) => {
    showLimitReachedModal(
      "We've used up our time this month. I'd love to keep talking...",
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    );
  });
}

export function triggerUpgradeModal(): void {
  void import('../../subscription.ui.js').then(({ showUpgradeModal }) => {
    showUpgradeModal("Let's go deeper together.");
  });
}
