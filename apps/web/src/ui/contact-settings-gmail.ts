/**
 * "Send email as me" Gmail toggle inside Contact Settings (GMAIL_SEND_AS_USER).
 *
 * Reads status bundled in GET /api/user/contact (zero extra HTTP calls and zero
 * 503 console noise when the flag is off). When enabled, offers Connect Gmail
 * (via POST /auth/oauth/start) and Disconnect (POST /auth/google/gmail-send/disconnect).
 *
 * @module ui/contact-settings-gmail
 */
import { t } from '../i18n/index.js';
import { startOAuthConnect } from '../services/oauth-connect.service.js';
import { apiPost } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { escapeAttr } from './contact-settings-phone.js';
import type { ContactSettingsState } from './contact-settings-types.js';

const log = createLogger('ContactSettingsGmail');
const DISCONNECT_PATH = '/auth/google/gmail-send/disconnect';

export interface GmailSendPayload {
  available?: boolean;
  connected?: boolean;
  email?: string | null;
}

export function applyGmailSendStatus(
  state: ContactSettingsState,
  payload: GmailSendPayload | null | undefined
): void {
  if (!payload?.available) {
    state.gmailSend = { available: false, connected: false, email: null };
    return;
  }
  state.gmailSend = {
    available: true,
    connected: Boolean(payload.connected),
    email: typeof payload.email === 'string' && payload.email ? payload.email : null,
  };
}

export function gmailSendHtml(state: ContactSettingsState): string {
  const g = state.gmailSend;
  if (!g?.available) return '';
  const title = escapeAttr(t('contactSettings.gmailSendTitle', 'Send email as me (Gmail)'));
  const desc = escapeAttr(
    g.connected && g.email
      ? t(
          'contactSettings.gmailSendConnectedDesc',
          { email: g.email },
          'Connected as {email}. Ferni only sends an email after you confirm it.'
        )
      : t(
          'contactSettings.gmailSendDesc',
          'Let Ferni send emails you approve from your own Gmail address instead of Ferni.'
        )
  );
  const actionLabel = escapeAttr(
    g.connected
      ? t('contactSettings.gmailSendDisconnect', 'Disconnect')
      : t('contactSettings.gmailSendConnect', 'Connect Gmail')
  );
  const actionId = g.connected ? 'gmail-send-disconnect-btn' : 'gmail-send-connect-btn';
  return `
    <div class="contact-settings-section" id="gmail-send-section">
      <div class="contact-settings-section-header">
        <div class="contact-settings-section-title" id="gmail-send-label">${title}</div>
        <button type="button" class="contact-settings-btn contact-settings-btn--secondary" id="${actionId}">
          ${actionLabel}
        </button>
      </div>
      <p class="contact-settings-quiet-note" id="gmail-send-desc">${desc}</p>
    </div>`;
}

export function bindGmailSendActions(
  container: HTMLElement,
  state: ContactSettingsState,
  onRender: () => void
): void {
  const connectBtn = container.querySelector<HTMLButtonElement>('#gmail-send-connect-btn');
  connectBtn?.addEventListener('click', async () => {
    connectBtn.disabled = true;
    const result = await startOAuthConnect('gmail_send', '/?open=contact-settings');
    if (!result.success) {
      connectBtn.disabled = false;
      state.error = result.error || t('oauthConnect.failed', "Couldn't start Gmail connection.");
      onRender();
    }
  });

  const disconnectBtn = container.querySelector<HTMLButtonElement>('#gmail-send-disconnect-btn');
  disconnectBtn?.addEventListener('click', async () => {
    disconnectBtn.disabled = true;
    const res = await apiPost<{ success?: boolean }>(DISCONNECT_PATH, {}).catch(() => null);
    if (res?.ok) {
      state.gmailSend = { available: true, connected: false, email: null };
      state.success = t('contactSettings.gmailSendDisconnected', 'Disconnected Gmail sending.');
      log.info('Gmail send-as-me disconnected');
    } else {
      state.error = t('contactSettings.errorSave', "Couldn't disconnect Gmail. Try again?");
    }
    onRender();
  });
}
