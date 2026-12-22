/**
 * Webhook Settings Tab Views & Cards
 *
 * DOM builders for the Webhooks tab, webhook cards, Siri Tokens tab, and
 * token cards.
 *
 * @module webhook-settings/views
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { createElement, createSvgIcon, ICON_PATHS } from './dom-helpers.js';
import type { SiriToken, WebhookConfig, WebhookViewHandlers } from './types.js';

export function renderWebhooksTab(
  container: HTMLElement,
  isLoading: boolean,
  webhooks: WebhookConfig[],
  handlers: WebhookViewHandlers
): void {
  if (isLoading) {
    container.appendChild(createElement('div', { className: 'webhook-settings__loading' }, [t('common.loading')]));
    return;
  }

  // Section header
  const sectionHeader = createElement('div', { className: 'webhook-settings__section-header' });
  sectionHeader.appendChild(createElement('h3', {}, [t('webhookSettings.yourWebhooks')]));

  const addBtn = createElement('button', { className: 'webhook-settings__add-btn' });
  addBtn.appendChild(createSvgIcon(ICON_PATHS.plus));
  addBtn.appendChild(createElement('span', {}, [t('accessibility.add')]));
  addBtn.addEventListener('click', () => handlers.onAddWebhook());
  sectionHeader.appendChild(addBtn);

  const section = createElement('div', { className: 'webhook-settings__section' });
  section.appendChild(sectionHeader);

  // Webhooks list
  const list = createElement('div', { className: 'webhook-settings__list' });

  if (webhooks.length === 0) {
    list.appendChild(createElement('div', { className: 'webhook-settings__empty' },
      [t('webhookSettings.noWebhooks')]));
  } else {
    for (const webhook of webhooks) {
      list.appendChild(createWebhookCard(webhook, handlers));
    }
  }

  section.appendChild(list);
  container.appendChild(section);

  // Help section
  const help = createElement('div', { className: 'webhook-settings__help' });
  help.appendChild(createElement('h4', {}, [t('webhookSettings.howToTitle')]));
  help.appendChild(createElement('p', {},
    [t('webhookSettings.howToBody')]));
  container.appendChild(help);
}

function createWebhookCard(webhook: WebhookConfig, handlers: WebhookViewHandlers): HTMLElement {
  const card = createElement('div', {
    className: `webhook-card ${webhook.enabled ? '' : 'webhook-card--disabled'}`,
    'data-webhook-id': webhook.id,
  });

  // Header
  const header = createElement('div', { className: 'webhook-card__header' });

  const icon = createElement('div', { className: 'webhook-card__icon' });
  icon.appendChild(createSvgIcon(ICON_PATHS.zap));
  header.appendChild(icon);

  const info = createElement('div', { className: 'webhook-card__info' });
  const nameSpan = createElement('span', { className: 'webhook-card__name' });
  nameSpan.textContent = webhook.name;
  info.appendChild(nameSpan);

  const triggersSpan = createElement('span', { className: 'webhook-card__triggers' });
  triggersSpan.textContent = t('webhookSettings.sayTriggers', { triggers: webhook.voiceTriggers.slice(0, 2).join(', ') });
  info.appendChild(triggersSpan);
  header.appendChild(info);

  // Toggle
  const toggle = createElement('label', { className: 'webhook-card__toggle' });
  const checkbox = createElement('input', { type: 'checkbox' });
  checkbox.checked = webhook.enabled;
  checkbox.addEventListener('change', () => { handlers.onToggleWebhook(webhook.id, checkbox.checked); });
  toggle.appendChild(checkbox);
  toggle.appendChild(createElement('span', { className: 'webhook-card__toggle-slider' }));
  header.appendChild(toggle);

  card.appendChild(header);

  // Footer
  const footer = createElement('div', { className: 'webhook-card__footer' });

  const stats = webhook.successCount + webhook.failureCount;
  const successRate = stats > 0 ? Math.round((webhook.successCount / stats) * 100) : 0;
  const statsSpan = createElement('span', { className: 'webhook-card__stats' });
  statsSpan.textContent = tp('webhookSettings.runs', stats, { rate: successRate });
  footer.appendChild(statsSpan);

  const actions = createElement('div', { className: 'webhook-card__actions' });

  const testBtn = createElement('button', { className: 'webhook-card__btn', title: t('webhookSettings.test') });
  testBtn.appendChild(createSvgIcon(ICON_PATHS.play));
  testBtn.addEventListener('click', () => { handlers.onTestWebhook(webhook.id); });
  actions.appendChild(testBtn);

  const editBtn = createElement('button', { className: 'webhook-card__btn', title: t('common.edit') });
  editBtn.appendChild(createSvgIcon(ICON_PATHS.edit));
  actions.appendChild(editBtn);

  const deleteBtn = createElement('button', { className: 'webhook-card__btn webhook-card__btn--danger', title: t('common.delete') });
  deleteBtn.appendChild(createSvgIcon(ICON_PATHS.trash));
  deleteBtn.addEventListener('click', () => { handlers.onDeleteWebhook(webhook.id); });
  actions.appendChild(deleteBtn);

  footer.appendChild(actions);
  card.appendChild(footer);

  return card;
}

export function renderSiriTab(
  container: HTMLElement,
  isLoading: boolean,
  siriTokens: SiriToken[],
  newTokenValue: string | null,
  handlers: WebhookViewHandlers
): void {
  if (isLoading) {
    container.appendChild(createElement('div', { className: 'webhook-settings__loading' }, [t('common.loading')]));
    return;
  }

  // Section header
  const sectionHeader = createElement('div', { className: 'webhook-settings__section-header' });
  sectionHeader.appendChild(createElement('h3', {}, [t('webhookSettings.tabs.siriTokens')]));

  const addBtn = createElement('button', { className: 'webhook-settings__add-btn' });
  addBtn.appendChild(createSvgIcon(ICON_PATHS.plus));
  addBtn.appendChild(createElement('span', {}, [t('webhookSettings.createToken')]));
  addBtn.addEventListener('click', () => handlers.onCreateToken());
  sectionHeader.appendChild(addBtn);

  const section = createElement('div', { className: 'webhook-settings__section' });
  section.appendChild(sectionHeader);

  // New token display
  if (newTokenValue) {
    const newTokenSection = createElement('div', { className: 'webhook-settings__new-token' });
    newTokenSection.appendChild(createElement('p', {}, [t('webhookSettings.newTokenNotice')]));

    const tokenDisplay = createElement('div', { className: 'webhook-settings__token-display' });
    const codeEl = createElement('code');
    codeEl.textContent = newTokenValue;
    tokenDisplay.appendChild(codeEl);

    const copyBtn = createElement('button', { className: 'webhook-settings__copy-btn' });
    copyBtn.appendChild(createSvgIcon(ICON_PATHS.copy));
    copyBtn.addEventListener('click', () => { handlers.onCopyToken(newTokenValue); });
    tokenDisplay.appendChild(copyBtn);

    newTokenSection.appendChild(tokenDisplay);
    section.appendChild(newTokenSection);
  }

  // Tokens list
  const list = createElement('div', { className: 'webhook-settings__list' });

  if (siriTokens.length === 0) {
    list.appendChild(createElement('div', { className: 'webhook-settings__empty' },
      [t('webhookSettings.noTokens')]));
  } else {
    for (const token of siriTokens) {
      list.appendChild(createTokenCard(token, handlers));
    }
  }

  section.appendChild(list);
  container.appendChild(section);

  // Help section
  const help = createElement('div', { className: 'webhook-settings__help' });
  help.appendChild(createElement('h4', {}, [t('webhookSettings.siriHelpTitle')]));
  help.appendChild(createElement('p', {},
    [t('webhookSettings.siriHelpBody')]));
  container.appendChild(help);
}

function createTokenCard(token: SiriToken, handlers: WebhookViewHandlers): HTMLElement {
  const card = createElement('div', { className: 'token-card', 'data-token-id': token.id });

  // Header
  const header = createElement('div', { className: 'token-card__header' });

  const icon = createElement('div', { className: 'token-card__icon' });
  icon.appendChild(createSvgIcon(ICON_PATHS.key));
  header.appendChild(icon);

  const info = createElement('div', { className: 'token-card__info' });
  const nameSpan = createElement('span', { className: 'token-card__name' });
  nameSpan.textContent = token.name;
  info.appendChild(nameSpan);

  const previewSpan = createElement('span', { className: 'token-card__preview' });
  previewSpan.textContent = token.tokenPreview;
  info.appendChild(previewSpan);
  header.appendChild(info);

  card.appendChild(header);

  // Footer
  const footer = createElement('div', { className: 'token-card__footer' });

  const statsSpan = createElement('span', { className: 'token-card__stats' });
  statsSpan.textContent = tp('webhookSettings.tokenUses', token.usageCount);
  footer.appendChild(statsSpan);

  const deleteBtn = createElement('button', { className: 'token-card__btn token-card__btn--danger', title: t('common.delete') });
  deleteBtn.appendChild(createSvgIcon(ICON_PATHS.trash));
  deleteBtn.addEventListener('click', () => handlers.onDeleteToken(token.id));
  footer.appendChild(deleteBtn);

  card.appendChild(footer);

  return card;
}
