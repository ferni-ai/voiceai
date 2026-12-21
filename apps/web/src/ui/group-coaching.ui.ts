/**
 * Group Coaching UI
 *
 * Thin facade orchestrating group coaching session creation/joining and
 * delegating API actions, icons, view builders, and verbatim styles to
 * ./group-coaching/.
 *
 * @module group-coaching.ui
 */

import { t } from '../i18n/index.js';
import {
  createGroupSession,
  fetchGroupSessions,
  joinGroupSession,
  startGroupSession,
} from './group-coaching/actions.js';
import { getGroupCoachingDetailStyles } from './group-coaching/styles-detail.js';
import { getGroupCoachingLayoutStyles } from './group-coaching/styles-layout.js';
import type {
  GroupCoachingCallbacks,
  GroupCoachingCssTokens,
  GroupSession,
  GroupSessionType,
} from './group-coaching/types.js';
import {
  buildCreateHtml,
  buildErrorHtml,
  buildListHtml,
  buildLoadingHtml,
  buildSessionHtml,
} from './group-coaching/views.js';

const GROUP_COACHING_CSS_TOKENS: GroupCoachingCssTokens = {
  overlayBg: `rgba(44, 37, 32, 0.75)`,
  elevatedBg: 'var(--color-background-elevated, #fffdfb)',
  accentPrimary: 'var(--color-accent-primary, #2d5a3d)',
  accentSecondary: 'var(--color-accent-secondary, #3d7a52)',
  warningBg: 'var(--color-semantic-warning, #a67c35)',
  successBg: 'var(--color-semantic-success, #3d7a52)',
  midnightElevatedBg: 'var(--color-background-elevated, #352e28)',
  midnightTextPrimary: 'var(--color-text-primary, #faf6f0)',
  midnightBgSecondary: 'var(--color-background-secondary, #1e1a16)',
  backFontSize: '1.25rem',
  spinDuration: '0.8s',
  imp: '!important',
};

class GroupCoachingUI {
  private panel: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private callbacks: GroupCoachingCallbacks = {};
  private styleElement: HTMLStyleElement | null = null;
  private isVisible = false;
  private sessions: GroupSession[] = [];
  private view: 'list' | 'create' | 'session' = 'list';
  private activeSession: GroupSession | null = null;

  initialize(): void {
    if (this.panel) return;
    document.querySelectorAll('.group-coaching').forEach((el) => el.remove());
    this.injectStyles();
    this.createPanel();
  }

  setCallbacks(callbacks: GroupCoachingCallbacks): void {
    this.callbacks = callbacks;
  }

  async show(): Promise<void> {
    this.initialize();
    if (!this.panel || !this.wrapper) return;

    this.view = 'list';
    this.renderLoading();
    this.panel.classList.add('group-coaching--visible');
    this.isVisible = true;
    await this.loadSessions();
  }

  hide(): void {
    if (!this.panel) return;
    this.panel.classList.remove('group-coaching--visible');
    this.isVisible = false;
    this.callbacks.onClose?.();
  }

  toggle(): void {
    if (this.isVisible) this.hide();
    else void this.show();
  }

  private createPanel(): void {
    this.panel = document.createElement('div');
    this.panel.className = 'group-coaching';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', t('groupCoaching.title'));

    this.wrapper = document.createElement('div');
    this.wrapper.className = 'group-coaching__wrapper';
    this.panel.appendChild(this.wrapper);

    this.panel.addEventListener('click', (e) => {
      if (e.target === this.panel) this.hide();
    });

    document.body.appendChild(this.panel);
  }

  private async loadSessions(): Promise<void> {
    const result = await fetchGroupSessions();
    if (result.ok) {
      this.sessions = result.sessions;
      this.renderList();
    } else {
      this.renderError(result.error);
    }
  }

