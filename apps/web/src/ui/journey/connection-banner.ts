/**
 * Journey Connection Banner Renderer
 *
 * Renders the honest connection state banner inside the Journey modal.
 *
 * @module journey/connection-banner
 */

import { t } from '../../i18n/index.js';
import { JOURNEY_ICONS } from '../icons/journey-icons.js';
import type { ConnectionState } from './types.js';

const ICONS = JOURNEY_ICONS;

export function renderConnectionBanner(state: ConnectionState): string {
  switch (state) {
    case 'connected':
    case 'speaking':
      // Connected - show happy state
      return `
        <div class="journey-connection journey-connection--connected">
          <span class="journey-connection__icon">${ICONS.heartFilled}</span>
          <span class="journey-connection__text">${t('journey.connectionConnected')}</span>
        </div>
      `;

    case 'connecting':
      // Connecting - show loading state
      return `
        <div class="journey-connection journey-connection--connecting">
          <span class="journey-connection__icon journey-connection__icon--spin">${ICONS.loader}</span>
          <span class="journey-connection__text">${t('journey.connectionConnecting')}</span>
        </div>
      `;

    case 'error':
      // Error - show retry option
      return `
        <div class="journey-connection journey-connection--error">
          <span class="journey-connection__icon">${ICONS.heartBroken}</span>
          <div class="journey-connection__content">
            <span class="journey-connection__text">${t('journey.connectionError')}</span>
            <p class="journey-connection__subtext">${t('journey.connectionErrorMessage')}</p>
          </div>
          <button class="journey-connect-btn journey-connect-btn--retry">
            ${ICONS.phone}
            <span>${t('journey.connectionReconnect')}</span>
          </button>
        </div>
      `;

    case 'disconnected':
    default:
      // Idle is the normal resting state, not a failure: invite, don't apologize
      return `
        <div class="journey-connection journey-connection--idle">
          <span class="journey-connection__icon">${ICONS.messageHeart}</span>
          <div class="journey-connection__content">
            <span class="journey-connection__text">${t('journey.connectionIdle')}</span>
            <p class="journey-connection__subtext">${t('journey.connectionIdleMessage')}</p>
          </div>
          <button class="journey-connect-btn">
            ${ICONS.phone}
            <span>${t('journey.connectionStartTalking')}</span>
          </button>
        </div>
      `;
  }
}
