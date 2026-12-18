/**
 * Vibe Controller UI
 *
 * Thin facade orchestrating environment atmosphere controls (music, lights,
 * temperature) and delegating presets, renderers, and styles to ./vibe-controller/.
 *
 * @module vibe-controller.ui
 */

import { t } from '../i18n/index.js';
import { getMusicStateManager } from '../services/music-state-manager.js';
import { apiGet, apiPost } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { getMusicSnapshot } from './vibe-controller.api.js';
import {
  activateVibePreset,
  adjustVibeTemperature,
  controlMusic,
  fetchVibeState,
  setLightBrightness,
  setLightColorTemp,
} from './vibe-controller/controller-actions.js';
import { createElement, createFocusTrap } from './vibe-controller/dom-helpers.js';
import {
  hideEcobeePinDialog,
  renderTemperatureSection,
  showEcobeePinDialog,
} from './vibe-controller/sections-climate.js';
import { renderLightsSection } from './vibe-controller/sections-lights.js';
import {
  renderHeader,
  renderMusicSection,
  renderPresets,
} from './vibe-controller/sections-presets-music.js';
import { getVibeBaseStyles } from './vibe-controller/styles-base.js';
import { getVibeControlsStyles } from './vibe-controller/styles-controls.js';
import { getVibeSetupAndDialogStyles } from './vibe-controller/styles-ecobee.js';
import {
  createInitialLoadingState,
  createInitialVibeState,
  type VibeControllerCallbacks,
  type VibeState,
} from './vibe-controller/types.js';
import { toast } from './whisper.ui.js';

const log = createLogger('VibeController');

const VIBE_HEADER_STYLES = `
  .vibe-header__left {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-2xs);
  }

  .vibe-header__eyebrow {
    font-size: var(--text-2xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: var(--tracking-widest);
    text-transform: uppercase;
    color: var(--persona-text);
  }
`;

let container: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let isVisible = false;
let activityVibesExpanded = false;
let showingLightsSetup = false;
let showingThermostatSetup = false;
let callbacks: VibeControllerCallbacks = {};

const currentState: VibeState = createInitialVibeState();
const loadingState = createInitialLoadingState();

const focusTrap = createFocusTrap(() => container);

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.vibe-overlay').forEach((el) => el.remove());
  document.querySelectorAll('.ecobee-pin-dialog').forEach((el) => el.remove());
  document.querySelectorAll('style').forEach((el) => {
    if (el.textContent?.includes('.vibe-overlay')) el.remove();
  });

  container = null;
  styleElement = null;
  isVisible = false;
  focusTrap.reset();
}

function injectStyles(): void {
  if (styleElement) return;
  styleElement = document.createElement('style');
  styleElement.textContent = `${getVibeBaseStyles()}${VIBE_HEADER_STYLES}${getVibeControlsStyles()}${getVibeSetupAndDialogStyles()}`;
  document.head.appendChild(styleElement);
}

async function openSmartHomeForLights(): Promise<void> {
  showingLightsSetup = false;
  render();
  hide();
  const { showSmartHomeSettings } = await import('./smart-home-settings.ui.js');
  await showSmartHomeSettings();
}

