/**
 * Home Return Cue UI — one calm, single-line, dismissible pill below the Home
 * quick doors ONLY when signed in & idle with at least one real open item.
 * Removed from the DOM when empty, hidden, dismissed, signed out, or in a call.
 *
 * @module ui/home-return-cue
 */

import { t } from '../i18n/index.js';
import { getAuthState } from '../services/firebase-auth.service.js';
import { appState } from '../state/app.state.js';
import { apiGet } from '../utils/api.js';
import { createLogger } from '../utils/logger.js';
import { fetchHubData } from './ferni-hub-data.js';
import { injectHomeReturnCueStyles, removeHomeReturnCueStyles } from './home-return-cue.styles.js';
import { loadPromises, promisesPanelEnabled } from './hub-promises.ui.js';

const log = createLogger('HomeReturnCue');
export const HOME_RETURN_CUE_DISMISSED_KEY = 'ferni:home-return-cue:dismissed';

export interface HomeReturnCueCounts {
  backgroundResults: number;
  openPromises: number;
  reminders: number;
  openThreads: number;
}
export interface HomeReturnCueCopy {
  summary: string;
  cta: string;
}
export interface HomeReturnCueOptions {
  onOpenYourDay: () => void;
}

let container: HTMLElement | null = null;
let dismissedInSession = false;
let initialized = false;
let refreshToken = 0;
let options: HomeReturnCueOptions | null = null;
let unsubscribeConnection: (() => void) | null = null;
let cachedPromisesCapability: boolean | null = null;

function isDismissed(): boolean {
  if (dismissedInSession) return true;
  try {
    return sessionStorage.getItem(HOME_RETURN_CUE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function markDismissed(): void {
  dismissedInSession = true;
  try {
    sessionStorage.setItem(HOME_RETURN_CUE_DISMISSED_KEY, '1');
  } catch {
    // Session storage unavailable; in-memory flag holds for this session.
  }
}

/** Choose the single calm summary + CTA for the highest-priority real open item, or null if none. */
export function pickHomeReturnCueCopy(counts: HomeReturnCueCounts): HomeReturnCueCopy | null {
  const entries: Array<[number, string, string, string]> = [
    [counts.backgroundResults, 'homeReturnCue.backgroundResultOne', 'homeReturnCue.backgroundResultMany', 'homeReturnCue.takeALook'],
    [counts.openPromises, 'homeReturnCue.openPromiseOne', 'homeReturnCue.openPromiseMany', 'homeReturnCue.openYourDay'],
    [counts.reminders, 'homeReturnCue.reminderOne', 'homeReturnCue.reminderMany', 'homeReturnCue.openYourDay'],
    [counts.openThreads, 'homeReturnCue.openThreadOne', 'homeReturnCue.openThreadMany', 'homeReturnCue.openYourDay'],
  ];
  for (const [count, oneKey, manyKey, ctaKey] of entries) {
    if (count > 0) return { summary: count === 1 ? t(oneKey) : t(manyKey, { count }), cta: t(ctaKey) };
  }
  return null;
}

async function loadOpenPromisesCount(): Promise<number> {
  if (!promisesPanelEnabled()) return 0;
  if (cachedPromisesCapability === null) {
    const res = await apiGet<{ promisesPanel?: unknown }>('/api/capabilities', undefined, {
      maxRetries: 0,
      timeout: 4000,
    }).catch(() => null);
    if (res?.ok && res.data && typeof res.data === 'object') {
      cachedPromisesCapability = res.data.promisesPanel === true;
    }
  }
  if (cachedPromisesCapability !== true) return 0;
  const promises = await loadPromises().catch(() => null);
  return promises ? promises.open.length : 0;
}

function createCloseIcon(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [x1, y1, x2, y2] of [['18', '6', '6', '18'], ['6', '6', '18', '18']] as const) {
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    svg.appendChild(line);
  }
  return svg;
}

function removeCue(): void {
  container?.remove();
  container = null;
  document.querySelectorAll('.home-return-cue').forEach((el) => el.remove());
}

function span(className: string, text?: string, decorative = false): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = className;
  if (text !== undefined) el.textContent = text;
  if (decorative) el.setAttribute('aria-hidden', 'true');
  return el;
}

function renderCue(copy: HomeReturnCueCopy): void {
  removeCue();
  const anchor = document.querySelector('.engagement-triggers') ?? document.querySelector('.controls-row');
  if (!anchor?.parentNode) return;
  injectHomeReturnCueStyles();

  const root = document.createElement('div');
  root.className = 'home-return-cue';
  root.id = 'homeReturnCue';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', t('homeReturnCue.ariaLabel'));

  const actionBtn = document.createElement('button');
  actionBtn.type = 'button';
  actionBtn.className = 'home-return-cue__action';
  actionBtn.append(
    span('home-return-cue__dot', undefined, true),
    span('home-return-cue__text', copy.summary),
    span('home-return-cue__sep', '·', true),
    span('home-return-cue__cta', copy.cta)
  );
  actionBtn.addEventListener('click', () => options?.onOpenYourDay());

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'home-return-cue__dismiss';
  dismissBtn.setAttribute('aria-label', t('homeReturnCue.dismiss'));
  dismissBtn.appendChild(createCloseIcon());
  dismissBtn.addEventListener('click', () => {
    markDismissed();
    removeCue();
  });

  root.append(actionBtn, dismissBtn);
  anchor.parentNode.insertBefore(root, anchor.nextSibling);
  container = root;
}

/** Lazily inspect real user state on the signed-in, disconnected Home screen. */
export async function refreshHomeReturnCue(): Promise<void> {
  const token = ++refreshToken;
  if (isDismissed() || appState.get('connection') !== 'disconnected' || !getAuthState()?.uid) {
    removeCue();
    return;
  }
  try {
    const [hubLoad, panelOpenPromises] = await Promise.all([fetchHubData(), loadOpenPromisesCount()]);
    if (token !== refreshToken || isDismissed() || appState.get('connection') !== 'disconnected' || !getAuthState()?.uid) {
      removeCue();
      return;
    }
    if (hubLoad.state !== 'ready' && panelOpenPromises === 0) {
      removeCue();
      return;
    }
    const copy = pickHomeReturnCueCopy({
      backgroundResults: hubLoad.data.backgroundResults.length,
      openPromises: hubLoad.data.trackedItems.length + panelOpenPromises,
      reminders: hubLoad.data.reminders.length,
      openThreads: hubLoad.data.openThreads.length,
    });
    if (!copy) removeCue();
    else renderCue(copy);
  } catch (error) {
    log.debug('Home return cue check skipped', { error: String(error) });
    removeCue();
  }
}

export function initHomeReturnCue(initOptions: HomeReturnCueOptions): void {
  options = initOptions;
  if (initialized) return;
  initialized = true;
  removeCue();
  unsubscribeConnection = appState.subscribe('connection', (state) => {
    if (state !== 'disconnected') {
      refreshToken++;
      removeCue();
    } else if (!isDismissed()) {
      void refreshHomeReturnCue();
    }
  });
  void refreshHomeReturnCue();
}

export function destroyHomeReturnCue(): void {
  refreshToken++;
  unsubscribeConnection?.();
  unsubscribeConnection = null;
  removeCue();
  removeHomeReturnCueStyles();
  dismissedInSession = false;
  cachedPromisesCapability = null;
  options = null;
  initialized = false;
}
