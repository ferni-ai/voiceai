/**
 * Settings Menu UI
 *
 * A comprehensive menu for accessing all app features.
 * Slides in from the right with smooth animations.
 */

import { setLocale, t, type SupportedLocale } from '../i18n/index.js';
import { createLogger } from '../utils/logger.js';
import {
  dispatchSettingsMenuAction,
  handleSettingsMenuToggle,
} from './settings-menu/actions.js';
import { ICONS } from './settings-menu/icons.js';
import {
  renderLanguageSelector,
  renderSettingsMenuMarkup,
} from './settings-menu/render-sections.js';
import {
  getExpandedSections,
  getPinnedItems,
  saveExpandedSections,
  savePinnedItems,
} from './settings-menu/storage.js';
import { getSettingsMenuStyles } from './settings-menu/styles.js';
import type { SettingsMenuItem, SettingsMenuUICallbacks } from './settings-menu/types.js';

export type { SettingsMenuItem, SettingsMenuUICallbacks };

const log = createLogger('SettingsMenu');

class SettingsMenuUI {
  private panel: HTMLElement | null = null;
  private trigger: HTMLElement | null = null;
  private callbacks: SettingsMenuUICallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private expandedSections: Set<string> = getExpandedSections();
  private pinnedItems: Set<string> = getPinnedItems();
  private languageExpanded = false;

  initialize(): void {
    if (this.panel && this.trigger) return;
    this.cleanupOrphanedElements();
    this.injectStyles();
    this.createTrigger();
    this.createPanel();
  }

  private cleanupOrphanedElements(): void {
    document.querySelectorAll('.settings-trigger').forEach((el) => el.remove());
    document.querySelectorAll('.settings-menu').forEach((el) => el.remove());
  }

  setCallbacks(callbacks: SettingsMenuUICallbacks): void {
    this.callbacks = callbacks;
  }

  show(): void {
    this.initialize();
    if (!this.panel) return;

    this.renderContent();
    this.panel.classList.add('settings-menu--visible');
    this.isVisible = true;
    this.trigger?.classList.add('settings-trigger--active');
  }

  hide(): void {
    if (!this.panel) return;

    this.panel.classList.remove('settings-menu--visible');
    this.isVisible = false;
    this.trigger?.classList.remove('settings-trigger--active');
    this.languageExpanded = false;
    this.callbacks.onClose?.();
  }

  toggle(): void {
    if (this.isVisible) {
      this.hide();
    } else {
      this.show();
    }
  }

  private addTapListener(
    element: Element | null,
    handler: (e: Event) => void,
    options?: { stopPropagation?: boolean }
  ): void {
    if (!element) return;

    const elementId = (element as HTMLElement).dataset?.action || element.className;
    log.info('Adding tap listener to element', { elementId });

    element.addEventListener('click', (e) => {
      log.info('Click event fired on element', {
        elementId,
        target: (e.target as HTMLElement)?.tagName,
      });
      handler(e);
    });

    element.addEventListener(
      'touchend',
      (e: Event) => {
        const touch = e as TouchEvent;
        if (touch.touches && touch.touches.length > 0) return;
        e.preventDefault();
        if (options?.stopPropagation) {
          e.stopPropagation();
        }
        handler(e);
      },
      { passive: false }
    );
  }

  private createTrigger(): void {
    this.trigger = document.createElement('button');
    this.trigger.className = 'settings-trigger';
    this.trigger.setAttribute('aria-label', t('accessibility.openSettings'));
    this.trigger.innerHTML = ICONS.menu;

    this.addTapListener(this.trigger, () => this.toggle());
    document.body.appendChild(this.trigger);
  }

