/**
 * "Promises" in the Your Day hub: what Ferni is keeping an eye on for you, and
 * what happened, from GET /api/promises (src/api/routes/promises.ts).
 *
 * Each row says its state in plain words ("Coming up Thu", "I asked you
 * about this", "Done", "You let this go"). A failed load says so; it never
 * shows as "nothing open". Everything from the server is escaped before it
 * goes into the page: the text is the caller's own words.
 *
 * Off by default: build with VITE_PROMISES_PANEL=true, or set localStorage
 * `ferni:flag:promises-panel` to 'true' for one browser. The server answers
 * only with PROMISES_PANEL=on.
 *
 * @module ui/hub-promises
 */
import { t } from '../i18n/index.js';
import { apiGet, apiPost } from '../utils/api.js';
import { callerFacing } from '../utils/caller-facing-text.js';
import { escapeAttr } from './contact-settings-phone.js';
import { SECTION_ICONS } from './icons/hub-icons.js';
import { escapeHtml } from './trust-dashboard-data.js';
import { toast } from './whisper.ui.js';

export const PROMISES_PANEL_STORAGE_KEY = 'ferni:flag:promises-panel';

export function promisesPanelEnabled(): boolean {
  try {
    const override = localStorage.getItem(PROMISES_PANEL_STORAGE_KEY);
    if (override === 'true') return true;
    if (override === 'false') return false;
  } catch {
    // Storage can throw in private mode; fall back to the build default.
  }
  return import.meta.env.VITE_PROMISES_PANEL === 'true';
}

/** One row of GET /api/promises. */
export interface PromiseRow {
  id: string;
  kind: string;
  text: string;
  status: string;
  dueAt: string | null;
  raisedVia: 'opener' | 'in-call' | 'text' | null;
  waitingOnYou: boolean;
  outcome: 'sent' | 'failed' | 'unknown' | null;
}

export interface Promises {
  open: PromiseRow[];
  recent: PromiseRow[];
}

const day = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** The row's state, the way a friend would say it. */
export function stateWords(row: PromiseRow, now = new Date()): string {
  if (row.status === 'done') return t('promises.done', 'Done');
  if (row.status === 'released') return t('promises.released', 'You let this go');
  if (row.status === 'expired') return t('promises.expired', 'Let go after a while');
  if (row.waitingOnYou) return t('promises.waitingOnYou', 'Waiting for your yes');
  if (row.outcome === 'failed') return t('promises.failed', "Didn't go through");
  if (row.status === 'surfaced') {
    return row.raisedVia === 'text'
      ? t('promises.texted', 'I texted you about this')
      : t('promises.asked', 'I asked you about this');
  }
  if (!row.dueAt || Number.isNaN(Date.parse(row.dueAt)))
    return t('promises.whenever', 'Whenever it fits');
  if (Date.parse(row.dueAt) <= now.getTime()) return t('promises.dueNow', 'Due now');
  return `${t('promises.comingUp', 'Coming up')} ${day(row.dueAt)}`;
}

/** Attribute values: escaped for HTML, then for the quoted attribute. */
const attr = (value: unknown): string => escapeAttr(escapeHtml(value));

const CLOSED_STATUSES = new Set(['done', 'released', 'expired', 'completed', 'dismissed']);

function rowHtml(row: PromiseRow, now: Date): string {
  const isClosed = CLOSED_STATUSES.has(row.status);
  const idAttr = attr(row.id);
  const actions = isClosed
    ? ''
    : `
      <div class="ferni-hub-promise-actions">
        <button type="button" class="ferni-hub-promise-btn" data-promise-action="complete" data-promise-id="${idAttr}">${escapeHtml(t('promises.markDone'))}</button>
        <button type="button" class="ferni-hub-promise-btn" data-promise-action="dismiss" data-promise-id="${idAttr}">${escapeHtml(t('promises.letGo'))}</button>
        <button type="button" class="ferni-hub-promise-btn ferni-hub-promise-btn--talk" data-promise-action="talk" data-promise-id="${idAttr}">${escapeHtml(t('promises.talkAboutThis'))}</button>
      </div>`;
  return `
    <li class="ferni-hub-promise" data-promise-id="${idAttr}" data-status="${attr(row.status)}">
      <div class="ferni-hub-promise-main">
        <span class="ferni-hub-promise-text">${escapeHtml(callerFacing(row.text))}</span>
        <span class="ferni-hub-promise-state">${escapeHtml(stateWords(row, now))}</span>
      </div>
      ${actions}
    </li>`;
}

