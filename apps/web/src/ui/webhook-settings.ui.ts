/**
 * Webhook Settings UI — IFTTT, Zapier, Home Assistant, and Siri Shortcuts.
 *
 * Thin facade orchestrating webhook & Siri token settings and delegating
 * API requests, DOM helpers, tab views, and verbatim styles to
 * ./webhook-settings/.
 *
 * @module webhook-settings.ui
 */

import { t } from '../i18n/index.js';
import { toast } from './whisper.ui.js';
import {
  createSiriTokenRequest,
  createWebhookRequest,
  deleteSiriTokenRequest,
  deleteWebhookRequest,
  fetchWebhookSettingsData,
  testWebhookRequest,
  toggleWebhookRequest,
} from './webhook-settings/api.js';
import { createElement, createSvgIcon, ICON_PATHS } from './webhook-settings/dom-helpers.js';
import { getWebhookCardStyles } from './webhook-settings/styles-cards.js';
import { getWebhookShellStyles } from './webhook-settings/styles-shell.js';
import type {
  SiriToken,
  WebhookConfig,
  WebhookCssTokens,
  WebhookSettingsCallbacks,
  WebhookViewHandlers,
} from './webhook-settings/types.js';
import { renderSiriTab, renderWebhooksTab } from './webhook-settings/views.js';

const WEBHOOK_CSS_TOKENS: WebhookCssTokens = {
  newTokenBg: `rgba(52, 199, 89, 0.1)`,
  fsLg: '1.25rem',
  fsBase: '1rem',
  fsSm: '0.875rem',
  fsXs: '0.8125rem',
  fs2xs: '0.75rem',
};

class WebhookSettingsUI {
  private panel: HTMLElement | null = null;
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private callbacks: WebhookSettingsCallbacks = {};
  private webhooks: WebhookConfig[] = [];
  private siriTokens: SiriToken[] = [];
  private activeTab: 'webhooks' | 'siri' = 'webhooks';
  private isLoading = false;
  private newTokenValue: string | null = null;

  initialize(): void {
    if (this.panel) return;
    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: WebhookSettingsCallbacks): void {
    this.callbacks = callbacks;
  }

  async show(options?: { tab?: 'webhooks' | 'siri' }): Promise<void> {
    this.initialize();
    if (!this.panel) return;
    this.activeTab = options?.tab ?? 'webhooks';
    await this.fetchData();
    this.renderContent();
    this.panel.classList.add('webhook-settings--visible');
    this.isVisible = true;
  }

  hide(): void {
    if (!this.panel) return;
    this.panel.classList.remove('webhook-settings--visible');
    this.isVisible = false;
    this.newTokenValue = null;
    this.callbacks.onClose?.();
  }

  private async fetchData(): Promise<void> {
    this.isLoading = true;
    const result = await fetchWebhookSettingsData();
    if (result.webhooks) this.webhooks = result.webhooks;
    if (result.siriTokens) this.siriTokens = result.siriTokens;
    this.isLoading = false;
  }

