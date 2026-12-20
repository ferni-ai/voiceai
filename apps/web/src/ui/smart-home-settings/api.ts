/**
 * Smart Home Settings API & Connection Operations
 *
 * @module smart-home-settings/api
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { apiDelete, apiGet, apiPost } from '../../utils/api.js';
import { startEcobeeLinkPoll } from '../ecobee-link-poll.js';
import { toast } from '../whisper.ui.js';
import { getUserId } from './dom.js';
import type { IntegrationStatus, SmartHomeCallbacks } from './types.js';

export function checkSonosOAuthReturn(): 'success' | 'error' | null {
  const params = new URLSearchParams(window.location.search);
  const smartHomeStatus = params.get('smart_home');
  const integration = params.get('integration');

  if (integration === 'sonos') {
    const newUrl = new URL(window.location.href);
    newUrl.searchParams.delete('smart_home');
    newUrl.searchParams.delete('integration');
    newUrl.searchParams.delete('reason');
    window.history.replaceState({}, '', newUrl);

    return smartHomeStatus === 'success' ? 'success' : 'error';
  }
  return null;
}

export function consumeOAuthSuccessCallback(callbacks: SmartHomeCallbacks): void {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get('smart_home') !== 'success') return;

  const integration = urlParams.get('integration');
  toast.success(t('toasts.integrationNowConnected', { integration: integration ?? '' }));
  callbacks.onConnected?.(integration || '');
  const url = new URL(window.location.href);
  url.searchParams.delete('smart_home');
  url.searchParams.delete('integration');
  window.history.replaceState({}, '', url.toString());
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus> {
  const userId = getUserId();
  const fastTimeout = { timeout: 8000 };

  const [ecobeeRes, hueRes, lifxRes, sonosRes] = await Promise.all([
    apiGet<IntegrationStatus['ecobee']>(`/api/ecobee/status`, { userId }, fastTimeout).catch(
      () => ({ ok: false, data: null })
    ),
    apiGet<IntegrationStatus['hue']>(`/api/smart-home/hue/status`, { userId }, fastTimeout).catch(
      () => ({ ok: false, data: null })
    ),
    apiGet<IntegrationStatus['lifx']>(`/api/smart-home/lifx/status`, { userId }, fastTimeout).catch(
      () => ({ ok: false, data: null })
    ),
    apiGet<IntegrationStatus['sonos']>(
      `/api/smart-home/sonos/status`,
      { userId },
      fastTimeout
    ).catch(() => ({ ok: false, data: null })),
  ]);

  return {
    ecobee: ecobeeRes.ok && ecobeeRes.data ? ecobeeRes.data : { connected: false },
    hue: hueRes.ok && hueRes.data ? hueRes.data : { connected: false },
    lifx: lifxRes.ok && lifxRes.data ? lifxRes.data : { connected: false },
    sonos: sonosRes.ok && sonosRes.data ? sonosRes.data : { connected: false },
  };
}

export async function startEcobeeConnection(opts: {
  onConnected: () => void;
  onExpired: () => void;
  onWaiting: () => void;
  onFailed: () => void;
}): Promise<void> {
  try {
    const userId = getUserId();
    const response = await apiPost<{ pin: string; expiresIn: number }>('/api/ecobee/link/start', {
      userId,
    });

    if (!response.ok || !response.data?.pin) {
      throw new Error(response.error || 'Failed to get PIN');
    }

    toast.info(t('toasts.yourPin', { pin: response.data.pin }));
    window.open('https://www.ecobee.com/consumerportal/index.html#/my-apps/add/new', '_blank');

    startEcobeeLinkPoll({
      userId,
      onConnected: () => {
        toast.success(t('toasts.ecobeeConnected'));
        opts.onConnected();
      },
      onExpired: () => {
        toast.warning(t('vibe.pinExpiredRetry'));
        opts.onExpired();
      },
    });

    opts.onWaiting();
  } catch {
    toast.error(t('smarthome.ecobeeSetup.connectFailed'));
    opts.onFailed();
  }
}

export async function pairHueBridgeRequest(
  bridgeIp: string,
  opts: { onConnected: () => void; onRetry: () => void }
): Promise<void> {
  try {
    const response = await fetch(`http://${bridgeIp}/api`, {
      method: 'POST',
      body: JSON.stringify({ devicetype: 'ferni#smart-home' }),
    });

    if (!response.ok) {
      throw new Error('Failed to communicate with bridge');
    }

    const result = (await response.json()) as Array<{
      success?: { username: string };
      error?: { description: string };
    }>;

    if (result[0]?.success?.username) {
      const hueUsername = result[0].success.username;
      const userId = getUserId();
      const saved = await apiPost('/api/smart-home/hue/save', {
        userId,
        bridgeIp,
        username: hueUsername,
      });
      if (!saved.ok) throw new Error(saved.error ?? 'Failed to save Hue bridge');
      toast.success(t('toasts.hueConnected'));
      opts.onConnected();
    } else if (result[0]?.error) {
      if (result[0].error.description.includes('link button')) {
        toast.warning(t('toasts.pressLinkButton'));
      } else {
        toast.error(result[0].error.description);
      }
      opts.onRetry();
    }
  } catch {
    toast.error(t('smarthome.hueSetup.pairFailed'));
    opts.onRetry();
  }
}

export async function connectLifxToken(
  token: string,
  opts: { onConnected: () => void; onFailed: () => void }
): Promise<void> {
  try {
    const testResponse = await fetch('https://api.lifx.com/v1/lights/all', {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!testResponse.ok) {
      throw new Error('Invalid token');
    }

    const lights = (await testResponse.json()) as Array<{ label: string }>;
    const userId = getUserId();
    const saved = await apiPost('/api/smart-home/lifx/save', { userId, token });
    if (!saved.ok) throw new Error(saved.error ?? 'Failed to save LIFX token');
    toast.success(tp('smarthome.lightsFound', lights.length));
    opts.onConnected();
  } catch {
    toast.error(t('toasts.invalidTokenCheckAndTryAgain'));
    opts.onFailed();
  }
}

export async function startSonosOAuthFlow(): Promise<void> {
  const userId = getUserId();

  try {
    const response = await apiPost<{ authUrl: string }>('/api/smart-home/sonos/auth-url', {
      userId,
    });

    if (response.ok && response.data?.authUrl) {
      window.location.href = response.data.authUrl;
    } else {
      toast.error(t('toasts.couldNotStartSonos'));
    }
  } catch {
    toast.error(t('smarthome.sonosSetup.connectFailed'));
  }
}

export async function disconnectSmartHomeIntegration(
  integration: string,
  callbacks: SmartHomeCallbacks,
  onComplete: () => void
): Promise<void> {
  try {
    const userId = getUserId();
    const response =
      integration === 'ecobee'
        ? await apiDelete(`/api/ecobee/disconnect?userId=${userId}`)
        : await apiDelete(`/api/smart-home/${integration}/disconnect?userId=${userId}`);
    if (!response.ok) throw new Error(response.error ?? 'Disconnect failed');

    toast.success(t('toasts.disconnected'));
    callbacks.onDisconnected?.(integration);
    onComplete();
  } catch {
    toast.error(t('calendar.providers.disconnectError'));
    onComplete();
  }
}
