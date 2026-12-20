/** Smart home settings: Ecobee, Hue, LIFX, Sonos, Siri Shortcuts. */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { stopEcobeeLinkPoll } from './ecobee-link-poll.js';
import {
  checkSonosOAuthReturn,
  connectLifxToken,
  consumeOAuthSuccessCallback,
  disconnectSmartHomeIntegration,
  fetchIntegrationStatus,
  pairHueBridgeRequest,
  startEcobeeConnection,
  startSonosOAuthFlow,
} from './smart-home-settings/api.js';
import { clearElement, createSetupContainer } from './smart-home-settings/dom.js';
import {
  createSettingsShell,
  renderLoadingState,
  renderMainView,
} from './smart-home-settings/main-view.js';
import { renderEcobeeSetup, renderEcobeeWaitingState } from './smart-home-settings/setup-ecobee.js';
import { renderHueSetup } from './smart-home-settings/setup-hue.js';
import { renderLifxSetup, renderSonosSetup } from './smart-home-settings/setup-lifx-sonos.js';
import { getSmartHomeControlStyles } from './smart-home-settings/styles-controls.js';
import { getSmartHomePanelStyles } from './smart-home-settings/styles-panel.js';
import { getSmartHomeSetupStyles } from './smart-home-settings/styles-setup.js';
import {
  NOT_CONNECTED,
  type IntegrationStatus,
  type SetupFlowId,
  type SmartHomeCallbacks,
  type SmartHomeCssTokens,
} from './smart-home-settings/types.js';
import { toast } from './whisper.ui.js';

const SMART_HOME_CSS_TOKENS: SmartHomeCssTokens = {
  c1: 'var(--color-utility-backdrop, rgba(44, 37, 32, 0.75))',
  c2: 'var(--color-bg-elevated, #FFFDFB)',
  c3: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c4: 'var(--shadow-xl, 0 8px 32px rgba(0, 0, 0, 0.12))',
  c5: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  c6: 'var(--color-text-primary, #2C2520)',
  c7: 'var(--color-text-muted, #8A8178)',
  c8: 'var(--color-bg-hover, rgba(44, 37, 32, 0.05))',
  c9: 'var(--color-text-secondary, #5C5650)',
  c10: 'var(--color-bg-card, #FFFFFF)',
  c11: 'var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.08))',
  c12: 'var(--color-ferni, #4a6741)',
  c13: 'var(--persona-tint, rgba(74, 103, 65, 0.05))',
  c14: 'var(--color-bg-hover-strong, rgba(44, 37, 32, 0.1))',
  c15: 'var(--color-border-subtle, rgba(44, 37, 32, 0.2))',
  c16: 'var(--color-border-subtle, rgba(44, 37, 32, 0.15))',
  c17: 'var(--color-bg-hover, rgba(44, 37, 32, 0.08))',
  c18: 'var(--color-semantic-error-bg, rgba(220, 53, 69, 0.1))',
  c19: 'var(--color-semantic-error, #dc3545)',
  d1: '0.8s',
  d2: '0.4s',
  fs1: '1.25rem',
  fs2: '0.95rem',
  fs3: '1rem',
  fs4: '0.85rem',
  fs5: '0.8rem',
  fs6: '1.1rem',
  fs7: '0.9rem',
};

let container: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let callbacks: SmartHomeCallbacks = {};
let currentSetupFlow: SetupFlowId | null = null;
let setupStep = 0;
let hueBridgeIp = '';

function injectStyles(): void {
  if (styleElement) return;
  styleElement = document.createElement('style');
  styleElement.textContent = `${getSmartHomePanelStyles(SMART_HOME_CSS_TOKENS)}\n${getSmartHomeSetupStyles(SMART_HOME_CSS_TOKENS)}\n${getSmartHomeControlStyles(SMART_HOME_CSS_TOKENS)}`;
  document.head.appendChild(styleElement);
}

function goToStep(step: number): void {
  setupStep = step;
  renderSetupStep();
}

function exitSetupToMain(): void {
  currentSetupFlow = null;
  void loadAndRenderStatus();
}

function startSetupFlow(integration: SetupFlowId): void {
  currentSetupFlow = integration;
  setupStep = 0;
  renderSetupStep();
}

