/**
 * Vibe Controller UI
 *
 * Thin facade orchestrating environment atmosphere controls (music, lights,
 * temperature) and delegating presets, renderers, and verbatim styles to
 * ./vibe-controller/.
 *
 * @module vibe-controller.ui
 */

import { t } from '../i18n/index.js';
import { getMusicStateManager } from '../services/music-state-manager.js';
import { apiGet, apiPost } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { getMusicSnapshot } from './vibe-controller.api.js';
import { fetchVibeState, renderVibeBody } from './vibe-controller/controller-actions.js';
import { createElement, createFocusTrap } from './vibe-controller/dom-helpers.js';
import { configurePresetLightColors } from './vibe-controller/presets.js';
import { hideEcobeePinDialog, showEcobeePinDialog } from './vibe-controller/sections-climate.js';
import { renderHeader } from './vibe-controller/sections-presets-music.js';
import { getVibeBaseStyles } from './vibe-controller/styles-base.js';
import { getVibeControlsStyles } from './vibe-controller/styles-controls.js';
import { getVibeSetupAndDialogStyles } from './vibe-controller/styles-ecobee.js';
import { getVibeHeaderAndPresetStyles } from './vibe-controller/styles-header.js';
import { getVibeClimateStyles } from './vibe-controller/styles-sliders.js';
import {
  createInitialLoadingState,
  createInitialVibeState,
  type VibeControllerCallbacks,
  type VibeCssTokens,
  type VibeState,
} from './vibe-controller/types.js';
import { toast } from './whisper.ui.js';

const log = createLogger('VibeController');

configurePresetLightColors({ socialColor: '#c4a265', gamingColor: '#3a6b73' });

const VIBE_CSS_TOKENS: VibeCssTokens = {
  c1: 'var(--color-bg-elevated, #FFFDFB)',
  c2: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c3: 'var(--color-text-primary, #2C2520)',
  c4: 'var(--color-text-muted, #756A5E)',
  c5: 'var(--color-bg-secondary, rgba(44, 37, 32, 0.05))',
  c6: 'var(--color-bg-secondary, rgba(44, 37, 32, 0.03))',
  c7: 'var(--color-bg-tertiary, rgba(44, 37, 32, 0.06))',
  c8: 'var(--color-ferni, #3D5A45)',
  c9: 'var(--color-ferni-tint, rgba(61, 90, 69, 0.1))',
  c10: 'var(--color-text-secondary, #5C544A)',
  c11: 'var(--color-semantic-success, #22c55e)',
  c12: 'var(--color-bg-tertiary, rgba(44, 37, 32, 0.1))',
  c13: 'var(--color-ferni-tint, rgba(61, 90, 69, 0.2))',
  c14: 'var(--color-ferni-hover, #4a6d52)',
  c15: 'var(--color-border-medium, rgba(44, 37, 32, 0.1))',
  c16: 'var(--color-text-dimmed, #A89D90)',
  c17: 'var(--color-border-medium, rgba(44, 37, 32, 0.15))',
  c18: 'var(--color-semantic-success-tint, rgba(34, 197, 94, 0.1))',
  c19: 'var(--color-semantic-warning-tint, rgba(245, 158, 11, 0.1))',
  c20: 'var(--color-semantic-warning, #f59e0b)',
  c21: 'var(--color-border-subtle, rgba(44, 37, 32, 0.1))',
  c22: 'rgba(44, 37, 32, 0.75)',
  c23: 'rgba(44, 37, 32, 0.2)',
  fs1: '1.5rem',
  fs2: '0.9375rem',
  fs3: '0.75rem',
  fs4: '1rem',
  fs5: '0.875rem',
  fs6: '0.8125rem',
  fs7: '3rem',
  fs8: '1.125rem',
  fs9: '1.25rem',
  fs10: '2.5rem',
  d1: '1s',
};

const VIBE_HEADER_STYLES = `    .vibe-header__left {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs, 2px);
    }

    .vibe-header__eyebrow {
      font-size: 0.6875rem;
      font-weight: 600;
      letter-spacing: 0.1em;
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
  styleElement.textContent = `${getVibeBaseStyles(VIBE_CSS_TOKENS)}${VIBE_HEADER_STYLES}${getVibeHeaderAndPresetStyles(VIBE_CSS_TOKENS)}\n${getVibeControlsStyles(VIBE_CSS_TOKENS)}\n${getVibeClimateStyles(VIBE_CSS_TOKENS)}\n${getVibeSetupAndDialogStyles(VIBE_CSS_TOKENS)}`;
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
  renderVibeBody(content, {
    state: currentState,
    loadingState,
    callbacks,
    activityVibesExpanded,
    showingLightsSetup,
    showingThermostatSetup,
    onToggleActivityVibes: (expanded) => {
      activityVibesExpanded = expanded;
    },
    onSetLightsSetup: (showing) => {
      showingLightsSetup = showing;
      render();
    },
    onSetThermostatSetup: (showing) => {
      showingThermostatSetup = showing;
      render();
    },
    onOpenSmartHome: openSmartHomeForLights,
    onConnectEcobee: connectThermostatViaEcobee,
    onRender: render,
  });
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

export default { initialize, show, hide, setCallbacks, getState };
