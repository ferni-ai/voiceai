/**
 * Webhook Settings API Operations
 *
 * Backend CRUD and testing calls for webhooks and Siri Shortcuts tokens.
 *
 * @module webhook-settings/api
 */

import { apiDelete, apiGet, apiPost, apiPut } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { t } from '../../i18n/index.js';
import { toast } from '../whisper.ui.js';
import type { SiriToken, WebhookConfig } from './types.js';

const log = createLogger('WebhookSettings');

export async function fetchWebhookSettingsData(): Promise<{
  webhooks?: WebhookConfig[];
  siriTokens?: SiriToken[];
}> {
  try {
    const [webhooksRes, tokensRes] = await Promise.all([
      apiGet<{ webhooks: WebhookConfig[] }>('/api/webhooks'),
      apiGet<{ tokens: SiriToken[] }>('/api/webhooks/siri-tokens'),
    ]);
    return {
      webhooks: webhooksRes.ok && webhooksRes.data ? webhooksRes.data.webhooks : undefined,
      siriTokens: tokensRes.ok && tokensRes.data ? tokensRes.data.tokens : undefined,
    };
  } catch (error) {
    if (import.meta.env?.DEV) log.debug('Failed to fetch webhook data:', error);
    return {};
  }
}

export async function createWebhookRequest(data: {
  name: string;
  url: string;
  voiceTriggers: string[];
  method: 'POST' | 'GET' | 'PUT';
}): Promise<WebhookConfig | null> {
  try {
    const res = await apiPost<WebhookConfig>('/api/webhooks', data);
    if (res.ok && res.data) {
      toast.success(t('toasts.webhookCreated'));
      return res.data;
    }
    toast.error(res.error || t('webhookSettings.errors.createWebhook'));
    return null;
  } catch {
    toast.error(t('webhookSettings.errors.createWebhook'));
    return null;
  }
}

export async function toggleWebhookRequest(webhookId: string, enabled: boolean): Promise<boolean> {
  try {
    const res = await apiPut(`/api/webhooks/${webhookId}`, { enabled });
    if (res.ok) {
      toast.success(enabled ? t('webhookSettings.enabled') : t('webhookSettings.disabled'));
      return true;
    }
    return false;
  } catch {
    toast.error(t('webhookSettings.errors.updateWebhook'));
    return false;
  }
}

export async function testWebhookRequest(webhookId: string): Promise<void> {
  toast.info(t('toasts.testing'));
  try {
    const res = await apiPost<{ success: boolean; error?: string }>(`/api/webhooks/${webhookId}/test`, {});
    if (res.ok && res.data?.success) {
      toast.success(t('toasts.webhookWorks'));
    } else {
      toast.error(res.data?.error || t('webhookSettings.errors.testFailed'));
    }
  } catch {
    toast.error(t('webhookSettings.errors.testWebhook'));
  }
}

export async function deleteWebhookRequest(webhookId: string): Promise<boolean> {
  if (!confirm(t('webhookSettings.confirmDeleteWebhook'))) return false;
  try {
    const res = await apiDelete(`/api/webhooks/${webhookId}`);
    if (res.ok) {
      toast.success(t('toasts.webhookDeleted'));
      return true;
    }
    return false;
  } catch {
    toast.error(t('webhookSettings.errors.deleteWebhook'));
    return false;
  }
}

export async function createSiriTokenRequest(name: string): Promise<string | null> {
  try {
    const res = await apiPost<{ id: string; name: string; token: string }>('/api/webhooks/siri-tokens', {
      name,
      scopes: ['trigger_webhook'],
    });
    if (res.ok && res.data) {
      toast.success(t('toasts.tokenCreated'));
      return res.data.token;
    }
    toast.error(res.error || t('webhookSettings.errors.createToken'));
    return null;
  } catch {
    toast.error(t('webhookSettings.errors.createToken'));
    return null;
  }
}

export async function deleteSiriTokenRequest(tokenId: string): Promise<boolean> {
  if (!confirm(t('webhookSettings.confirmDeleteToken'))) return false;
  try {
    const res = await apiDelete(`/api/webhooks/siri-tokens/${tokenId}`);
    if (res.ok) {
      toast.success(t('toasts.tokenDeleted'));
      return true;
    }
    return false;
  } catch {
    toast.error(t('webhookSettings.errors.deleteToken'));
    return false;
  }
}
