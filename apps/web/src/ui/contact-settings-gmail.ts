/**
 * "Send email as me" Gmail toggle inside Contact Settings (GMAIL_SEND_AS_USER).
 *
 * Calls GET /auth/google/gmail-send/status to determine whether the feature is
 * enabled for the signed-in caller. When the server returns 503 (flag off) or
 * an error, nothing renders so disabled accounts see no broken controls.
 *
 * @module ui/contact-settings-gmail
 */
import { t } from '../i18n/index.js';
import { startOAuthConnect } from '../services/oauth-connect.service.js';
import { apiGet, apiPost } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { escapeAttr } from './contact-settings-phone.js';
import type { ContactSettingsState } from './contact-settings-types.js';

const log = createLogger('ContactSettingsGmail');

const STATUS_PATH = '/auth/google/gmail-send/status';
const DISCONNECT_PATH = '/auth/google/gmail-send/disconnect';

interface GmailSendStatusResponse {
  connected?: boolean;
  email?: string | null;
  unavailable?: boolean;
}

export async function loadGmailSendStatus(state: ContactSettingsState): Promise<void> {
  const res = await apiGet<GmailSendStatusResponse>(STATUS_PATH).catch(() => null);
  if (!res?.ok || !res.data || res.data.unavailable) {
    state.gmailSend = { available: false, connected: false, email: null };
    return;
  }
  state.gmailSend = {
    available: true,
    connected: Boolean(res.data.connected),
    email: typeof res.data.email === 'string' && res.data.email ? res.data.email : null,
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
          `Connected as ${g.email}. Ferni only sends an email after you confirm it.`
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
      log.info('Gmail send-as-user disconnected');
    } else {
      state.error = t('contactSettings.errorSave', "Couldn't disconnect Gmail. Try again?");
    }
    onRender();
  });
}
