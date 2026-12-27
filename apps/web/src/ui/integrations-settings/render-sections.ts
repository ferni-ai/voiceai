/**
 * Core panel shell, Biometrics, and Calendar HTML renderers for Integrations Settings UI.
 *
 * @module ui/integrations-settings/render-sections
 */

import { t } from '../../i18n/index.js';
import {
  getBiometricsPlatformList,
  type WearableProviderStatus,
} from '../../services/biometrics.service.js';
import { ICONS } from './icons.js';
import {
  renderBankingAndSocialSections,
  renderCapability,
  renderLinkedInSection,
  renderStatusBadge,
} from './render-extra-sections.js';
import type { IntegrationCapabilities, IntegrationStatus } from './types.js';

function renderBiometricsSection(
  status: IntegrationStatus,
  capabilities: IntegrationCapabilities,
  wearables: WearableProviderStatus[] | null
): string {
  return `          <!-- Biometrics Section -->
          <section class="integrations-settings__section">
            <div class="integrations-settings__section-header">
              <span class="integrations-settings__section-icon">${ICONS.activity}</span>
              <div class="integrations-settings__section-info">
                <h3>${t('integrationsSettings.healthBiometrics')}</h3>
                <p>${t('integrationsSettings.knownWhenStressed')}</p>
              </div>
              ${renderStatusBadge(status.biometrics.connected)}
            </div>

            ${status.biometrics.connected ? `
              <div class="integrations-settings__connected-info">
                <span class="integrations-settings__platform-name">${status.biometrics.platform || t('integrationsSettings.connected')}</span>
                <button class="integrations-settings__disconnect-btn" data-action="disconnect-biometrics">
                  ${ICONS.unlink}
                  <span>${t('integrationsSettings.disconnect')}</span>
                </button>
              </div>
              <div class="integrations-settings__capabilities-list">
                ${renderCapability(t('integrationsSettings.stressAwareness'), capabilities.stressAwareness)}
                ${renderCapability(t('integrationsSettings.sleepQuality'), capabilities.sleepAwareness)}
              </div>
            ` : `
              <div class="integrations-settings__platforms">
                ${getBiometricsPlatformList(wearables).map(p => {
                  const icon = p.id === 'apple_health' ? ICONS.heart : ICONS.activity;
                  return !p.available ? `
                  <div class="integrations-settings__platform-btn integrations-settings__platform-btn--disabled" aria-disabled="true">
                    <span class="integrations-settings__platform-icon">${icon}</span>
                    <span>${p.name}</span>
                    <span class="integrations-settings__coming-soon-badge">${t('integrationsSettings.notAvailableYet')}</span>
                  </div>
                  ` : `
                  <button class="integrations-settings__platform-btn" data-action="connect-biometrics" data-platform="${p.id}">
                    <span class="integrations-settings__platform-icon">${icon}</span>
                    <span>${p.name}</span>
                    ${ICONS.chevronRight}
                  </button>
                  `;
                }).join('')}
              </div>
            `}
          </section>`;
}

function renderCalendarSection(
  status: IntegrationStatus,
  capabilities: IntegrationCapabilities
): string {
  return `          <!-- Calendar Section -->
          <section class="integrations-settings__section">
            <div class="integrations-settings__section-header">
              <span class="integrations-settings__section-icon">${ICONS.calendar}</span>
              <div class="integrations-settings__section-info">
                <h3>${t('integrationsSettings.calendar')}</h3>
                <p>${t('integrationsSettings.anticipateDay')}</p>
              </div>
              ${renderStatusBadge(status.calendar.connected)}
            </div>

            ${status.calendar.connected ? `
              <div class="integrations-settings__connected-info">
                <span class="integrations-settings__platform-name">${t('integrationsSettings.googleCalendar')}</span>
                <button class="integrations-settings__disconnect-btn" data-action="disconnect-calendar">
                  ${ICONS.unlink}
                  <span>${t('integrationsSettings.disconnect')}</span>
                </button>
              </div>
              <div class="integrations-settings__capabilities-list">
                ${renderCapability(t('integrationsSettings.eventAnticipation'), capabilities.eventAnticipation)}
                ${renderCapability(t('integrationsSettings.locationAwareness'), capabilities.locationAwareness)}
              </div>
            ` : `
              <button class="integrations-settings__connect-btn" data-action="connect-calendar">
                ${ICONS.link}
                <span>${t('integrationsSettings.connectGoogleCalendar')}</span>
              </button>
              <p class="integrations-settings__privacy-note">
                ${ICONS.shield}
                ${t('integrationsSettings.privacyCalendar')}
              </p>
            `}
          </section>`;
}

export function renderIntegrationsPanelHtml(
  status: IntegrationStatus,
  capabilities: IntegrationCapabilities,
  wearables: WearableProviderStatus[] | null
): string {
  const activeCapabilities = Object.values(capabilities).filter(Boolean).length;
  const totalCapabilities = Object.values(capabilities).length;

  return `
      <div class="integrations-settings__backdrop"></div>
      <div class="integrations-settings__card">
        <header class="integrations-settings__header">
          <div class="integrations-settings__title-wrap">
            <span class="integrations-settings__icon-wrap">${ICONS.sparkles}</span>
            <div>
              <h2>${t('integrationsSettings.betterThanHuman')}</h2>
              <p class="integrations-settings__subtitle">${t('integrationsSettings.superhuman')}</p>
            </div>
          </div>
          <button class="integrations-settings__close" aria-label="${t('common.close')}">${ICONS.close}</button>
        </header>

        <div class="integrations-settings__capabilities-bar">
          <div class="integrations-settings__capabilities-info">
            <span class="integrations-settings__capabilities-count">${activeCapabilities}/${totalCapabilities}</span>
            <span class="integrations-settings__capabilities-label">${t('integrationsSettings.capabilitiesActive')}</span>
          </div>
          <div class="integrations-settings__capabilities-progress">
            <div class="integrations-settings__capabilities-fill" style="width: ${(activeCapabilities / totalCapabilities) * 100}%"></div>
          </div>
        </div>

        <div class="integrations-settings__content">
${renderBiometricsSection(status, capabilities, wearables)}

${renderCalendarSection(status, capabilities)}

          ${renderLinkedInSection(status, capabilities)}
${renderBankingAndSocialSections(status, capabilities)}
        </div>
      </div>
    `;
}
