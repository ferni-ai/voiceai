/**
 * LinkedIn, Banking, and Social Graph HTML section renderers for Integrations Settings UI.
 *
 * @module ui/integrations-settings/render-extra-sections
 */

import { LINKEDIN_ENABLED } from '../../config/linkedin.js';
import { t } from '../../i18n/index.js';
import { ICONS } from './icons.js';
import type { IntegrationCapabilities, IntegrationStatus } from './types.js';

export function renderStatusBadge(connected: boolean): string {
  if (connected) {
    return `
        <span class="integrations-settings__status integrations-settings__status--connected">
          ${ICONS.check}
          <span>${t('integrationsSettings.connected')}</span>
        </span>
      `;
  }
  return `
      <span class="integrations-settings__status integrations-settings__status--disconnected">
        <span>${t('integrationsSettings.notConnected')}</span>
      </span>
    `;
}

export function renderCapability(name: string, active: boolean): string {
  return `
      <div class="integrations-settings__capability ${active ? 'integrations-settings__capability--active' : ''}">
        <span class="integrations-settings__capability-icon">${active ? ICONS.zap : ''}</span>
        <span>${name}</span>
      </div>
    `;
}

export function renderLinkedInSection(
  status: IntegrationStatus,
  capabilities: IntegrationCapabilities
): string {
  if (!LINKEDIN_ENABLED) return '';
  return `<!-- LinkedIn Section (off: config/linkedin.ts) -->
          <section class="integrations-settings__section">
            <div class="integrations-settings__section-header">
              <span class="integrations-settings__section-icon">${ICONS.linkedin}</span>
              <div class="integrations-settings__section-info">
                <h3>${t('integrationsSettings.career')}</h3>
                <p>${t('integrationsSettings.rememberAnniversaries')}</p>
              </div>
              ${renderStatusBadge(status.linkedin.connected)}
            </div>

            ${status.linkedin.connected ? `
              <div class="integrations-settings__connected-info">
                <span class="integrations-settings__platform-name">${
                  status.linkedin.profile
                    ? `${status.linkedin.profile.firstName} ${status.linkedin.profile.lastName}`
                    : 'LinkedIn Connected'
                }</span>
                <button class="integrations-settings__disconnect-btn" data-action="disconnect-linkedin">
                  ${ICONS.unlink}
                  <span>${t('integrationsSettings.disconnect')}</span>
                </button>
              </div>
              ${status.linkedin.profile?.headline ? `
                <p class="integrations-settings__profile-headline">${status.linkedin.profile.headline}</p>
              ` : ''}
              <div class="integrations-settings__capabilities-list">
                ${renderCapability(t('integrationsSettings.careerMilestoneAwareness'), capabilities.careerAwareness)}
              </div>
            ` : `
              <button class="integrations-settings__connect-btn" data-action="connect-linkedin">
                ${ICONS.link}
                <span>${t('integrationsSettings.connectLinkedIn')}</span>
              </button>
              <p class="integrations-settings__privacy-note">
                ${ICONS.shield}
                ${t('integrationsSettings.privacyLinkedin')}
              </p>
            `}
          </section>`;
}

export function renderBankingAndSocialSections(
  status: IntegrationStatus,
  capabilities: IntegrationCapabilities
): string {
  return `          <!-- Banking Section -->
          <section class="integrations-settings__section">
            <div class="integrations-settings__section-header">
              <span class="integrations-settings__section-icon">${ICONS.creditCard}</span>
              <div class="integrations-settings__section-info">
                <h3>${t('integrationsSettings.banking')}</h3>
                <p>${t('integrationsSettings.predictCashFlow')}</p>
              </div>
              ${renderStatusBadge(status.banking.connected)}
            </div>

            ${status.banking.connected ? `
              <div class="integrations-settings__connected-info">
                <span class="integrations-settings__platform-name">${status.banking.institution || t('integrationsSettings.bankConnected')}</span>
                <button class="integrations-settings__disconnect-btn" data-action="disconnect-banking">
                  ${ICONS.unlink}
                  <span>${t('integrationsSettings.disconnect')}</span>
                </button>
              </div>
              <div class="integrations-settings__capabilities-list">
                ${renderCapability(t('integrationsSettings.financialPrediction'), capabilities.financialPrediction)}
              </div>
            ` : `
              <button class="integrations-settings__connect-btn" data-action="connect-banking">
                ${ICONS.link}
                <span>${t('integrationsSettings.connectViaPlaid')}</span>
              </button>
              <p class="integrations-settings__privacy-note">
                ${ICONS.shield}
                ${t('integrationsSettings.privacyBanking')}
              </p>
            `}
          </section>

          <!-- Social Graph Section -->
          <section class="integrations-settings__section">
            <div class="integrations-settings__section-header">
              <span class="integrations-settings__section-icon">${ICONS.users}</span>
              <div class="integrations-settings__section-info">
                <h3>${t('integrationsSettings.relationshipAwareness')}</h3>
                <p>${t('integrationsSettings.rememberEveryone')}</p>
              </div>
              ${renderStatusBadge(status.socialGraph.peopleTracked > 0)}
            </div>

            <div class="integrations-settings__social-info">
              <div class="integrations-settings__social-stat">
                <span class="integrations-settings__stat-number">${status.socialGraph.peopleTracked}</span>
                <span class="integrations-settings__stat-label">${t('integrationsSettings.peopleTracked')}</span>
              </div>
              <div class="integrations-settings__social-actions" role="button" tabindex="0">
                <button class="integrations-settings__text-btn" data-action="view-social-graph">
                  ${t('integrationsSettings.viewRelationships')}
                </button>
                ${status.socialGraph.peopleTracked > 0 ? `
                  <button class="integrations-settings__text-btn integrations-settings__text-btn--danger" data-action="clear-social-graph">
                    ${t('integrationsSettings.clearData')}
                  </button>
                ` : ''}
              </div>
            </div>
            <div class="integrations-settings__capabilities-list">
              ${renderCapability(t('integrationsSettings.relationshipInsights'), capabilities.relationshipInsights)}
            </div>
            <p class="integrations-settings__privacy-note">
              ${ICONS.shield}
              Privacy-first: We only track names you mention in conversation, never access your contacts.
            </p>
          </section>`;
}