function renderSetupStep(): void {
  const content = container?.querySelector('.smart-home-settings__content');
  if (!content || !currentSetupFlow) return;

  clearElement(content);
  const setup = createSetupContainer(currentSetupFlow, () => {
    if (setupStep > 0) goToStep(setupStep - 1);
    else exitSetupToMain();
  });

  if (currentSetupFlow === 'ecobee') {
    renderEcobeeSetup(setup, setupStep, {
      onNextStep: () => goToStep(1),
      onConnect: () => connectEcobee(),
    });
  } else if (currentSetupFlow === 'hue') {
    renderHueSetup(setup, setupStep, hueBridgeIp, {
      onBridgeIpChange: (ip) => {
        hueBridgeIp = ip;
      },
      onBridgeFound: () => goToStep(1),
      onPair: () => pairHueBridge(),
      onDone: exitSetupToMain,
    });
  } else if (currentSetupFlow === 'lifx') {
    renderLifxSetup(setup, setupStep, {
      onNextStep: () => goToStep(1),
      onConnect: (token) => connectLifx(token),
    });
  } else if (currentSetupFlow === 'sonos') {
    renderSonosSetup(setup, startSonosOAuthFlow);
  }

  content.appendChild(setup);
}

async function connectEcobee(): Promise<void> {
  renderLoadingState(container);
  await startEcobeeConnection({
    onConnected: () => {
      callbacks.onConnected?.('ecobee');
      exitSetupToMain();
    },
    onExpired: () => goToStep(1),
    onWaiting: () => renderEcobeeWaitingState(container, exitSetupToMain),
    onFailed: () => goToStep(1),
  });
}

async function pairHueBridge(): Promise<void> {
  renderLoadingState(container);
  await pairHueBridgeRequest(hueBridgeIp, {
    onConnected: () => {
      callbacks.onConnected?.('hue');
      goToStep(2);
    },
    onRetry: () => goToStep(1),
  });
}

async function connectLifx(token: string): Promise<void> {
  renderLoadingState(container);
  await connectLifxToken(token, {
    onConnected: () => {
      callbacks.onConnected?.('lifx');
      exitSetupToMain();
    },
    onFailed: () => goToStep(1),
  });
}

function showDisconnectConfirm(integration: string, name: string): void {
  if (confirm(t('smarthome.confirmDisconnect', { name }))) {
    renderLoadingState(container);
    void disconnectSmartHomeIntegration(integration, callbacks, () => {
      void loadAndRenderStatus();
    });
  }
}

async function loadAndRenderStatus(): Promise<void> {
  renderLoadingState(container);
  const timeout = new Promise<IntegrationStatus>((resolve) => {
    setTimeout(() => resolve(NOT_CONNECTED), 15000);
  });
  const mainActions = {
    onOpenSiriShortcuts: () => {
      void import('./webhook-settings.ui.js').then(({ showWebhookSettings }) => {
        showWebhookSettings({ tab: 'siri' });
      });
    },
    onDisconnect: showDisconnectConfirm,
    onStartSetup: startSetupFlow,
  };

  try {
    const status = await Promise.race([fetchIntegrationStatus(), timeout]);
    renderMainView(container, status, mainActions);
  } catch {
    renderMainView(container, NOT_CONNECTED, mainActions);
  }
}

export async function showSmartHomeSettings(cbs?: SmartHomeCallbacks): Promise<void> {
  if (container) return;

  callbacks = cbs ?? {};
  injectStyles();

  container = createSettingsShell(hideSmartHomeSettings);
  document.body.appendChild(container);

  requestAnimationFrame(() => {
    container?.classList.add('smart-home-settings--visible');
  });

  await loadAndRenderStatus();
  consumeOAuthSuccessCallback(callbacks);
}

export function hideSmartHomeSettings(): void {
  stopEcobeeLinkPoll();
  if (!container) return;

  container.classList.remove('smart-home-settings--visible');

  setTimeout(() => {
    container?.remove();
    container = null;
    currentSetupFlow = null;
    setupStep = 0;
    callbacks.onClose?.();
  }, DURATION.NORMAL);
}

export function initSmartHomeSettings(): void {
  const oauthResult = checkSonosOAuthReturn();

  if (oauthResult) {
    void showSmartHomeSettings().then(() => {
      setTimeout(() => {
        if (oauthResult === 'success') {
          toast.success(t('toasts.sonosConnected'));
        } else {
          toast.error(t('smarthome.sonosSetup.connectSonosFailed'));
        }
      }, 300);
    });
    return;
  }

  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.has('smart_home')) {
    void showSmartHomeSettings();
  }
}
