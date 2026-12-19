/**
 * Webhook Settings Types
 *
 * Shared data models, callback contracts, and CSS token interfaces for the
 * Webhook Settings & Siri Shortcuts UI.
 *
 * @module webhook-settings/types
 */

export interface WebhookConfig {
  id: string;
  name: string;
  url: string;
  method: 'GET' | 'POST' | 'PUT';
  voiceTriggers: string[];
  platform?: string;
  cooldownSeconds?: number;
  enabled: boolean;
  successCount: number;
  failureCount: number;
  lastTriggeredAt?: string;
}

export interface SiriToken {
  id: string;
  name: string;
  tokenPreview: string;
  scopes: string[];
  enabled: boolean;
  usageCount: number;
  lastUsedAt?: string;
}

export interface WebhookSettingsCallbacks {
  onClose?: () => void;
  onWebhookCreated?: (webhook: WebhookConfig) => void;
  onWebhookDeleted?: (webhookId: string) => void;
}

export interface WebhookCssTokens {
  newTokenBg: string;
  fsLg: string;
  fsBase: string;
  fsSm: string;
  fsXs: string;
  fs2xs: string;
}

export interface WebhookViewHandlers {
  onAddWebhook: () => void;
  onToggleWebhook: (webhookId: string, enabled: boolean) => void;
  onTestWebhook: (webhookId: string) => void;
  onDeleteWebhook: (webhookId: string) => void;
  onCreateToken: () => void;
  onCopyToken: (token: string) => void;
  onDeleteToken: (tokenId: string) => void;
}
