/**
 * Conversation Memory Modal Creation & Events
 *
 * Constructs the modal DOM element and binds close, tab navigation,
 * debounced search, and Escape key listeners.
 *
 * @module conversation-memory/modal-events
 */

import { debounce } from './api.js';
import { buildMemoryModalHtml } from './render-shell.js';

export interface MemoryModalHandlers {
  onClose: () => void;
  onSwitchTab: (tabName: string) => void;
  onSearch: (query: string) => void;
}

export function createMemoryModalElement(handlers: MemoryModalHandlers): HTMLElement {
  const modal = document.createElement('div');
  modal.className = 'memory-modal-overlay';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-labelledby', 'memory-title');
  modal.setAttribute('aria-describedby', 'memory-subtitle');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = buildMemoryModalHtml();

  modal.querySelector('.memory-modal-backdrop')?.addEventListener('click', handlers.onClose);
  modal.querySelector('.memory-modal__close')?.addEventListener('click', handlers.onClose);
  modal.querySelector('[data-action="close"]')?.addEventListener('click', handlers.onClose);

  modal.querySelectorAll('.memory-tab').forEach((tab) => {
    tab.addEventListener('click', (e) => {
      const tabName = (e.currentTarget as HTMLElement).dataset.tab;
      if (tabName) handlers.onSwitchTab(tabName);
    });

    tab.addEventListener('keydown', (e) => {
      const key = (e as KeyboardEvent).key;
      const tabs = Array.from(modal.querySelectorAll('.memory-tab'));
      const currentIndex = tabs.indexOf(e.currentTarget as Element);

      if (key === 'ArrowRight' || key === 'ArrowLeft') {
        e.preventDefault();
        const nextIndex =
          key === 'ArrowRight'
            ? (currentIndex + 1) % tabs.length
            : (currentIndex - 1 + tabs.length) % tabs.length;
        (tabs[nextIndex] as HTMLElement).focus();
        (tabs[nextIndex] as HTMLElement).click();
      }
    });
  });

  const handleSearch = debounce((value: string) => {
    handlers.onSearch(value.toLowerCase());
  }, 200);

  modal.querySelector('#memory-search-input')?.addEventListener('input', (e) => {
    handleSearch((e.target as HTMLInputElement).value);
  });

  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') handlers.onClose();
  });

  document.body.appendChild(modal);
  return modal;
}
