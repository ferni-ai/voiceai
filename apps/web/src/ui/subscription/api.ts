/**
 * Subscription API & Default Tier Definitions
 *
 * @module subscription/api
 */

import { t } from '../../i18n/index.js';
import { getFirebaseUid } from '../../services/firebase-auth.service.js';
import { recordPaywallFlag } from '../../services/paywall.service.js';
import { teamUnlockService } from '../../services/team-unlock.service.js';
import { appState } from '../../state/app.state.js';
import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import type { SubscriptionConfig, SubscriptionStatus, SubscriptionTier } from './types.js';

const log = createLogger('SubscriptionUI');

export async function fetchSubscriptionConfig(): Promise<SubscriptionConfig | null> {
  try {
    const response = await apiGet<SubscriptionConfig | null>('/subscription/config');
    if (response.ok && response.data) {
      recordPaywallFlag(response.data);
      log.debug('Subscription config loaded:', response.data);
      return response.data;
    }
  } catch (error) {
    log.warn('Could not load subscription config:', error);
  }
  return null;
}

/**
 * Check if subscription gating should be bypassed.
 * Checks the dev panel settings for bypass/whitelist.
 */
function shouldBypassSubscription(userId: string): boolean {
  // Check if bypass function is available from dev panel
  const bypassFn = (window as unknown as Record<string, unknown>).ferniSubscriptionBypass;
  if (typeof bypassFn === 'function') {
    return bypassFn(userId) as boolean;
  }
  return false;
}

export async function fetchSubscriptionStatus(): Promise<SubscriptionStatus | null> {
  const state = appState.getState();
  const deviceId = state.deviceId;
  if (!deviceId) return null;

  // Check for admin bypass
  if (shouldBypassSubscription(deviceId)) {
    log.info('Subscription bypass active - unlimited access');
    const bypassStatus: SubscriptionStatus = {
      tier: 'partner',
      tierName: 'Admin Bypass',
      status: 'active',
      usage: {
        conversationsRemaining: 999,
        canStartConversation: true,
        approachingLimit: false,
        atLimit: false,
      },
      canUpgrade: false,
    };

    // FIX: Sync tier to team unlock service for bypass users
    teamUnlockService.setTier('partner');

    return bypassStatus;
  }

  // Skip calling /subscription/status when not signed in (stops 401 log spam on anonymous loads)
  const signedInUid = state.firebaseUid || getFirebaseUid();
  if (!signedInUid) {
    log.debug('Skipping subscription status fetch while signed out');
    return null;
  }

  try {
    const response = await apiGet<SubscriptionStatus>(
      `/subscription/status?userId=${encodeURIComponent(deviceId)}`
    );
    if (response.ok && response.data) {
      const loadedStatus = response.data;
      recordPaywallFlag(response.data);
      log.debug('Subscription status loaded:', loadedStatus);

      // Keep team member unlocks in step with the subscription tier
      if (loadedStatus?.tier) {
        teamUnlockService.setTier(loadedStatus.tier);
      }

      return loadedStatus;
    }
  } catch (error) {
    log.warn('Could not load subscription status:', error);
  }
  return null;
}

export function getDefaultTiers(): SubscriptionTier[] {
  return [
    {
      id: 'free',
      name: t('subscriptionFeatures.community.name'),
      description: t('subscriptionFeatures.community.description'),
      price: t('subscriptionFeatures.community.price'),
      priceInSmallestUnit: 0,
      currency: 'USD',
      conversationsPerMonth: null, // Unlimited with Ferni!
      features: [
        t('subscriptionFeatures.community.features.unlimitedFerni'),
        t('subscriptionFeatures.community.features.heartToHearts'),
        t('subscriptionFeatures.community.features.fullMemory'),
        t('subscriptionFeatures.community.features.customization'),
      ],
    },
    {
      id: 'friend',
      name: t('subscriptionFeatures.friend.name'),
      description: t('subscriptionFeatures.friend.description'),
      price: '$10',
      priceInSmallestUnit: 1000,
      currency: 'USD',
      conversationsPerMonth: null,
      features: [
        t('subscriptionFeatures.friend.features.unlimitedTime'),
        t('subscriptionFeatures.friend.features.meetTeam'),
        t('subscriptionFeatures.friend.features.foundersWall'),
        t('subscriptionFeatures.friend.features.voteOnFeatures'),
      ],
      popular: true,
    },
    {
      id: 'partner',
      name: t('subscriptionFeatures.partner.name'),
      description: t('subscriptionFeatures.partner.description'),
      price: '$20',
      priceInSmallestUnit: 2000,
      currency: 'USD',
      conversationsPerMonth: null,
      features: [
        t('subscriptionFeatures.partner.features.everythingInFriend'),
        t('subscriptionFeatures.partner.features.fullTeam'),
        t('subscriptionFeatures.partner.features.earlyAccess'),
        t('subscriptionFeatures.partner.features.directLine'),
        t('subscriptionFeatures.partner.features.familySharing'),
      ],
    },
  ];
}
