/**
 * API load and save flows for Contact Settings UI.
 *
 * @module ui/contact-settings/api-handlers
 */

import { t } from '../../i18n/index.js';
import { getUserTimezone } from '../../services/timezone.service.js';
import { apiGet, apiPost } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { formatPhone } from '../../utils/phone.js';
import { applyGmailSendStatus, type GmailSendPayload } from '../contact-settings-gmail.js';
import {
  afterPhoneCleared,
  field,
  loadPhoneAndChannels,
  planPhoneSave,
  sendCode,
} from '../contact-settings-phone.js';
import { loadQuietHours, saveQuietHours } from '../contact-settings-quiet.js';
import type { ContactSettingsState } from '../contact-settings-types.js';
import { formatHour } from './time-helpers.js';

const log = createLogger('ContactSettingsUI');

export async function loadContactSettingsInfo(
  getState: () => ContactSettingsState,
  render: () => void
): Promise<void> {
  const opened = getState();
  opened.isLoading = true;
  opened.error = undefined; // a failed earlier open must not linger

  try {
    // Load contact info from where Save (and the voice agent) store it. It read
    // /api/outreach/context, which never returns contact details, so the form was always blank.
    const response = await apiGet<{
      success?: boolean;
      contactInfo?: {
        phone?: string;
        email?: string;
        preferredName?: string;
        timezone?: string;
        verifiedPhone?: string | null;
      } | null;
      gmailSend?: GmailSendPayload | null;
    }>('/api/user/contact');
    if (!response.ok) throw new Error(response.error || `HTTP ${response.status}`);
    applyGmailSendStatus(opened, response.data?.gmailSend);
    const saved = response.data?.contactInfo;
    if (saved) {
      getState().contactInfo = {
        phone: saved.phone ?? saved.verifiedPhone ?? undefined,
        email: saved.email,
        preferredName: saved.preferredName,
        phoneVerified:
          !!saved.verifiedPhone && saved.verifiedPhone === (saved.phone ?? saved.verifiedPhone),
        timezone: saved.timezone,
      };
    }
    await Promise.all([loadPhoneAndChannels(opened), loadQuietHours(opened)]);
  } catch (error) {
    opened.quiet = 'failed';
    log.error({ error }, 'Failed to load contact info');
    getState().error = t(
      'contactSettings.errorLoad',
      "Couldn't load your contact details. Try again?"
    );
    getState().contactInfo.timezone = getUserTimezone();
  } finally {
    opened.isLoading = false;
    if (getState() === opened) render(); // not after a close
  }
}

export async function saveContactSettings(
  getState: () => ContactSettingsState,
  render: () => void
): Promise<void> {
  const state = getState();
  state.error = undefined;
  state.success = undefined;
  // Read from state, not the DOM: render() rebuilds the inputs.
  const { invalid, e164, verified, needsCode, clearPhone } = planPhoneSave(state);
  state.phoneInvalid = invalid;
  const email = field(state, 'email').trim();
  const clearEmail = !email && state.drafts.email !== undefined && !!state.contactInfo.email;
  const preferredName = field(state, 'preferredName').trim();
  state.isSaving = !invalid;
  render();
  if (invalid) return;

  try {
    // Save contact info
    const personalResponse = await apiPost<{ error?: string; phoneChannelsOff?: boolean }>(
      '/api/user/contact',
      {
        ...(verified && e164 && { phone: e164 }),
        ...(clearPhone && { clearPhone: true }),
        ...(clearEmail && { clearEmail: true }),
        email,
        preferredName,
        timezone: state.contactInfo.timezone || getUserTimezone(),
      }
    );

    if (!personalResponse.ok) {
      log.error(
        { status: personalResponse.status, error: personalResponse.error },
        'Failed to save contact info'
      );
      throw new Error(personalResponse.error || 'Failed to save contact info');
    }

    const quiet = await saveQuietHours(state); // only a window that loaded and changed here

    state.contactInfo = {
      ...state.contactInfo,
      ...(clearPhone && { phone: '', phoneVerified: false }),
      email,
      preferredName,
    };
    state.drafts = { phone: state.drafts.phone };
    if (needsCode && e164) {
      // A new number is stored only once its code checks out, so don't claim it's saved.
      state.isSaving = false;
      if (await sendCode(state, render, e164)) {
        state.success = t(
          'contactSettings.savedCodeSent',
          'Almost there! I texted a code to {phone}. Pop it in below and I can reach you there.',
          { phone: formatPhone(e164) }
        );
      }
      return;
    }
    const { quietHoursStart = '', quietHoursEnd = '' } = state.contactInfo;
    state.success =
      quiet === 'saved'
        ? t(
            'contactSettings.successWithQuiet',
            `Saved! I'll stay quiet ${formatHour(parseInt(quietHoursStart))} - ${formatHour(parseInt(quietHoursEnd))}.`
          )
        : t('contactSettings.success', "Saved! I'll use this to stay in touch.");
    if (quiet === 'failed') {
      state.error = t(
        'contactSettings.quietNotSaved',
        'Saved your details, but not your quiet hours. Try again?'
      );
    }
    // Clearing the phone turned texts and calls off server-side: say so.
    state.success =
      afterPhoneCleared(state, clearPhone && personalResponse.data?.phoneChannelsOff) ??
      state.success;
    log.info({ quiet, quietHoursStart, quietHoursEnd }, 'Contact info and preferences saved');
  } catch (error) {
    state.error = t('contactSettings.errorSave', "Couldn't save that. Try again?");
    log.error({ error }, 'Failed to save contact info');
  } finally {
    state.isSaving = false;
    render();
  }
}
