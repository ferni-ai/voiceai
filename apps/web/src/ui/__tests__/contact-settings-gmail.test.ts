import { describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/api.js', () => ({
  apiPost: vi.fn(),
}));

vi.mock('../../services/oauth-connect.service.js', () => ({
  startOAuthConnect: vi.fn(),
}));

vi.mock('../../i18n/index.js', () => ({
  t: (key: string, second?: string | Record<string, string | number>, third?: string): string => {
    const raw = typeof second === 'string' ? second : (third ?? key);
    if (second && typeof second === 'object') {
      return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(second[k] ?? ''));
    }
    return raw;
  },
}));

vi.mock('../../utils/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import { applyGmailSendStatus, gmailSendHtml } from '../contact-settings-gmail.js';
import type { ContactSettingsState } from '../contact-settings-types.js';

function makeState(): ContactSettingsState {
  return {
    isOpen: true,
    isLoading: false,
    isSaving: false,
    isVerifying: false,
    verificationCode: '',
    pendingPhone: '',
    contactInfo: {},
    drafts: {},
    phoneInvalid: false,
    channels: [],
  };
}

describe('contact-settings-gmail', () => {
  it('hides the Gmail section when unavailable or omitted', () => {
    const state = makeState();
    applyGmailSendStatus(state, { available: false, connected: false, email: null });
    expect(state.gmailSend).toEqual({ available: false, connected: false, email: null });
    expect(gmailSendHtml(state)).toBe('');
  });

  it('renders Connect Gmail button when enabled and not yet connected', () => {
    const state = makeState();
    applyGmailSendStatus(state, { available: true, connected: false, email: null });
    const html = gmailSendHtml(state);
    expect(html).toContain('gmail-send-connect-btn');
    expect(html).toContain('Connect Gmail');
  });

  it('renders connected email and Disconnect button when connected', () => {
    const state = makeState();
    applyGmailSendStatus(state, { available: true, connected: true, email: 'seth@example.com' });
    const html = gmailSendHtml(state);
    expect(html).toContain('gmail-send-disconnect-btn');
    expect(html).toContain('seth@example.com');
  });
});
