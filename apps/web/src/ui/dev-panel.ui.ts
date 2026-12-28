/**
 * Dev Panel UI - Testing & Validation Tools
 *
 * A hidden developer panel for testing subscription, team unlocks,
 * and all persona interactions. Activated via keyboard shortcut or clicking DEV badge.
 *
 * KEYBOARD SHORTCUTS:
 *   Cmd/Ctrl + Shift + D → Toggle dev panel
 *   Cmd/Ctrl + Shift + U → Quick unlock all team members
 *   Cmd/Ctrl + Shift + 0 → Reset to free tier
 *
 * Architecture:
 *   - dev-panel/state.ts - Shared runtime state & overrides
 *   - dev-panel/styles.ts + styles/* - Design-token compliant styles
 *   - dev-panel/sections/* - Modular HTML section templates
 *   - dev-panel/handlers/* - Domain action handlers
 *   - dev-panel/bindings/* - Event listener wiring
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { relationshipStageService } from '../services/relationship-stage.service.js';
import { appState } from '../state/app.state.js';
import { presenceUI } from './presence.ui.js';
import { bindAvatarPanelEvents } from './dev-panel/bindings/avatar-bindings.js';
import { bindCorePanelEvents } from './dev-panel/bindings/core-bindings.js';
import { bindEffectsPanelEvents } from './dev-panel/bindings/effects-bindings.js';
import { bindProgressivePanelEvents } from './dev-panel/bindings/progressive-bindings.js';
import {
  quickUnlockAll,
  resetToFree,
  syncDevModeToBackend,
} from './dev-panel/handlers/account-actions.js';
import { renderFTUEStatus } from './dev-panel/handlers/ftue-games.js';
import { cancelAllAvatarAnimations } from './dev-panel/handlers/index.js';
import {
  getSubscriptionBypass,
  getSubscriptionEnabled,
  getWhitelistIds,
} from './dev-panel/handlers/subscription-controls.js';
import { ICONS } from './dev-panel/icons.js';
import { renderAccountSections } from './dev-panel/sections/account-sections.js';
import { renderAvatarSections } from './dev-panel/sections/avatar-sections.js';
import { renderDiagnosticsSections } from './dev-panel/sections/diagnostics-sections.js';
import { renderExpressionSections } from './dev-panel/sections/expression-sections.js';
import { renderFtueMusicSections } from './dev-panel/sections/ftue-music-sections.js';
import { renderOutreachNarrativeSections } from './dev-panel/sections/outreach-narrative-sections.js';
import { renderRelationshipSections } from './dev-panel/sections/relationship-sections.js';
import { renderSidekickSections } from './dev-panel/sections/sidekick-sections.js';
import { renderSimulationSections } from './dev-panel/sections/simulation-sections.js';
import {
  DEV_MODE_ENABLED,
  DEV_PANEL_AUTO,
  devPanelState,
  getDevOverrides,
  isDevMode,
  log,
  registerRefreshPanel,
  trackedTimeout,
} from './dev-panel/state.js';
import { injectDevPanelStyles } from './dev-panel/styles.js';

export { getTimeOverride } from './dev-panel/handlers/environment-easter.js';
export {
  getLatencySimulation,
  getNetworkSimulation,
  shouldSimulateNetworkFailure,
} from './dev-panel/handlers/network-storage.js';
export { shouldBypassSubscription } from './dev-panel/handlers/subscription-controls.js';
export { getDevOverrides, isDevMode } from './dev-panel/state.js';

// ============================================================================
// INITIALIZATION
// ============================================================================

export function initDevPanel(): void {
  if (!DEV_MODE_ENABLED) {
    log.debug('Dev mode not enabled');
    return;
  }

  cleanupOrphanedElements();
  injectDevPanelStyles();
  setupKeyboardShortcuts();
  showDevIndicator();

  const urlParams = new URLSearchParams(window.location.search);
  const hasDevParam = urlParams.has('dev');

  if (DEV_PANEL_AUTO || hasDevParam) {
    setTimeout(() => {
      quickUnlockAll();
      log.info(
        `Auto-unlocked all team members (${DEV_PANEL_AUTO ? 'VITE_DEV_PANEL_AUTO' : '?dev URL param'})`
      );
    }, 100);
  }

  document.addEventListener('ferni:voice-connected', () => {
    if (DEV_MODE_ENABLED && devPanelState.tierOverride === 'partner') {
      log.info('Voice connected - syncing dev mode to backend');
      void syncDevModeToBackend(true, devPanelState.tierOverride);
    }
  });

  log.info('Dev panel initialized (Cmd/Ctrl+Shift+D to open)');
}

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.dev-panel').forEach((el) => el.remove());
  document.querySelectorAll('.dev-indicator').forEach((el) => el.remove());
  document.querySelectorAll('#dev-panel-styles').forEach((el) => el.remove());
}

function showDevIndicator(): void {
  const indicator = document.createElement('button');
  indicator.className = 'dev-indicator';
  indicator.type = 'button';
  indicator.innerHTML = `${ICONS.code} DEV`;
  indicator.title = 'Click to open dev panel (or Cmd/Ctrl+Shift+D)';
  indicator.setAttribute('aria-label', 'Open dev panel');
  indicator.addEventListener('click', togglePanel);
  document.body.appendChild(indicator);
}

// ============================================================================
// KEYBOARD SHORTCUTS
// ============================================================================

function setupKeyboardShortcuts(): void {
  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey) return;

    const code = e.code;

    if (code === 'KeyD') {
      e.preventDefault();
      e.stopPropagation();
      togglePanel();
      return;
    }

    if (code === 'KeyU') {
      e.preventDefault();
      e.stopPropagation();
      quickUnlockAll();
      return;
    }

    if (code === 'Digit0') {
      e.preventDefault();
      e.stopPropagation();
      resetToFree();
    }
  });
}

// ============================================================================
// WRAP-UP TESTING (keeps grandfathered app/data-message-handlers lazy bridge)
// ============================================================================

function triggerWrapUp(sentiment: string): void {
  void import('../state/app.state.js').then(({ setWrappingUp }) => {
    void import('../app/data-message-handlers.js').then(({ handleWrapUp }) => {
      if (sentiment === 'reset') {
        setWrappingUp(false);
        presenceUI.setVoiceEmotion('neutral');
        log.info('Reset wrap-up state');
        return;
      }

      handleWrapUp({
        type: 'wrap_up' as const,
        sentiment: sentiment as 'warm' | 'encouraging' | 'thoughtful' | 'caring',
        timestamp: Date.now(),
      });
      log.info(`Triggered wrap-up: ${sentiment}`);
    });
  });
}

// ============================================================================
// PANEL MANAGEMENT & CREATION
// ============================================================================

export function togglePanel(): void {
  if (devPanelState.isVisible) {
    hidePanel();
  } else {
    showPanel();
  }
}

export function showPanel(): void {
  if (!DEV_MODE_ENABLED) return;

  if (devPanelState.panel) devPanelState.panel.remove();

  devPanelState.panel = createPanel();
  document.body.appendChild(devPanelState.panel);

  requestAnimationFrame(() => {
    devPanelState.panel?.classList.add('dev-panel--visible');
  });

  devPanelState.isVisible = true;
}

export function hidePanel(): void {
  if (!devPanelState.panel) return;

  cancelAllAvatarAnimations();
  devPanelState.panel.classList.remove('dev-panel--visible');
  trackedTimeout(() => {
    devPanelState.panel?.remove();
    devPanelState.panel = null;
  }, DURATION.SLOW);

  devPanelState.isVisible = false;
}

function createPanel(): HTMLElement {
  const container = document.createElement('div');
  container.className = 'dev-panel';

  const state = appState.getState();
  const metrics = relationshipStageService.getMetrics();
  const stage = devPanelState.stageOverride ?? relationshipStageService.getStage();
  const tier = devPanelState.tierOverride ?? 'free';

  container.innerHTML = `
    <div class="dev-panel__header">
      <div class="dev-panel__title">
        ${ICONS.code}
        <span>Ferni Dev Tools</span>
      </div>
      <button class="dev-panel__close" aria-label="${t('common.close')}">${ICONS.close}</button>
    </div>

    <div class="dev-panel__content">
      ${renderAccountSections({
        deviceId: state.deviceId,
        conversationsCount: devPanelState.conversationsOverride ?? metrics.totalConversations,
        daysSinceFirstMeeting: metrics.daysSinceFirstMeeting,
        currentStreak: metrics.currentStreak,
        tier,
        stage,
      })}
      ${renderFtueMusicSections({
        ftueStatusHtml: renderFTUEStatus(),
        subscriptionBypass: getSubscriptionBypass(),
        subscriptionEnabled: getSubscriptionEnabled(),
        whitelistIds: getWhitelistIds(),
      })}
      ${renderAvatarSections()}
      ${renderSidekickSections()}
      ${renderRelationshipSections()}
      ${renderExpressionSections()}
      ${renderDiagnosticsSections({
        connection: state.connection,
        activePersonaId: state.activePersona?.id ?? 'ferni',
        isMuted: state.isMuted,
        userName: state.userName || '(none)',
      })}
      ${renderSimulationSections()}
      ${renderOutreachNarrativeSections()}
    </div>

    <div class="dev-panel__footer">
      <span>Press Cmd/Ctrl+Shift+D to close</span>
    </div>
  `;

  bindCorePanelEvents(container, hidePanel);
  bindAvatarPanelEvents(container);
  bindProgressivePanelEvents(container);
  bindEffectsPanelEvents(container, triggerWrapUp);

  return container;
}

function refreshPanel(): void {
  if (devPanelState.isVisible && devPanelState.panel) {
    const wasVisible = devPanelState.isVisible;
    devPanelState.panel.remove();
    devPanelState.panel = createPanel();
    document.body.appendChild(devPanelState.panel);
    if (wasVisible) {
      devPanelState.panel.classList.add('dev-panel--visible');
    }
  }
}

registerRefreshPanel(refreshPanel);

// ============================================================================
// SINGLETON
// ============================================================================

export const devPanel = {
  init: initDevPanel,
  show: showPanel,
  hide: hidePanel,
  toggle: togglePanel,
  isDevMode,
  getOverrides: getDevOverrides,
  /** Sync dev mode state to backend voice agent (called on voice connection) */
  syncToBackend: () => {
    if (DEV_MODE_ENABLED && devPanelState.tierOverride === 'partner') {
      return syncDevModeToBackend(true, devPanelState.tierOverride);
    }
    return Promise.resolve();
  },
};