  private createPanel(): void {
    this.panel = document.createElement('aside');
    this.panel.className = 'settings-menu';
    this.panel.setAttribute('role', 'navigation');
    this.panel.setAttribute('aria-label', t('menu.ariaLabel'));

    this.renderContent();

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isVisible) {
        this.hide();
      }
    });

    document.body.appendChild(this.panel);
  }

  private togglePinned(action: string): void {
    if (this.pinnedItems.has(action)) {
      this.pinnedItems.delete(action);
    } else {
      this.pinnedItems.add(action);
    }
    savePinnedItems(this.pinnedItems);
    this.renderContent();
  }

  private renderContent(): void {
    if (!this.panel) return;

    this.expandedSections = this.expandedSections || new Set(['connect', 'personalize']);
    this.panel.innerHTML = renderSettingsMenuMarkup(this.expandedSections, this.pinnedItems);

    this.addTapListener(this.panel.querySelector('.settings-menu__backdrop'), () => this.hide());
    this.addTapListener(this.panel.querySelector('.settings-menu__close'), () => this.hide());

    this.panel.querySelectorAll('.settings-menu__section-header').forEach((header) => {
      this.addTapListener(header, () => {
        const sectionId = (header as HTMLElement).dataset.section;
        if (sectionId) this.toggleSection(sectionId);
      });
    });

    log.info('Binding menu item handlers', {
      itemCount: this.panel.querySelectorAll('.settings-menu__item').length,
    });
    this.panel.querySelectorAll('.settings-menu__item').forEach((btn) => {
      this.addTapListener(btn, (e) => {
        const target = e.target as HTMLElement;
        if (target.closest('.settings-menu__unpin-btn')) return;

        const htmlBtn = btn as HTMLElement;
        const action = htmlBtn.dataset.action;
        log.info('Menu item clicked', { action });

        if (htmlBtn.dataset.toggle === 'true' && action) {
          handleSettingsMenuToggle(action, htmlBtn);
          return;
        }

        dispatchSettingsMenuAction(action, this.callbacks, () => this.hide());
      });

      btn.addEventListener('contextmenu', (e) => {
        const htmlBtn = btn as HTMLElement;
        const action = htmlBtn.dataset.action;
        if (htmlBtn.dataset.pinnable === 'true' && action) {
          e.preventDefault();
          this.togglePinned(action);
        }
      });
    });

    this.panel.querySelectorAll('.settings-menu__unpin-btn').forEach((btn) => {
      this.addTapListener(
        btn,
        (e) => {
          e.stopPropagation();
          const action = (btn as HTMLElement).dataset.unpin;
          if (action) this.togglePinned(action);
        },
        { stopPropagation: true }
      );
    });

    this.bindLanguageSelectorEvents();
  }

  private bindLanguageSelectorEvents(): void {
    if (!this.panel) return;

    const toggleBtn = this.panel.querySelector('[data-action="toggle-language"]');
    if (toggleBtn) {
      this.addTapListener(
        toggleBtn,
        (e) => {
          e.stopPropagation();
          this.languageExpanded = !this.languageExpanded;
          const selector = this.panel?.querySelector('.settings-menu__language-selector');
          if (selector) {
            selector.outerHTML = renderLanguageSelector(this.languageExpanded);
            this.bindLanguageSelectorEvents();
          }
        },
        { stopPropagation: true }
      );
    }

    if (this.languageExpanded) {
      this.panel.querySelectorAll('[data-action="set-language"]').forEach((btn) => {
        this.addTapListener(
          btn,
          async (e) => {
            e.stopPropagation();
            const locale = (btn as HTMLElement).dataset.locale as SupportedLocale;
            if (locale) {
              await setLocale(locale);
              this.languageExpanded = false;
              this.renderContent();
            }
          },
          { stopPropagation: true }
        );
      });
    }
  }

  private toggleSection(sectionId: string): void {
    if (!this.expandedSections) {
      this.expandedSections = getExpandedSections();
    }
    if (this.expandedSections.has(sectionId)) {
      this.expandedSections.delete(sectionId);
    } else {
      this.expandedSections.add(sectionId);
    }
    saveExpandedSections(this.expandedSections);
    this.renderContent();
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.textContent = getSettingsMenuStyles();
    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    this.hide();
    this.panel?.remove();
    this.trigger?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.trigger = null;
    this.styleElement = null;
  }
}

let instance: SettingsMenuUI | null = null;

export function getSettingsMenuUI(): SettingsMenuUI {
  if (!instance) {
    instance = new SettingsMenuUI();
  }
  return instance;
}

export function initSettingsMenuUI(callbacks: SettingsMenuUICallbacks): void {
  const ui = getSettingsMenuUI();
  ui.setCallbacks(callbacks);
  ui.initialize();
}

export function showSettingsMenu(): void {
  getSettingsMenuUI().show();
}

export function hideSettingsMenu(): void {
  getSettingsMenuUI().hide();
}

export default SettingsMenuUI;
