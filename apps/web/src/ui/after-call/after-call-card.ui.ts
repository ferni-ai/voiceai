/**
 * After-call card: what Ferni will remember, and one gentle next step.
 *
 * Parity with iOS RememberCard: facts returned by /api/memories/from-call
 * render with inline "Not quite" correction (PATCH /api/memories/remembered/:id)
 * and "Forget" (DELETE /api/memories/remembered/:id) actions, and can arrive
 * asynchronously via updateAfterCallRememberedFacts() while extraction settles.
 *
 * The card is a fixed sheet just below the call controls (above them when it
 * doesn't fit below and there is more room above), so it never covers Connect
 * and never grows the page, which can't scroll. It is capped to the viewport
 * and scrolls inside itself. Non-modal, focusable, closes on Escape or the
 * close button, and keeps still for prefers-reduced-motion.
 *
 * @module ui/after-call/after-call-card
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { apiPost } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import type { AfterCallData } from './after-call-data.js';
import { getAfterCallFactsCss } from './after-call-fact-rows.js';
import { createFactsList, type FactsListController } from './after-call-facts.js';
import type { RememberedCallItem } from './call-remembered.js';

const log = createLogger('AfterCallCard');

const CARD_CLASS = 'ferni-after-call-card';
const STYLE_ID = 'ferni-after-call-styles';
/** Long enough to read; paused while focus is inside the card or while editing a fact. */
const AUTO_DISMISS_MS = 60_000;

export interface AfterCallCardOptions {
  /** Name of the persona the user just talked to. */
  personaName: string;
  /** Opens Support Ferni. Shown as a quiet text link when given. */
  onSupport?: () => void;
}

interface MountedState {
  card: HTMLElement;
  body: HTMLElement;
  data: AfterCallData;
  options: AfterCallCardOptions;
  factsController: FactsListController | null;
  isEditing: boolean;
}