async function connectThermostatViaEcobee(): Promise<void> {
  loadingState.connectingThermostat = true;
  render();
  toast.info(t('vibe.gettingEcobeePin', 'Getting Ecobee PIN...'));

  try {
    const result = await apiPost<{
      pin?: string;
      expiresInMinutes?: number;
      instructions?: string;
    }>('/api/ecobee/link/start', {});

    loadingState.connectingThermostat = false;
    render();

    if (result.ok && result.data?.pin) {
      showEcobeePinDialog(result.data.pin, result.data.expiresInMinutes || 10);

      const checkConnection = setInterval(() => {
        void (async () => {
          const status = await apiGet<{ status: string }>('/api/ecobee/link/status');
          if (status.ok && status.data?.status === 'connected') {
            clearInterval(checkConnection);
            hideEcobeePinDialog();
            toast.success(t('vibe.thermostatConnected', 'Thermostat connected!'));
            currentState.temperature.connected = true;
            showingThermostatSetup = false;
            render();
          } else if (status.ok && status.data?.status === 'expired') {
            clearInterval(checkConnection);
            hideEcobeePinDialog();
            toast.warning(t('vibe.pinExpiredRetry', 'PIN expired. Try again?'));
          }
        })();
      }, 5000);

      setTimeout(() => {
        clearInterval(checkConnection);
        hideEcobeePinDialog();
      }, 600000);
    } else {
      toast.error(t('vibe.couldNotGetPin', "Couldn't get PIN. Is Ecobee configured?"));
    }
  } catch (error) {
    loadingState.connectingThermostat = false;
    render();
    if (import.meta.env?.DEV) log.debug('Failed to connect Ecobee:', error);
    toast.error(t('vibe.couldNotConnect', "Couldn't connect. Try again?"));
  }
}

function render(): void {
  const content = container?.querySelector('.vibe-body');
  if (!content) return;

  content.textContent = '';
  content.appendChild(
    renderPresets({
      state: currentState,
      loadingState,
      activityVibesExpanded,
      onToggleActivityVibes: (expanded) => {
        activityVibesExpanded = expanded;
      },
      onActivatePreset: (preset) =>
        activateVibePreset(preset, currentState, loadingState, callbacks, render),
    })
  );
  content.appendChild(renderMusicSection(currentState, loadingState, controlMusic));
  content.appendChild(
    renderLightsSection({
      state: currentState,
      loadingState,
      showingSetup: showingLightsSetup,
      onShowSetup: () => {
        showingLightsSetup = true;
        render();
      },
      onHideSetup: () => {
        showingLightsSetup = false;
        render();
      },
      onOpenSmartHome: openSmartHomeForLights,
      onSetBrightness: setLightBrightness,
      onSetColorTemp: setLightColorTemp,
    })
  );
  content.appendChild(
    renderTemperatureSection({
      state: currentState,
      loadingState,
      showingSetup: showingThermostatSetup,
      onShowSetup: () => {
        showingThermostatSetup = true;
        render();
      },
      onHideSetup: () => {
        showingThermostatSetup = false;
        render();
      },
      onConnectEcobee: connectThermostatViaEcobee,
      onAdjustTemperature: (delta) =>
        adjustVibeTemperature(delta, currentState, loadingState, render),
    })
  );
}

export function initialize(): void {
  cleanupOrphanedElements();
  if (container) return;

  injectStyles();

  getMusicStateManager().subscribe(() => {
    currentState.music = { ...currentState.music, ...getMusicSnapshot() };
    if (isVisible) render();
  });

  container = createElement('div', { className: 'vibe-overlay' });
  const panel = createElement('div', {
    className: 'vibe-panel',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'vibe-title',
  });
  panel.appendChild(renderHeader(hide));
  panel.appendChild(createElement('div', { className: 'vibe-body' }));
  container.appendChild(panel);

  container.addEventListener('click', (e) => {
    if (e.target === container) hide();
  });

  document.addEventListener('keydown', (e) => {
    if (!isVisible) return;
    if (e.key === 'Escape') {
      hide();
      return;
    }
    focusTrap.handleKeydown(e);
  });

  document.body.appendChild(container);
}

export async function show(): Promise<void> {
  initialize();
  if (!container) return;

  loadingState.fetchingState = true;
  render();

  await fetchVibeState(currentState);

  loadingState.fetchingState = false;
  render();

  container.classList.add('vibe-overlay--visible');
  isVisible = true;
  focusTrap.activate();
}

export function hide(): void {
  if (!container) return;

  container.classList.remove('vibe-overlay--visible');
  isVisible = false;
  focusTrap.deactivate();
  callbacks.onClose?.();
}

export function setCallbacks(cbs: VibeControllerCallbacks): void {
  callbacks = cbs;
}

export function getState(): VibeState {
  return { ...currentState };
}

export default {
  initialize,
  show,
  hide,
  setCallbacks,
  getState,
};
