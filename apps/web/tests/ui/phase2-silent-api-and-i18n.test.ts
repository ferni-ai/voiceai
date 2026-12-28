import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiGetMock, apiPostMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
  apiPostMock: vi.fn(),
}));

vi.mock('../../src/utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/api.js')>();
  return {
    ...actual,
    apiGet: apiGetMock,
    apiPost: apiPostMock,
  };
});

import {
  bindCalendarActionListeners,
  postProviderAction,
  saveNotificationPreference,
} from '../../src/ui/calendar-settings/provider-actions.js';
import VideoSettingsUI from '../../src/ui/video-settings.ui.js';
import CalendarSelectionUI from '../../src/ui/calendar-selection.ui.js';
import {
  disposeCommandPalette,
  initCommandPalette,
  open as openCommandPalette,
} from '../../src/ui/command-palette.ui.js';
import { toast } from '../../src/ui/whisper.ui.js';
import { setLocale } from '../../src/i18n/index.js';

describe('Phase 2 silent API mutation guards & localized command palette', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    apiGetMock.mockReset();
    apiPostMock.mockReset();
  });

  afterEach(async () => {
    await setLocale('en-US', { reload: false });
    disposeCommandPalette();
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('postProviderAction throws on { ok: false } instead of faking success', async () => {
    apiPostMock.mockResolvedValueOnce({ ok: false, status: 502, error: 'Upstream sync failed' });
    await expect(postProviderAction('google', 'sync')).rejects.toThrow('Upstream sync failed');

    apiPostMock.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
    await expect(postProviderAction('google', 'sync')).resolves.toBeUndefined();
  });

  it('saveNotificationPreference returns false on { ok: false } and reverts checkbox + shows toast on change', async () => {
    apiPostMock.mockResolvedValueOnce({ ok: false, status: 500, error: 'DB unavailable' });
    expect(await saveNotificationPreference('dailyDigest', true)).toBe(false);

    apiPostMock.mockResolvedValueOnce({ ok: true, status: 200, data: {} });
    expect(await saveNotificationPreference('dailyDigest', true)).toBe(true);

    const toastErr = vi.spyOn(toast, 'error').mockImplementation(() => '');
    apiGetMock.mockResolvedValueOnce({ ok: false, status: 404 });
    apiPostMock.mockResolvedValueOnce({ ok: false, status: 503, error: 'Save failed' });

    const wrapper = document.createElement('div');
    wrapper.innerHTML =
      '<label class="calendar-settings__toggle"><input type="checkbox" data-setting="dailyDigest" /></label>';
    const noop = async () => {};
    bindCalendarActionListeners(wrapper, {
      onConnectGoogle: noop,
      onDisconnectGoogle: noop,
      onSyncGoogle: noop,
      onConnectApple: () => {},
      onDisconnectApple: noop,
      onSyncApple: noop,
      onConnectOutlook: noop,
      onDisconnectOutlook: noop,
      onSyncOutlook: noop,
      onSelectCalendar: () => {},
      onShowConflicts: () => {},
    });

    const checkbox = wrapper.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));

    await vi.waitFor(() => expect(toastErr).toHaveBeenCalled());
    expect(checkbox.checked).toBe(false);
  });

  it('VideoSettingsUI skips onVideoToggle callback when /api/video/enable returns { ok: false }', async () => {
    const onVideoToggle = vi.fn();
    apiGetMock.mockResolvedValue({
      ok: true,
      status: 200,
      data: { isVideoEnabled: false, isScreenSharing: false, mode: 'off', videoQuality: 'medium' },
    });
    apiPostMock.mockResolvedValueOnce({ ok: false, status: 503, error: 'Video unavailable' });

    const ui = new VideoSettingsUI({ onVideoToggle });
    const internal = ui as unknown as {
      wrapper: HTMLElement | null;
      state: { isVideoEnabled: boolean; isScreenSharing: boolean };
      bindControls: () => void;
    };
    internal.wrapper = document.createElement('div');
    internal.wrapper.innerHTML = '<button data-action="toggle-video">Toggle</button>';
    internal.state = { isVideoEnabled: false, isScreenSharing: false };
    internal.bindControls();

    internal.wrapper.querySelector<HTMLButtonElement>('[data-action="toggle-video"]')!.click();
    await vi.waitFor(() => expect(apiPostMock).toHaveBeenCalledWith('/api/video/enable', {}));
    expect(onVideoToggle).not.toHaveBeenCalled();
    ui.destroy();
  });

  it('CalendarSelectionUI keeps dialog open and re-enables save button when save API returns { ok: false }', async () => {
    apiPostMock.mockResolvedValueOnce({ ok: false, status: 500, error: 'Save failed' });
    const ui = new CalendarSelectionUI();
    const internal = ui as unknown as {
      wrapper: HTMLElement | null;
      currentProvider: 'google';
      hide: () => void;
      saveSelection: () => Promise<void>;
    };
    const hideSpy = vi.spyOn(internal, 'hide');
    internal.currentProvider = 'google';
    internal.wrapper = document.createElement('div');
    internal.wrapper.innerHTML =
      '<input type="checkbox" name="calendar" value="primary" checked /><button data-action="save">Save</button>';

    await internal.saveSelection();

    expect(hideSpy).not.toHaveBeenCalled();
    expect(
      internal.wrapper.querySelector<HTMLButtonElement>('[data-action="save"]')!.disabled
    ).toBe(false);
    ui.destroy();
  });

  it('CommandPalette renders localized empty state for commandPalette.noMatches across locales', async () => {
    await setLocale('de', { reload: false });
    initCommandPalette({ commands: [] });
    openCommandPalette();
    const input = document.querySelector<HTMLInputElement>('.command-palette__input');
    expect(input).not.toBeNull();
    input!.value = 'zzzz-no-command-exists';
    input!.dispatchEvent(new Event('input'));

    const empty = document.querySelector('.command-palette__empty');
    expect(empty?.textContent).toBe('Noch keine Treffer');
  });
});
