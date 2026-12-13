/**
 * Row builders and CSS rules for the interactive after-call remembered-facts list.
 *
 * Kept separate from `after-call-facts.ts` so every module stays focused and
 * well within the file and function size limits.
 *
 * @module ui/after-call/after-call-fact-rows
 */

import { t } from '../../i18n/index.js';
import {
  cleanCorrection,
  formatRememberedSentence,
  MAX_CORRECTION_CHARS,
  splitDetail,
  type RememberedCallItem,
} from './call-remembered.js';

export function createFactElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface FactRowHandlers {
  isBusy: boolean;
  onEdit: () => void;
  onForget: () => void;
}

export function buildFactRow(item: RememberedCallItem, handlers: FactRowHandlers): HTMLLIElement {
  const row = createFactElement('li', 'after-call-fact');
  row.dataset.factId = item.id;
  const sentence = formatRememberedSentence(item);

  row.appendChild(createFactElement('p', 'after-call-fact-text', sentence));

  const actions = createFactElement('div', 'after-call-fact-actions');
  const editBtn = createFactElement(
    'button',
    'after-call-fact-btn after-call-fact-edit',
    t('afterCall.notQuite', 'Not quite')
  );
  editBtn.type = 'button';
  editBtn.disabled = handlers.isBusy;
  editBtn.setAttribute('aria-label', t('afterCall.notQuiteLabel', { item: sentence }));
  editBtn.addEventListener('click', handlers.onEdit);

  const forgetBtn = createFactElement(
    'button',
    'after-call-fact-btn after-call-fact-forget',
    t('memoryView.forget', 'Forget')
  );
  forgetBtn.type = 'button';
  forgetBtn.disabled = handlers.isBusy;
  forgetBtn.setAttribute('aria-label', t('afterCall.forgetLabel', { item: sentence }));
  forgetBtn.addEventListener('click', handlers.onForget);

  actions.append(editBtn, forgetBtn);
  row.appendChild(actions);
  return row;
}

export interface EditorRowHandlers {
  draft: string;
  isBusy: boolean;
  onDraftChange: (value: string) => void;
  onCancel: () => void;
  onSave: (value: string) => void;
}

export function buildEditorRow(
  item: RememberedCallItem,
  handlers: EditorRowHandlers
): HTMLLIElement {
  const row = createFactElement('li', 'after-call-fact after-call-fact--editing');
  row.dataset.factId = item.id;

  const form = createFactElement('form', 'after-call-edit-form');
  const { key } = splitDetail(item.detail);
  const inputId = `after-call-edit-${item.id}`;

  if (key) {
    const label = createFactElement(
      'label',
      'after-call-edit-key',
      key.charAt(0).toUpperCase() + key.slice(1)
    );
    label.htmlFor = inputId;
    form.appendChild(label);
  }

  const input = createFactElement('input', 'after-call-edit-input');
  input.id = inputId;
  input.type = 'text';
  input.value = handlers.draft;
  input.maxLength = MAX_CORRECTION_CHARS;
  input.placeholder = t('memoryView.correctLabel', "What's right?");
  input.setAttribute('aria-label', t('memoryView.correctLabel', "What's right?"));
  input.disabled = handlers.isBusy;

  const saveBtn = createFactElement(
    'button',
    'after-call-fact-btn after-call-fact-save',
    t('common.save', 'Save')
  );
  saveBtn.type = 'submit';
  saveBtn.disabled = handlers.isBusy || cleanCorrection(handlers.draft) === null;

  const cancelBtn = createFactElement(
    'button',
    'after-call-fact-btn after-call-fact-cancel',
    t('common.cancel', 'Cancel')
  );
  cancelBtn.type = 'button';
  cancelBtn.disabled = handlers.isBusy;

  input.addEventListener('input', () => {
    if (input.value.length > MAX_CORRECTION_CHARS) {
      input.value = input.value.slice(0, MAX_CORRECTION_CHARS);
    }
    handlers.onDraftChange(input.value);
    saveBtn.disabled = handlers.isBusy || cleanCorrection(input.value) === null;
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      handlers.onCancel();
    }
  });

  cancelBtn.addEventListener('click', handlers.onCancel);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    handlers.onSave(input.value);
  });

  const actions = createFactElement('div', 'after-call-fact-actions');
  actions.append(saveBtn, cancelBtn);
  form.append(input, actions);
  row.appendChild(form);
  return row;
}

export function getAfterCallFactsCss(cardClass: string): string {
  return `
    .${cardClass} ul.after-call-facts {
      list-style: none;
      padding-left: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-sm);
    }
    .${cardClass} .after-call-fact {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .${cardClass} .after-call-fact-text {
      color: var(--color-text-primary);
    }
    .${cardClass} .after-call-fact-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--space-sm);
    }
    .${cardClass} .after-call-fact-btn {
      min-height: 44px;
      padding: var(--space-xs) var(--space-sm);
      background: transparent;
      border: 1px solid transparent;
      border-radius: var(--radius-md);
      font-size: var(--text-xs);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-secondary);
      text-decoration: underline;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    .${cardClass} .after-call-fact-save {
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      text-decoration: none;
      padding: var(--space-xs) var(--space-md);
      border-radius: var(--radius-full);
    }
    .${cardClass} .after-call-fact-btn:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .${cardClass} .after-call-edit-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs);
    }
    .${cardClass} .after-call-edit-key {
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
    }
    .${cardClass} .after-call-edit-input {
      box-sizing: border-box;
      width: 100%;
      min-height: 44px;
      padding: var(--space-xs) var(--space-sm);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md);
      background: var(--color-bg-primary);
      color: var(--color-text-primary);
      font-size: var(--text-base);
    }
    .${cardClass} .after-call-problem,
    .${cardClass} .after-call-status {
      margin-top: var(--space-xs);
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
    }
  `;
}
