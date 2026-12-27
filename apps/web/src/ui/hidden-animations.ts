/**
 * Pauses infinite animations whenever their target is not visible or active:
 * - Toggles `html.page-hidden` on `visibilitychange` so CSS loops pause in background tabs.
 * - Marks `.entrance-controls` with `entrance-complete` once `entranceSlideUp` finishes so
 *   `zenBtnBreath` stays paused during the 700ms opacity:0 entrance delay and breathes once shown.
 * - Guards WAAPI infinite animations (`pauseWhileHidden`) against background tabs, gate
 *   overlays, `[inert]`/`[hidden]` ancestors, hidden CSS states, and off-screen clipping.
 *
 * @module ui/hidden-animations
 */

import { DURATION } from '../config/animation-constants.js';

export const PAGE_HIDDEN_CLASS = 'page-hidden';
const ENTRANCE_COMPLETE_CLASS = 'entrance-complete';
const HIDDEN_OPACITY_THRESHOLD = 0.02;

const installedDocs = new WeakSet<Document>();
const watchedControls = new WeakSet<HTMLElement>();

function syncPageHiddenClass(doc: Document): void {
  doc.documentElement.classList.toggle(PAGE_HIDDEN_CLASS, doc.hidden);
}

/**
 * Installs document-level guards for CSS infinite animations (idempotent per document).
 */
export function installHiddenAnimationGuards(doc: Document = document): void {
  syncPageHiddenClass(doc);
  if (!installedDocs.has(doc)) {
    installedDocs.add(doc);
    doc.addEventListener('visibilitychange', () => syncPageHiddenClass(doc));
  }

  const controls = doc.querySelector<HTMLElement>('.entrance-controls');
  if (!controls || controls.classList.contains(ENTRANCE_COMPLETE_CLASS) || watchedControls.has(controls)) {
    return;
  }
  watchedControls.add(controls);

  const markComplete = (): void => {
    controls.classList.add(ENTRANCE_COMPLETE_CLASS);
  };

  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    markComplete();
    return;
  }

  controls.addEventListener(
    'animationend',
    (event: AnimationEvent) => {
      if (!event.animationName || event.animationName === 'entranceSlideUp') {
        markComplete();
      }
    },
    { once: true }
  );

  // Fallback in case entranceSlideUp was skipped or already finished before attachment.
  setTimeout(markComplete, DURATION.DELIBERATE + DURATION.MODERATE + DURATION.FASTER);
}

/** True when `target` cannot currently be seen by the user. */
export function isAnimationTargetHidden(target: HTMLElement, intersecting: boolean): boolean {
  const doc = target.ownerDocument;
  if (doc.hidden || !target.isConnected || !intersecting) return true;

  const rootClasses = doc.documentElement.classList;
  if (rootClasses.contains('gate-first') || rootClasses.contains('sign-in-gate-up')) {
    return true;
  }

  for (let el: HTMLElement | null = target; el; el = el.parentElement) {
    if (el.hidden || el.hasAttribute('inert')) return true;
    if (typeof getComputedStyle === 'function') {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return true;
      if (style.opacity !== '' && Number(style.opacity) <= HIDDEN_OPACITY_THRESHOLD) return true;
    }
  }
  return false;
}

/**
 * Wraps a WAAPI Animation so it automatically pauses whenever `target` is hidden,
 * inert, covered by a gate, off-screen, or in a background tab, and resumes when visible.
 * Preserves caller `pause()`, `play()`, and cleans up all observers on `cancel()`.
 */
export function pauseWhileHidden(target: HTMLElement, animation: Animation): Animation {
  const doc = target.ownerDocument;
  installHiddenAnimationGuards(doc);

  if (
    !animation ||
    typeof animation.pause !== 'function' ||
    typeof animation.play !== 'function'
  ) {
    return animation;
  }

  const rawPause = animation.pause.bind(animation);
  const rawPlay = animation.play.bind(animation);
  const rawCancel =
    typeof animation.cancel === 'function' ? animation.cancel.bind(animation) : () => undefined;

  let intersecting = true;
  let pausedByCaller = false;
  let pausedByVisibility = false;
  let disposed = false;

  const sync = (): void => {
    if (disposed) return;
    const hidden = isAnimationTargetHidden(target, intersecting);
    if (hidden && !pausedByVisibility) {
      pausedByVisibility = true;
      rawPause();
    } else if (!hidden && pausedByVisibility) {
      pausedByVisibility = false;
      if (!pausedByCaller) rawPlay();
    }
  };

  const onVisibility = (): void => sync();
  doc.addEventListener('visibilitychange', onVisibility);

  const observers: Array<{ disconnect(): void }> = [];
  if (typeof MutationObserver === 'function') {
    const mutationObserver = new MutationObserver(sync);
    mutationObserver.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    const appEl = doc.getElementById('app');
    if (appEl) {
      mutationObserver.observe(appEl, {
        attributes: true,
        attributeFilter: ['inert', 'hidden', 'style', 'class'],
      });
    }
    observers.push(mutationObserver);
  }

  if (typeof IntersectionObserver === 'function') {
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry) {
          intersecting = entry.isIntersecting;
          sync();
        }
      },
      { threshold: 0 }
    );
    intersectionObserver.observe(target);
    observers.push(intersectionObserver);
  }

  animation.pause = (): void => {
    pausedByCaller = true;
    rawPause();
  };

  animation.play = (): void => {
    pausedByCaller = false;
    if (isAnimationTargetHidden(target, intersecting)) {
      pausedByVisibility = true;
      rawPause();
      return;
    }
    pausedByVisibility = false;
    rawPlay();
  };

  animation.cancel = (): void => {
    if (!disposed) {
      disposed = true;
      doc.removeEventListener('visibilitychange', onVisibility);
      for (const observer of observers) observer.disconnect();
    }
    rawCancel();
  };

  sync();
  return animation;
}
