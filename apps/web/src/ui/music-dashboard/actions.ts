/**
 * Music Dashboard Actions, DOM Setup & Event Bindings
 *
 * Data fetching, Apple MusicKit connection, modal panel creation,
 * section stagger animation, and interactive event bindings.
 *
 * @module music-dashboard/actions
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { asModalDialog } from '../../utils/accessibility.js';
import { apiGet, apiPost } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';
import { toast } from '../whisper.ui.js';
import type {
  MusicDashboardUICallbacks,
  MusicInsights,
  MusicKitType,
  MusicalYouProfile,
} from './types.js';

const log = createLogger('MusicDashboard');

// FIX BUG: Track all setTimeout calls for proper cleanup
const { trackedTimeout } = createTimeoutTracker();

interface DashboardFetchResult {
  insightsResult: { success?: boolean; insights?: MusicInsights };
  profileData?: MusicalYouProfile | null;
}

export async function fetchDashboardData(): Promise<DashboardFetchResult> {
  // Get userId from localStorage (consistent with other dashboards)
  const userId = localStorage.getItem('ferni_user_id') || 'dev-user';

  // Fetch both the legacy insights and new Musical You profile in parallel
  const [insightsResponse, profileResponse] = await Promise.all([
    apiGet<{ success?: boolean; insights?: MusicInsights }>(
      `/api/games/insights?userId=${encodeURIComponent(userId)}`
    ),
    apiGet<{ success?: boolean; profile?: MusicalYouProfile }>(
      `/api/musical/profile?userId=${encodeURIComponent(userId)}`
    ).catch(() => null),
  ]);

  const insightsResult =
    insightsResponse.ok && insightsResponse.data ? insightsResponse.data : { success: false };

  const hasProfile = profileResponse?.ok && profileResponse.data?.success;
  return hasProfile
    ? { insightsResult, profileData: profileResponse.data?.profile ?? null }
    : { insightsResult };
}

export async function connectAppleMusicAccount(onConnected: () => void): Promise<void> {
  try {
    // First, get the developer token from our server
    const tokenResponse = await apiGet<{ success?: boolean; developerToken?: string }>(
      '/api/musical/apple/token'
    );
    const tokenResult =
      tokenResponse.ok && tokenResponse.data ? tokenResponse.data : { success: false };

    if (!tokenResult.success || !tokenResult.developerToken) {
      log.warn('Apple Music not configured on server');
      toast.info(t('musicDashboard.appleMusic.notAvailable'));
      return;
    }

    // Check if MusicKit is available (loaded via script tag)
    if (typeof window !== 'undefined' && 'MusicKit' in window) {
      const MusicKit = (window as unknown as { MusicKit: MusicKitType }).MusicKit;

      // Configure MusicKit
      await MusicKit.configure({
        developerToken: tokenResult.developerToken,
        app: {
          name: 'Ferni',
          build: '1.0.0',
        },
      });

      // Get instance and authorize
      const music = MusicKit.getInstance();
      const userToken = await music.authorize();

      // Send user token to our server to sync library
      const userId = localStorage.getItem('ferni_user_id') || 'dev-user';
      const connectResponse = await apiPost<{ success?: boolean; error?: string }>(
        '/api/musical/apple/connect',
        { userId, userToken }
      );

      const connectResult =
        connectResponse.ok && connectResponse.data ? connectResponse.data : { success: false };

      if (connectResult.success) {
        toast.success(t('musicDashboard.appleMusic.connected'));
        onConnected();
      } else {
        throw new Error(connectResult.error || 'Failed to connect');
      }
    } else {
      // MusicKit not loaded - show message
      toast.info(t('musicDashboard.appleMusic.requirement'));
    }
  } catch (error) {
    log.error('Failed to connect Apple Music', error);
    toast.error(t('musicDashboard.appleMusic.connectFailed'));
  }
}

export function createDashboardPanelDom(
  isVisible: () => boolean,
  onHide: () => void
): { panel: HTMLElement; wrapper: HTMLElement } {
  const panel = document.createElement('div');
  panel.className = 'music-dashboard';
  asModalDialog(panel, { label: t('accessibility.musicalYouDashboard') }, isVisible, onHide);

  const backdrop = document.createElement('div');
  backdrop.className = 'music-dashboard__backdrop';
  backdrop.addEventListener('click', onHide);
  panel.appendChild(backdrop);

  const wrapper = document.createElement('div');
  wrapper.className = 'music-dashboard__card';
  panel.appendChild(wrapper);

  document.body.appendChild(panel);
  return { panel, wrapper };
}

export function animateDashboardSections(wrapper: HTMLElement | null): void {
  // Stagger animate sections
  const sections = wrapper?.querySelectorAll('.music-dashboard__section');
  sections?.forEach((section, i) => {
    const el = section as HTMLElement;
    el.style.opacity = '0';
    el.style.transform = 'translateY(20px)';

    trackedTimeout(
      () => {
        el.style.transition = `opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, transform ${DURATION.SLOW}ms ${EASING.STANDARD}`;
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
      },
      100 + i * 80
    );
  });
}

export function bindMusicSourceEvents(
  wrapper: HTMLElement | null,
  onConnectApple: () => void
): void {
  wrapper
    ?.querySelector('[data-action="connect-apple-music"]')
    ?.addEventListener('click', onConnectApple);
}

export function bindFeatureEvents(
  wrapper: HTMLElement | null,
  handlers: {
    onHide: () => void;
    onConnectApple: () => void;
    callbacks: MusicDashboardUICallbacks;
  }
): void {
  // Daily challenge button
  wrapper?.querySelector('.music-dashboard__challenge-btn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement;
    const challengeId = btn.dataset.challengeId;
    if (challengeId) {
      handlers.callbacks.onStartChallenge?.(challengeId);
      handlers.onHide();
    }
  });

  // Leaderboard button
  wrapper?.querySelector('.music-dashboard__leaderboard-btn')?.addEventListener('click', () => {
    handlers.callbacks.onViewLeaderboard?.();
  });

  // Share buttons
  wrapper?.querySelectorAll('.music-dashboard__share-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const cardType = (e.currentTarget as HTMLElement).dataset.cardType;
      if (cardType) {
        handlers.callbacks.onShareCard?.(cardType);
      }
    });
  });

  // Music source connect buttons
  bindMusicSourceEvents(wrapper, handlers.onConnectApple);
}
