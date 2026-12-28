/**
 * Home Return Cue & retrospective panel cross-links tests.
 *
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFetchHubData, mockGetAuthState, mockApiGet } = vi.hoisted(() => ({
  mockFetchHubData: vi.fn(),
  mockGetAuthState: vi.fn<() => { uid?: string } | null>(() => ({ uid: 'u-123' })),
  mockApiGet: vi.fn(),
}));

vi.mock('../../src/ui/ferni-hub-data.js', () => ({
  fetchHubData: mockFetchHubData,
}));
vi.mock('../../src/services/firebase-auth.service.js', () => ({
  getAuthState: mockGetAuthState,
}));
vi.mock('../../src/utils/api.js', () => ({
  apiGet: mockApiGet,
  apiPost: vi.fn(async () => ({ ok: true, status: 200 })),
}));

import { initI18n } from '../../src/i18n/index.js';
import { appState } from '../../src/state/app.state.js';
import {
  destroyHomeReturnCue,
  HOME_RETURN_CUE_DISMISSED_KEY,
  initHomeReturnCue,
  pickHomeReturnCueCopy,
  refreshHomeReturnCue,
} from '../../src/ui/home-return-cue.ui.js';

function emptyHubLoad() {
  return {
    state: 'empty' as const,
    data: {
      backgroundResults: [],
      openThreads: [],
      trackedItems: [],
      reminders: [],
      lastUpdated: new Date().toISOString(),
    },
  };
}

describe('Home Return Cue', () => {
  beforeEach(async () => {
    await initI18n();
    sessionStorage.clear();
    localStorage.clear();
    appState.set('connection', 'disconnected');
    mockGetAuthState.mockReturnValue({ uid: 'u-123' });
    mockFetchHubData.mockReset();
    mockApiGet.mockReset();
    document.body.innerHTML =
      '<div class="home-shell"><div class="controls-row"></div><div class="engagement-triggers"></div></div>';
  });

  afterEach(() => {
    destroyHomeReturnCue();
    sessionStorage.clear();
    localStorage.clear();
    appState.set('connection', 'disconnected');
    document.body.innerHTML = '';
  });

  it('chooses the highest-priority real open item copy', () => {
    expect(
      pickHomeReturnCueCopy({ backgroundResults: 0, openPromises: 0, reminders: 0, openThreads: 0 })
    ).toBeNull();
    expect(
      pickHomeReturnCueCopy({ backgroundResults: 1, openPromises: 2, reminders: 1, openThreads: 1 })
    ).toEqual({ summary: 'Ferni finished something for you', cta: 'Take a look' });
    expect(
      pickHomeReturnCueCopy({ backgroundResults: 0, openPromises: 2, reminders: 1, openThreads: 1 })
    ).toEqual({ summary: 'You have 2 open promises', cta: 'Open Your Day' });
    expect(
      pickHomeReturnCueCopy({ backgroundResults: 0, openPromises: 0, reminders: 1, openThreads: 2 })
    ).toEqual({ summary: 'You have 1 active reminder', cta: 'Open Your Day' });
    expect(
      pickHomeReturnCueCopy({ backgroundResults: 0, openPromises: 0, reminders: 0, openThreads: 3 })
    ).toEqual({ summary: 'You have 3 open conversations', cta: 'Open Your Day' });
  });

  it('does not fetch or render when signed out', async () => {
    mockGetAuthState.mockReturnValue(null);
    initHomeReturnCue({ onOpenYourDay: vi.fn() });
    await refreshHomeReturnCue();

    expect(mockFetchHubData).not.toHaveBeenCalled();
    expect(document.querySelector('.home-return-cue')).toBeNull();
  });

  it('does not render any focusable element when there are no open items', async () => {
    mockFetchHubData.mockResolvedValue(emptyHubLoad());
    initHomeReturnCue({ onOpenYourDay: vi.fn() });
    await vi.waitFor(() => expect(mockFetchHubData).toHaveBeenCalled());

    expect(document.querySelector('.home-return-cue')).toBeNull();
  });

  it('renders a calm pill for open promises, opens Your Day on click, and remembers session dismissal', async () => {
    const onOpenYourDay = vi.fn();
    mockFetchHubData.mockResolvedValue({
      state: 'ready',
      data: {
        backgroundResults: [],
        openThreads: [],
        reminders: [],
        trackedItems: [
          { id: 'c1', type: 'intention', description: 'Call Mom', status: 'active' },
          { id: 'c2', type: 'intention', description: 'Send invoice', status: 'active' },
        ],
        lastUpdated: new Date().toISOString(),
      },
    });

    initHomeReturnCue({ onOpenYourDay });
    await vi.waitFor(() => expect(document.querySelector('.home-return-cue')).not.toBeNull());

    const pill = document.querySelector('.home-return-cue')!;
    expect(pill.textContent).toContain('You have 2 open promises');
    expect(pill.textContent).toContain('Open Your Day');

    pill.querySelector<HTMLButtonElement>('.home-return-cue__action')!.click();
    expect(onOpenYourDay).toHaveBeenCalledTimes(1);

    pill.querySelector<HTMLButtonElement>('.home-return-cue__dismiss')!.click();
    expect(document.querySelector('.home-return-cue')).toBeNull();
    expect(sessionStorage.getItem(HOME_RETURN_CUE_DISMISSED_KEY)).toBe('1');

    // Subsequent refreshes respect session dismissal and never re-insert the element.
    await refreshHomeReturnCue();
    expect(document.querySelector('.home-return-cue')).toBeNull();
  });

  it('removes the cue from the DOM while connected so no hidden control stays focusable', async () => {
    mockFetchHubData.mockResolvedValue({
      state: 'ready',
      data: {
        backgroundResults: [
          {
            id: 'r1',
            type: 'research',
            summary: 'Found flights',
            status: 'success',
            priority: 'normal',
            capturedAt: new Date().toISOString(),
            initiatedBy: 'peter',
          },
        ],
        openThreads: [],
        trackedItems: [],
        reminders: [],
        lastUpdated: new Date().toISOString(),
      },
    });

    initHomeReturnCue({ onOpenYourDay: vi.fn() });
    await vi.waitFor(() => expect(document.querySelector('.home-return-cue')).not.toBeNull());

    appState.set('connection', 'connected');
    expect(document.querySelector('.home-return-cue')).toBeNull();
  });
});