/** The section's HTML: open first, then what happened; or why it couldn't load. */
export function renderPromisesSection(promises: Promises | null, now = new Date()): string {
  const rows = promises ? [...promises.open, ...promises.recent] : [];
  const body = !promises
    ? `<p class="ferni-hub-promises-note">${escapeHtml(t('promises.loadFailed', "I couldn't load these just now."))}</p>`
    : rows.length === 0
      ? `<p class="ferni-hub-promises-note">${escapeHtml(t('promises.none', 'Nothing open right now.'))}</p>`
      : `<ul class="ferni-hub-promises-list">${rows.map((r) => rowHtml(r, now)).join('')}</ul>`;
  return `
    <section class="ferni-hub-section ferni-hub-promises">
      <h2 class="ferni-hub-section-title">
        <span class="ferni-hub-section-icon">${SECTION_ICONS.clipboardList}</span>
        ${escapeHtml(t('promises.title', 'Promises'))}
      </h2>
      <p class="ferni-hub-section-subtitle">${escapeHtml(t('promises.subtitle', "What I'm keeping an eye on, and what happened"))}</p>
      ${body}
    </section>`;
}

const STYLES = `
  .ferni-hub-promises-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2); }
  .ferni-hub-promise { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg); background: var(--color-surface-secondary); }
  .ferni-hub-promise-main { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); }
  .ferni-hub-promise-text { color: var(--color-text-primary); }
  .ferni-hub-promise-state { color: var(--color-text-secondary); font-size: var(--text-sm); white-space: nowrap; }
  .ferni-hub-promise[data-status="done"] .ferni-hub-promise-text,
  .ferni-hub-promise[data-status="released"] .ferni-hub-promise-text { color: var(--color-text-secondary); }
  .ferni-hub-promise-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }
  .ferni-hub-promise-btn {
    min-height: var(--tap-target-min, 44px); padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-full); border: 1px solid var(--color-border-medium);
    background: transparent; color: var(--color-text-secondary); font: inherit; font-size: var(--text-xs); cursor: pointer;
  }
  .ferni-hub-promise-btn:hover,
  .ferni-hub-promise-btn:focus-visible { color: var(--color-text-primary); border-color: var(--color-accent-primary); }
  .ferni-hub-promise-btn--talk { color: var(--color-accent-text); border-color: var(--color-border-subtle); }
  .ferni-hub-promise-btn:disabled { opacity: 0.5; cursor: default; }
  .ferni-hub-promises-note { color: var(--color-text-secondary); margin: 0; }
`;

/** Cached definitive server capability for PROMISES_PANEL (true/false); unknown results are not cached. */
let cachedServerSupport: boolean | null = null;
let inflightServerSupport: Promise<boolean | null> | null = null;

/** Reset cached server capability (used by tests). */
export function resetPromisesCapabilityCache(): void {
  cachedServerSupport = null;
  inflightServerSupport = null;
}

/**
 * Checks whether the API server currently exposes GET /api/promises (PROMISES_PANEL=on)
 * via GET /api/capabilities, avoiding an HTTP 404 when the web flag is ahead of the server.
 * Returns null when capability could not be determined (e.g. older server or network blip).
 */
