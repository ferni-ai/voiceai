/**
 * Dev Panel Subscription Gating & Whitelist Controls
 */

import { appState } from '../../../state/app.state.js';
import { log } from '../state.js';

const SUBSCRIPTION_BYPASS_KEY = 'ferni_subscription_bypass';
const SUBSCRIPTION_ENABLED_KEY = 'ferni_subscription_enabled';
const SUBSCRIPTION_WHITELIST_KEY = 'ferni_subscription_whitelist';

export function getSubscriptionBypass(): boolean {
  return localStorage.getItem(SUBSCRIPTION_BYPASS_KEY) === 'true';
}

export function setSubscriptionBypass(bypass: boolean): void {
  localStorage.setItem(SUBSCRIPTION_BYPASS_KEY, String(bypass));
  log.info({ bypass }, 'Subscription bypass updated');
  updateSubscriptionStatusDisplay();
}

export function getSubscriptionEnabled(): boolean {
  const stored = localStorage.getItem(SUBSCRIPTION_ENABLED_KEY);
  return stored === null ? true : stored === 'true';
}

export function setSubscriptionEnabled(enabled: boolean): void {
  localStorage.setItem(SUBSCRIPTION_ENABLED_KEY, String(enabled));
  log.info({ enabled }, 'Subscription gating updated');
  updateSubscriptionStatusDisplay();
}

export function getWhitelistIds(): string[] {
  const stored = localStorage.getItem(SUBSCRIPTION_WHITELIST_KEY);
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function setWhitelistIds(ids: string[]): void {
  localStorage.setItem(SUBSCRIPTION_WHITELIST_KEY, JSON.stringify(ids));
  log.info({ count: ids.length }, 'Whitelist updated');
  updateSubscriptionStatusDisplay();
}

export function isUserWhitelisted(userId: string): boolean {
  return getWhitelistIds().includes(userId);
}

export function addToWhitelist(userId: string): void {
  const ids = getWhitelistIds();
  if (!ids.includes(userId)) {
    ids.push(userId);
    setWhitelistIds(ids);
  }
}

export function removeFromWhitelist(userId: string): void {
  const ids = getWhitelistIds().filter((id) => id !== userId);
  setWhitelistIds(ids);
}

export function clearWhitelist(): void {
  setWhitelistIds([]);
}

export function updateSubscriptionStatusDisplay(): void {
  const statusEl = document.getElementById('dev-sub-status-text');
  if (!statusEl) return;

  const bypass = getSubscriptionBypass();
  const enabled = getSubscriptionEnabled();
  const whitelist = getWhitelistIds();

  let status: string;
  if (bypass) {
    status = 'BYPASSED (Admin Mode)';
  } else if (!enabled) {
    status = 'Gating Disabled';
  } else if (whitelist.length > 0) {
    status = `Active (${whitelist.length} whitelisted)`;
  } else {
    status = 'Active';
  }

  statusEl.textContent = status;
}

/**
 * Check if subscription gating should be bypassed for the current user.
 * This is called from subscription.ui.ts to determine if limits apply.
 */
export function shouldBypassSubscription(userId?: string): boolean {
  if (getSubscriptionBypass()) return true;
  if (!getSubscriptionEnabled()) return true;
  if (userId && isUserWhitelisted(userId)) return true;
  return false;
}

if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).ferniSubscriptionBypass = shouldBypassSubscription;
}

export function saveWhitelistFromInput(): void {
  const input = document.getElementById('dev-whitelist-ids') as HTMLInputElement | null;
  if (!input) return;

  const ids = input.value
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id.length > 0);

  setWhitelistIds(ids);
  log.info({ ids }, 'Whitelist saved');
}

export function updateWhitelistInput(): void {
  const input = document.getElementById('dev-whitelist-ids') as HTMLInputElement | null;
  if (!input) return;
  input.value = getWhitelistIds().join(', ');
}

export function addCurrentUserToWhitelist(): void {
  const userId = appState.get('deviceId');
  if (userId) {
    addToWhitelist(userId);
    updateWhitelistInput();
    log.info({ userId }, 'Added current user to whitelist');
  } else {
    log.warn('No device ID available to whitelist');
  }
}

export function removeCurrentUserFromWhitelist(): void {
  const userId = appState.get('deviceId');
  if (userId) {
    removeFromWhitelist(userId);
    updateWhitelistInput();
    log.info({ userId }, 'Removed current user from whitelist');
  }
}

export function setupSubscriptionControlListeners(): void {
  const bypassToggle = document.getElementById(
    'dev-subscription-bypass'
  ) as HTMLInputElement | null;
  if (bypassToggle) {
    bypassToggle.addEventListener('change', () => {
      setSubscriptionBypass(bypassToggle.checked);
    });
  }

  const enabledToggle = document.getElementById(
    'dev-subscription-enabled'
  ) as HTMLInputElement | null;
  if (enabledToggle) {
    enabledToggle.addEventListener('change', () => {
      setSubscriptionEnabled(enabledToggle.checked);
    });
  }

  updateSubscriptionStatusDisplay();
}
