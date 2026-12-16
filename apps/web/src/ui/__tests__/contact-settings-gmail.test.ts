import { describe, expect, it, vi } from 'vitest';

const apiGetMock = vi.fn();
const apiPostMock = vi.fn();
const startOAuthConnectMock = vi.fn();

vi.mock('../../utils/api.js', () => ({
  apiGet: (...args: unknown[]) => apiGetMock(...args),
  apiPost: (...args: unknown[]) => apiPostMock(...args),
}));

vi.mock('../../services/oauth-connect.service.js', () => ({
  startOAuthConnect: (...args: unknown[]) => startOAuthConnectMock(...args),
}));

vi.mock('../../i18n/index.js', () => ({
  t: (_key: string, fallback?: string) => fallback ?? _key,
}));

vi.mock('../../utils/logger.js', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() }),
}));

import { gmailSendHtml, loadGmailSendStatus } from '../contact-settings-gmail.js';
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
  it('hides the Gmail section when the server reports 503 unavailable', async () => {
    apiGetMock.mockResolvedValueOnce({ ok: false, status: 503, data: { unavailable: true } });
    const state = makeState();
    await loadGmailSendStatus(state);
    expect(state.gmailSend).toEqual({ available: false, connected: false, email: null });
    expect(gmailSendHtml(state)).toBe('');
  });

  it('renders Connect Gmail button when enabled and not yet connected', async () => {
    apiGetMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { connected: false, email: null },
    });
    const state = makeState();
    await loadGmailSendStatus(state);
    const html = gmailSendHtml(state);
    expect(html).toContain('gmail-send-connect-btn');
    expect(html).toContain('Connect Gmail');
  });

  it('renders connected email and Disconnect button when connected', async () => {
    apiGetMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { connected: true, email: 'seth@example.com' },
    });
    const state = makeState();
    await loadGmailSendStatus(state);
    const html = gmailSendHtml(state);
    expect(html).toContain('gmail-send-disconnect-btn');
    expect(html).toContain('seth@example.com');
  });
});