let mounted: MountedState | null = null;
let dismissTimer: ReturnType<typeof setTimeout> | null = null;
let returnFocusTo: HTMLElement | null = null;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .${CARD_CLASS} {
      position: fixed;
      left: 50%;
      bottom: calc(env(safe-area-inset-bottom, 0px) + var(--space-md));
      z-index: var(--z-sticky);
      box-sizing: border-box;
      width: min(340px, calc(100% - 2 * var(--space-md)));
      max-height: calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 2 * var(--space-md));
      overflow-y: auto;
      overscroll-behavior: contain;
      transform: translate(-50%, 12px);
      opacity: 0;
      background: var(--color-bg-elevated);
      color: var(--color-text-primary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-xl);
      box-shadow: var(--shadow-lg);
      padding: var(--space-md) var(--space-lg);
      transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD},
        transform ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    .${CARD_CLASS}.below-controls {
      top: calc(var(--after-call-anchor) + var(--space-sm));
      bottom: auto;
      max-height: calc(100dvh - var(--after-call-anchor) - var(--space-sm) - env(safe-area-inset-bottom, 0px) - var(--space-md));
    }
    .${CARD_CLASS}.above-controls {
      bottom: calc(var(--after-call-anchor) + var(--space-sm));
      max-height: calc(100dvh - var(--after-call-anchor) - var(--space-sm) - env(safe-area-inset-top, 0px) - var(--space-md));
    }
    .${CARD_CLASS}.visible { opacity: 1; transform: translateX(-50%); }
    .${CARD_CLASS}:focus-visible,
    .${CARD_CLASS} button:focus-visible,
    .${CARD_CLASS} input:focus-visible {
      outline: 2px solid var(--color-accent-primary);
      outline-offset: 2px;
    }
    .${CARD_CLASS} h2 {
      margin: 0 0 var(--space-xs);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-secondary);
    }
    .${CARD_CLASS} section + section { margin-top: var(--space-md); }
    .${CARD_CLASS} ul { margin: 0; padding-left: var(--space-md); }
    .${CARD_CLASS} li, .${CARD_CLASS} p {
      margin: 0;
      font-size: var(--text-base);
      line-height: var(--leading-normal);
    }
    ${getAfterCallFactsCss(CARD_CLASS)}
    .${CARD_CLASS} .after-call-close {
      position: absolute;
      top: var(--space-xs);
      right: var(--space-xs);
      background: transparent;
      border: none;
      color: var(--color-text-muted);
      cursor: pointer;
      padding: var(--space-xs);
      border-radius: var(--radius-full);
    }
    .${CARD_CLASS} .after-call-close-line { padding-right: var(--space-md); }
    .${CARD_CLASS} .after-call-next-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-top: var(--space-2);
    }
    .${CARD_CLASS} .after-call-next-btn {
      min-height: var(--tap-target-min, 44px);
      padding: var(--space-1) var(--space-3);
      border-radius: var(--radius-full);
      border: 1px solid var(--color-border-medium);
      background: transparent;
      color: var(--color-text-secondary);
      font: inherit;
      font-size: var(--text-xs);
      cursor: pointer;
    }
    .${CARD_CLASS} .after-call-next-btn:hover,
    .${CARD_CLASS} .after-call-next-btn:focus-visible {
      color: var(--color-text-primary);
      border-color: var(--color-accent-primary);
    }
    .${CARD_CLASS} .after-call-next-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .${CARD_CLASS} .after-call-support {
      display: block;
      margin-top: var(--space-sm);
      background: transparent;
      border: none;
      padding: 0;
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
      text-decoration: underline;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    @media (prefers-reduced-motion: reduce) {
      .${CARD_CLASS}, .${CARD_CLASS}.visible { transition: none; transform: translateX(-50%); }
    }
  `;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderBody(state: MountedState): void {
  const { body, data, options } = state;
  const facts = data.rememberedFacts ?? [];
  const hasAnything = facts.length > 0 || data.remembered.length > 0 || data.nextStep !== null;

  state.factsController = null;
  body.replaceChildren();

  if (!hasAnything) {
    // Nothing to recap: a short warm close instead of empty headings.
    body.appendChild(el('p', 'after-call-close-line', t('afterCall.invitation')));
    return;
  }

  const remember = el('section', 'after-call-remember');
  remember.setAttribute('aria-labelledby', 'after-call-remember-title');
  const rememberTitle = el(
    'h2',
    undefined,
    t('afterCall.rememberTitle', { name: options.personaName })
  );
  rememberTitle.id = 'after-call-remember-title';
  remember.appendChild(rememberTitle);

  if (facts.length > 0) {
    const controller = createFactsList(facts, {
      onChange: (remaining) => {
        if (mounted !== state) return;
        const hasStatusOrProblem =
          controller.element.querySelector('.after-call-status, .after-call-problem') !== null;
        if (remaining === 0 && !hasStatusOrProblem) {
          state.data = { ...state.data, rememberedFacts: [] };
          renderBody(state);
        }
        placeCard();
      },
      onEditingChange: (editing) => {
        if (mounted !== state) return;
        state.isEditing = editing;
        if (editing) clearDismissTimer();
        else armDismissTimer();
      },
    });
    state.factsController = controller;
    remember.appendChild(controller.element);
  }

  if (data.remembered.length > 0) {
    const list = el('ul');
    data.remembered.forEach((item) => list.appendChild(el('li', undefined, item)));
    remember.appendChild(list);
  } else if (facts.length === 0) {
    remember.appendChild(el('p', 'after-call-empty', t('afterCall.rememberEmpty')));
  }

  const next = el('section', 'after-call-next');
  next.setAttribute('aria-labelledby', 'after-call-next-title');
  const nextTitle = el('h2', undefined, t('afterCall.nextStepTitle'));
  nextTitle.id = 'after-call-next-title';
  next.appendChild(nextTitle);
  if (data.nextStep) {
    next.appendChild(el('p', 'after-call-commitment', data.nextStep));
    if (data.nextStepId) {
      const commitmentId = data.nextStepId;
      const actions = el('div', 'after-call-next-actions');
      const makeActionBtn = (action: 'complete' | 'dismiss', labelKey: string): HTMLButtonElement => {
        const btn = el('button', 'after-call-next-btn', t(labelKey));
        btn.type = 'button';
        btn.dataset.nextStepAction = action;
        btn.addEventListener('click', () => {
          const allBtns = actions.querySelectorAll<HTMLButtonElement>('button');
          allBtns.forEach((b) => {
            b.disabled = true;
          });
          void apiPost(`/api/commitments/${encodeURIComponent(commitmentId)}/${action}`)
            .then((res) => {
              if (res.ok) {
                if (mounted !== state) return;
                state.data = { ...state.data, nextStep: null, nextStepId: null };
                renderBody(state);
                placeCard();
              } else {
                toast.error(t('afterCall.commitmentUpdateFailed'));
                allBtns.forEach((b) => {
                  b.disabled = false;
                });
              }
            })
            .catch(() => {
              toast.error(t('afterCall.commitmentUpdateFailed'));
              allBtns.forEach((b) => {
                b.disabled = false;
              });
            });
        });
        return btn;
      };
      actions.append(
        makeActionBtn('complete', 'afterCall.markDone'),
        makeActionBtn('dismiss', 'afterCall.letGo')
      );
      next.appendChild(actions);
    }
  } else {
    next.appendChild(el('p', 'after-call-invitation', t('afterCall.invitation')));
  }

  body.append(remember, next);
}

function buildCard(data: AfterCallData, options: AfterCallCardOptions): MountedState {
  const root = el('div', CARD_CLASS);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'false');
  root.setAttribute('aria-label', t('afterCall.ariaLabel'));
  root.tabIndex = -1;

  const close = el('button', 'after-call-close', '×');
  close.type = 'button';
  close.setAttribute('aria-label', t('afterCall.close'));
  close.addEventListener('click', () => hideAfterCallCard());
  root.appendChild(close);

  const body = el('div', 'after-call-body');
  root.appendChild(body);

  const state: MountedState = {
    card: root,
    body,
    data,
    options,
    factsController: null,
    isEditing: false,
  };
  renderBody(state);

  if (options.onSupport) {
    const onSupport = options.onSupport;
    const support = el('button', 'after-call-support', t('menu.items.supportFerni'));
    support.type = 'button';
    support.addEventListener('click', () => {
      hideAfterCallCard();
      onSupport();
    });
    root.appendChild(support);
  }

  root.addEventListener('keydown', onKeydown);
  root.addEventListener('focusin', clearDismissTimer);
  root.addEventListener('focusout', () => {
    if (!state.isEditing) armDismissTimer();
  });
  return state;
}

/**
 * Anchor the card just below the call controls, or just above them when it
 * doesn't fit below and there is more room above, so it never sits on Connect
 * and scrolls inside itself as little as possible. Without controls on screen
 * it stays a bottom sheet.
 */
function placeCard(): void {
  if (!mounted) return;
  const card = mounted.card;
  card.classList.remove('below-controls', 'above-controls');
  const connect = document.getElementById('connectBtn');
  // Connect's row, plus the round buttons under it (daily practice, predictions, insights).
  const rects = [connect?.closest('.controls-row') ?? connect, document.querySelector('.engagement-triggers')]
    .map((node) => node?.getBoundingClientRect())
    .filter((rect): rect is DOMRect => rect !== undefined && rect.height > 0);
  if (rects.length === 0) return;
  const top = Math.min(...rects.map((rect) => rect.top));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  const roomBelow = window.innerHeight - bottom;
  const below = roomBelow >= card.scrollHeight || roomBelow >= top;
  card.style.setProperty('--after-call-anchor', `${Math.round(below ? bottom : window.innerHeight - top)}px`);
  card.classList.add(below ? 'below-controls' : 'above-controls');
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation();
    hideAfterCallCard();
  }
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && mounted) hideAfterCallCard();
}

function clearDismissTimer(): void {
  if (dismissTimer) {
    clearTimeout(dismissTimer);
    dismissTimer = null;
  }
}

function armDismissTimer(): void {
  clearDismissTimer();
  if (mounted?.isEditing) return;
  dismissTimer = setTimeout(() => hideAfterCallCard(), AUTO_DISMISS_MS);
}

/**
 * Upgrade the currently mounted after-call card in place when async fact extraction
 * finishes and the retry poll discovers new call facts.
 */
export function updateAfterCallRememberedFacts(
  targetCard: HTMLElement,
  facts: readonly RememberedCallItem[]
): boolean {
  if (mounted?.card !== targetCard || !targetCard.isConnected || facts.length === 0) {
    return false;
  }
  mounted.data = {
    ...mounted.data,
    rememberedFacts: [...facts],
    remembered: [],
    shouldPollFacts: false,
  };
  renderBody(mounted);
  placeCard();
  return true;
}

export function showAfterCallCard(data: AfterCallData, options: AfterCallCardOptions): HTMLElement {
  hideAfterCallCard(true);
  injectStyles();

  returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  mounted = buildCard(data, options);
  const shown = mounted.card;
  document.body.appendChild(shown);
  placeCard();
  window.addEventListener('resize', placeCard);
  document.addEventListener('keydown', onDocumentKeydown);

  const reveal = (): void => {
    if (mounted?.card !== shown) return; // closed or replaced before the first frame
    placeCard(); // the controls may have settled since the card was mounted
    shown.classList.add('visible');
    shown.focus({ preventScroll: true });
  };
  if (prefersReducedMotion()) reveal();
  else requestAnimationFrame(() => requestAnimationFrame(reveal));

  armDismissTimer();
  log.info('After-call card shown', {
    remembered: data.remembered.length,
    rememberedFacts: data.rememberedFacts?.length ?? 0,
    hasNextStep: data.nextStep !== null,
  });
  return shown;
}

/** Remove the card. `immediate` skips the fade (used when replacing it). */
export function hideAfterCallCard(immediate = false): void {
  clearDismissTimer();
  document.removeEventListener('keydown', onDocumentKeydown);
  window.removeEventListener('resize', placeCard);
  if (!mounted) return;

  const closing = mounted.card;
  mounted = null;
  // Held toasts wait for this (AFTER_CALL_CARD_CLOSED_EVENT in app/call-end-paths.ts).
  document.dispatchEvent(new CustomEvent('ferni:after-call-card-closed'));
  const hadFocus = closing.contains(document.activeElement);
  closing.classList.remove('visible');
  if (immediate || prefersReducedMotion()) closing.remove();
  else setTimeout(() => closing.remove(), DURATION.SLOW);

  if (hadFocus && returnFocusTo?.isConnected) returnFocusTo.focus();
  returnFocusTo = null;
}

export function isAfterCallCardShowing(): boolean {
  return mounted !== null;
}