  private createPanel(): void {
    this.panel = createElement('div', { className: 'webhook-settings' });
    const content = createElement('div', { className: 'webhook-settings__content' });
    this.panel.appendChild(content);

    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.hide();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) this.hide();
    });

    document.body.appendChild(this.panel);
  }

  private getViewHandlers(): WebhookViewHandlers {
    return {
      onAddWebhook: () => this.showAddWebhookForm(),
      onToggleWebhook: (id, enabled) => { void this.toggleWebhook(id, enabled); },
      onTestWebhook: (id) => { void testWebhookRequest(id); },
      onDeleteWebhook: (id) => { void this.deleteWebhook(id); },
      onCreateToken: () => { void this.createSiriToken(); },
      onCopyToken: (token) => {
        void navigator.clipboard.writeText(token).then(() => {
          toast.success(t('toasts.tokenCopied'));
        });
      },
      onDeleteToken: (id) => { void this.deleteSiriToken(id); },
    };
  }

  private renderContent(): void {
    const content = this.panel?.querySelector('.webhook-settings__content');
    if (!content) return;
    content.textContent = '';

    const header = createElement('div', { className: 'webhook-settings__header' });
    const title = createElement('h2', { className: 'webhook-settings__title' }, [t('webhookSettings.title')]);
    const closeBtn = createElement('button', { className: 'webhook-settings__close', 'aria-label': t('common.close') });
    closeBtn.appendChild(createSvgIcon(ICON_PATHS.close));
    closeBtn.addEventListener('click', () => this.hide());
    header.appendChild(title);
    header.appendChild(closeBtn);
    content.appendChild(header);

    const tabs = createElement('div', { className: 'webhook-settings__tabs' });
    const webhooksTab = createElement('button', {
      className: `webhook-settings__tab ${this.activeTab === 'webhooks' ? 'active' : ''}`,
      'data-tab': 'webhooks',
    });
    webhooksTab.append(createSvgIcon(ICON_PATHS.link), createElement('span', {}, [t('webhookSettings.tabs.webhooks')]));
    webhooksTab.addEventListener('click', () => {
      this.activeTab = 'webhooks';
      this.renderContent();
    });

    const siriTab = createElement('button', {
      className: `webhook-settings__tab ${this.activeTab === 'siri' ? 'active' : ''}`,
      'data-tab': 'siri',
    });
    siriTab.appendChild(createSvgIcon(ICON_PATHS.key));
    siriTab.appendChild(createElement('span', {}, [t('webhookSettings.tabs.siriTokens')]));
    siriTab.addEventListener('click', () => {
      this.activeTab = 'siri';
      this.renderContent();
    });

    tabs.appendChild(webhooksTab);
    tabs.appendChild(siriTab);
    content.appendChild(tabs);

    const body = createElement('div', { className: 'webhook-settings__body' });
    const handlers = this.getViewHandlers();
    if (this.activeTab === 'webhooks') {
      renderWebhooksTab(body, this.isLoading, this.webhooks, handlers);
    } else {
      renderSiriTab(body, this.isLoading, this.siriTokens, this.newTokenValue, handlers);
    }
    content.appendChild(body);
  }

  private showAddWebhookForm(): void {
    const name = prompt(t('webhookSettings.prompt.name'));
    if (!name) return;
    const url = prompt(t('webhookSettings.prompt.url'));
    if (!url) return;
    const triggers = prompt(t('webhookSettings.prompt.triggers'));
    if (!triggers) return;

    void this.createWebhook({
      name,
      url,
      voiceTriggers: triggers.split(',').map((item) => item.trim()),
      method: 'POST',
    });
  }

  private async createWebhook(data: { name: string; url: string; voiceTriggers: string[]; method: 'POST' | 'GET' | 'PUT' }): Promise<void> {
    const created = await createWebhookRequest(data);
    if (created) {
      this.webhooks.push(created);
      this.callbacks.onWebhookCreated?.(created);
      this.renderContent();
    }
  }

  private async toggleWebhook(webhookId: string, enabled: boolean): Promise<void> {
    if (await toggleWebhookRequest(webhookId, enabled)) {
      const webhook = this.webhooks.find((w) => w.id === webhookId);
      if (webhook) webhook.enabled = enabled;
    }
  }

  private async deleteWebhook(webhookId: string): Promise<void> {
    if (await deleteWebhookRequest(webhookId)) {
      this.webhooks = this.webhooks.filter((w) => w.id !== webhookId);
      this.callbacks.onWebhookDeleted?.(webhookId);
      this.renderContent();
    }
  }

  private async createSiriToken(): Promise<void> {
    const name = prompt(t('webhookSettings.prompt.tokenName'));
    if (!name) return;
    const token = await createSiriTokenRequest(name);
    if (token) {
      this.newTokenValue = token;
      await this.fetchData();
      this.renderContent();
    }
  }

  private async deleteSiriToken(tokenId: string): Promise<void> {
    if (await deleteSiriTokenRequest(tokenId)) {
      this.siriTokens = this.siriTokens.filter((tok) => tok.id !== tokenId);
      this.renderContent();
    }
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.textContent =
      getWebhookShellStyles(WEBHOOK_CSS_TOKENS) + getWebhookCardStyles(WEBHOOK_CSS_TOKENS);
    document.head.appendChild(this.styleElement);
  }
}

export const webhookSettingsUI = new WebhookSettingsUI();

export function showWebhookSettings(options?: { tab?: 'webhooks' | 'siri' }): void {
  void webhookSettingsUI.show(options);
}

export function hideWebhookSettings(): void {
  webhookSettingsUI.hide();
}

export function setWebhookSettingsCallbacks(callbacks: WebhookSettingsCallbacks): void {
  webhookSettingsUI.setCallbacks(callbacks);
}