async function serverSupportsPromises(): Promise<boolean | null> {
  if (cachedServerSupport !== null) return cachedServerSupport;
  inflightServerSupport ??= apiGet<{ promisesPanel?: unknown }>('/api/capabilities', undefined, {
    maxRetries: 0,
    timeout: 4000,
  })
    .then((res) => {
      if (res.ok && typeof res.data?.promisesPanel === 'boolean') {
        cachedServerSupport = res.data.promisesPanel;
        return cachedServerSupport;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inflightServerSupport = null;
    });
  return inflightServerSupport;
}

/** The caller's promises, or null when the read failed. */
export async function loadPromises(): Promise<Promises | null> {
  const res = await apiGet<Partial<Promises>>('/api/promises', undefined, {
    maxRetries: 0,
    timeout: 8000,
  });
  if (!res.ok || !Array.isArray(res.data?.open) || !Array.isArray(res.data?.recent)) return null;
  return { open: res.data.open, recent: res.data.recent };
}

/** Mark a promise done or let it go via the server; returns true when confirmed. */
export async function updatePromise(
  id: string,
  action: 'complete' | 'dismiss'
): Promise<boolean> {
  const res = await apiPost(`/api/promises/${encodeURIComponent(id)}/${action}`);
  if (!res.ok) {
    toast.error(t('promises.updateFailed'));
  }
  return res.ok;
}

/** Wire Done, Let go, and Talk about this buttons inside the mounted promises section. */
export function bindPromiseActions(
  root: ParentNode,
  onStartTalk?: () => void
): void {
  root.querySelectorAll<HTMLButtonElement>('[data-promise-action]').forEach((btn) => {
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const action = btn.dataset.promiseAction;
      const id = btn.dataset.promiseId;
      if (!id || !action) return;

      if (action === 'talk') {
        onStartTalk?.();
        window.dispatchEvent(
          new CustomEvent('ferni:start-conversation', {
            detail: { personaId: 'ferni', threadId: id },
          })
        );
        return;
      }

      if (action !== 'complete' && action !== 'dismiss') return;
      const rowEl = btn.closest<HTMLElement>('.ferni-hub-promise');
      const rowButtons = rowEl?.querySelectorAll<HTMLButtonElement>('button') ?? [];
      rowButtons.forEach((b) => {
        b.disabled = true;
      });
      void updatePromise(id, action).then((ok) => {
        if (ok && rowEl) {
          const nextStatus = action === 'complete' ? 'done' : 'released';
          rowEl.dataset.status = nextStatus;
          const stateEl = rowEl.querySelector('.ferni-hub-promise-state');
          if (stateEl) {
            stateEl.textContent =
              action === 'complete' ? t('promises.done') : t('promises.released');
          }
          rowEl.querySelector('.ferni-hub-promise-actions')?.remove();
        } else {
          rowButtons.forEach((b) => {
            b.disabled = false;
          });
        }
      });
    });
  });
}

/**
 * Adds the Promises section to the hub's content, above Quick Connections,
 * when the flag is on and the server supports PROMISES_PANEL. Never throws;
 * degrades cleanly without requesting /api/promises when the server flag is off.
 */
export async function mountPromisesSection(
  content: Element,
  options?: { onStartTalk?: () => void }
): Promise<void> {
  if (!promisesPanelEnabled()) return;
  if ((await serverSupportsPromises()) === false) return;
  const promises = await loadPromises().catch(() => null);
  if (!content.isConnected) return;
  if (!document.getElementById('ferni-hub-promises-styles')) {
    const style = document.createElement('style');
    style.id = 'ferni-hub-promises-styles';
    style.textContent = STYLES;
    document.head.appendChild(style);
  }
  content.querySelector('.ferni-hub-promises')?.remove();
  const anchor = content.querySelector('.ferni-hub-section-connections');
  const html = renderPromisesSection(promises);
  if (anchor) anchor.insertAdjacentHTML('beforebegin', html);
  else content.insertAdjacentHTML('beforeend', html);
  const section = content.querySelector('.ferni-hub-promises');
  if (section) bindPromiseActions(section, options?.onStartTalk);
}
