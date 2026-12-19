/**
 * Integrations Settings UI
 *
 * Thin facade orchestrating external service connections and delegating
 * rendering, event bindings, icons, and styles to ./integrations-settings/.
 *
 * @module ui/integrations-settings
 */

import { t } from '../i18n/index.js';
import {
  fetchWearableProviders,
  getLinkedWearables,
  type WearableProviderStatus,
} from '../services/biometrics.service.js';
import { apiGet } from '../utils/api.js';
import { bindIntegrationsEvents } from './integrations-settings/events.js';
import { renderIntegrationsPanelHtml } from './integrations-settings/render-sections.js';
import { getIntegrationsControlsStyles } from './integrations-settings/styles-controls.js';
import { getIntegrationsLayoutStyles } from './integrations-settings/styles-layout.js';
import { getIntegrationsThemeStyles } from './integrations-settings/styles-theme.js';
import type {
  IntegrationCapabilities,
  IntegrationStatus,
  IntegrationsCssTokens,
  IntegrationsUICallbacks,
} from './integrations-settings/types.js';

export type { IntegrationCapabilities, IntegrationStatus, IntegrationsUICallbacks };

const INTEGRATIONS_CSS_TOKENS: IntegrationsCssTokens = {
  cBackdrop: 'rgba(44, 37, 32, 0.75)',
  cBgElevated: '#FFFDFB',
  cBorder08: 'rgba(44, 37, 32, 0.08)',
  sCard: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  cAccentPrimary: '#2d5a3d',
  cAccentSecondary: '#4a6741',
  cTextPrimary: '#2c2520',
  cTextSecondary: '#5c544a',
  cBgTertiary: '#ebe6df',
  cBgSecondary: '#f5f2ed',
  cPersonaTint: 'rgba(74, 103, 65, 0.06)',
  cBorder05: 'rgba(44, 37, 32, 0.05)',
  cSuccessBg: 'rgba(34, 139, 34, 0.1)',
  cSuccess: '#228b22',
  cTextMuted: '#756a5e',
  cBorder20: 'rgba(44, 37, 32, 0.2)',
  cErrorBg: 'rgba(220, 53, 69, 0.1)',
  cError: '#dc3545',
  cBorder10: 'rgba(44, 37, 32, 0.1)',
  fsBadge: '10px',
  cErrorDark: '#a71d2a',
  cDarkBackdrop: 'rgba(0, 0, 0, 0.6)',
  cDarkElevated: '#504540',
  cDarkTextPrimary: '#faf6f0',
  cDarkTextSecondary: '#f0ebe4',
  cDarkBgTertiary: '#2a241f',
  cDarkBgSecondary: '#1e1a16',
  cDarkAccentSecondary: '#7cb36b',
  cDarkTextMuted: '#e8e2da',
  imp: '!important',
};

const DEFAULT_CAPABILITIES: IntegrationCapabilities = {
  stressAwareness: false,
  sleepAwareness: false,
  eventAnticipation: false,
  locationAwareness: false,
  careerAwareness: false,
  financialPrediction: false,
  relationshipInsights: false,
};

class IntegrationsSettingsUI {
  private panel: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private callbacks: IntegrationsUICallbacks = {};
  private status: IntegrationStatus | null = null;
  private capabilities: IntegrationCapabilities | null = null;
  private wearables: WearableProviderStatus[] | null = null;

  initialize(): void {
    if (this.panel) return;
    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: IntegrationsUICallbacks): void {
    this.callbacks = callbacks;
  }

  async show(): Promise<void> {
    this.initialize();
    if (!this.panel) return;

    await this.fetchStatus();

    this.renderContent();
    this.panel.classList.add('integrations-settings--visible');
    this.isVisible = true;
  }

  hide(): void {
    if (!this.panel) return;

    this.panel.classList.remove('integrations-settings--visible');
    this.isVisible = false;
    this.callbacks.onClose?.();
  }

  private async fetchStatus(): Promise<void> {
    const [response, wearables] = await Promise.all([
      apiGet<{ integrations: IntegrationStatus; capabilities: IntegrationCapabilities }>(
        '/api/v1/integrations/status'
      ),
      fetchWearableProviders(),
    ]);
    this.wearables = wearables;
    this.status = {
      biometrics: { connected: false, platform: null },
      calendar: { connected: false },
      linkedin: { connected: false, profile: null },
      banking: { connected: false },
      socialGraph: { enabled: true, peopleTracked: 0 },
      ...(response.ok && response.data ? response.data.integrations : {}),
    };
    this.capabilities = response.ok && response.data ? response.data.capabilities : null;
    const linked = getLinkedWearables(wearables);
    if (!this.status.biometrics.connected && linked.length > 0) {
      this.status.biometrics = { connected: true, platform: linked.join(', ') };
    }
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'integrations-settings';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('accessibility.integrationSettings'));

    document.body.appendChild(this.panel);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) {
        this.hide();
      }
    });
  }

  private renderContent(): void {
    if (!this.panel || !this.status) return;

    const capabilities = this.capabilities || DEFAULT_CAPABILITIES;
    this.panel.innerHTML = renderIntegrationsPanelHtml(this.status, capabilities, this.wearables);
    bindIntegrationsEvents(this.panel, this.callbacks, () => this.hide());
  }

  private injectStyles(): void {
    if (this.styleElement) return;

    this.styleElement = document.createElement('style');
    this.styleElement.textContent =
      getIntegrationsLayoutStyles(INTEGRATIONS_CSS_TOKENS) +
      getIntegrationsControlsStyles(INTEGRATIONS_CSS_TOKENS) +
      getIntegrationsThemeStyles(INTEGRATIONS_CSS_TOKENS);
    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    this.hide();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.styleElement = null;
  }
}

let instance: IntegrationsSettingsUI | null = null;

export function getIntegrationsSettingsUI(): IntegrationsSettingsUI {
  if (!instance) {
    instance = new IntegrationsSettingsUI();
  }
  return instance;
}

export function initIntegrationsSettingsUI(
  _userId: string,
  callbacks: IntegrationsUICallbacks
): void {
  const ui = getIntegrationsSettingsUI();
  ui.setCallbacks(callbacks);
  ui.initialize();
}

export function showIntegrationsSettings(): Promise<void> {
  return getIntegrationsSettingsUI().show();
}

export function hideIntegrationsSettings(): void {
  getIntegrationsSettingsUI().hide();
}

export default IntegrationsSettingsUI;