  private renderLoading(): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildLoadingHtml();
    this.bindCloseButton();
  }

  private renderList(): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildListHtml(this.sessions);
    this.bindCloseButton();
    this.bindListActions();
  }

  private renderCreate(): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildCreateHtml();
    this.bindCloseButton();
    this.bindCreateActions();
  }

  private renderSession(session: GroupSession, joinLink?: string): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildSessionHtml(session, joinLink);
    this.bindCloseButton();
    this.bindSessionActions();
  }

  private renderError(message: string): void {
    if (!this.wrapper) return;
    this.wrapper.innerHTML = buildErrorHtml(message);
    this.bindCloseButton();
    this.wrapper.querySelector('.group-coaching__retry')?.addEventListener('click', () => {
      this.renderLoading();
      void this.loadSessions();
    });
  }

  private bindCloseButton(): void {
    this.wrapper?.querySelector('.group-coaching__close')?.addEventListener('click', () => {
      this.hide();
    });
  }

  private bindListActions(): void {
    this.wrapper?.querySelector('[data-action="create"]')?.addEventListener('click', () => {
      this.view = 'create';
      this.renderCreate();
    });

    this.wrapper?.querySelector('[data-action="join-link"]')?.addEventListener('click', () => {
      const link = prompt(t('groupCoaching.promptJoinLink'));
      const sessionId = link?.split('/').pop();
      if (sessionId) void this.joinSession(sessionId);
    });

    this.wrapper?.querySelectorAll('.group-coaching__session-join').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sessionId = (btn as HTMLElement).dataset.sessionId;
        const session = sessionId ? this.sessions.find((s) => s.id === sessionId) : undefined;
        if (session && sessionId) {
          this.activeSession = session;
          this.view = 'session';
          this.renderSession(session, `${window.location.origin}/join/${sessionId}`);
        }
      });
    });
  }

  private bindCreateActions(): void {
    this.wrapper?.querySelector('[data-action="back"]')?.addEventListener('click', () => {
      this.view = 'list';
      this.renderList();
    });

    this.wrapper?.querySelectorAll('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const type = (btn as HTMLElement).dataset.type as GroupSessionType;
        void this.createSession(type);
      });
    });
  }

  private bindSessionActions(): void {
    this.wrapper?.querySelector('[data-action="back"]')?.addEventListener('click', () => {
      this.view = 'list';
      this.renderList();
    });

    this.wrapper?.querySelector('[data-action="copy"]')?.addEventListener('click', () => {
      const link = (this.wrapper?.querySelector('[data-action="copy"]') as HTMLElement)?.dataset.link;
      if (link) void navigator.clipboard.writeText(link);
    });

    this.wrapper?.querySelector('[data-action="start"]')?.addEventListener('click', () => {
      const sessionId = (this.wrapper?.querySelector('[data-action="start"]') as HTMLElement)?.dataset.sessionId;
      if (sessionId) void this.startSession(sessionId);
    });
  }

  private async createSession(type: GroupSessionType): Promise<void> {
    const created = await createGroupSession(type);
    if (created) {
      this.activeSession = created.session;
      this.callbacks.onSessionCreated?.(created.session);
      this.view = 'session';
      this.renderSession(created.session, created.joinLink);
    }
  }

  private async joinSession(sessionId: string): Promise<void> {
    const session = await joinGroupSession(sessionId);
    if (session) {
      this.activeSession = session;
      this.callbacks.onSessionJoined?.(session);
      this.view = 'session';
      this.renderSession(session);
    }
  }

  private async startSession(sessionId: string): Promise<void> {
    const session = await startGroupSession(sessionId);
    if (session) {
      this.activeSession = session;
      this.renderSession(session);
    }
  }

  private injectStyles(): void {
    if (this.styleElement) return;
    this.styleElement = document.createElement('style');
    this.styleElement.textContent =
      getGroupCoachingLayoutStyles(GROUP_COACHING_CSS_TOKENS) +
      getGroupCoachingDetailStyles(GROUP_COACHING_CSS_TOKENS);
    document.head.appendChild(this.styleElement);
  }

  destroy(): void {
    this.hide();
    this.panel?.remove();
    this.styleElement?.remove();
    this.panel = null;
    this.wrapper = null;
    this.styleElement = null;
  }
}

let instance: GroupCoachingUI | null = null;

export function getGroupCoachingUI(): GroupCoachingUI {
  if (!instance) instance = new GroupCoachingUI();
  return instance;
}

export function showGroupCoaching(): void {
  void getGroupCoachingUI().show();
}

export function hideGroupCoaching(): void {
  getGroupCoachingUI().hide();
}

export default GroupCoachingUI;
