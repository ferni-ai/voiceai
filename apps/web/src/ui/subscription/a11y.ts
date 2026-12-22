/**
 * Subscription UI Icons, Accessibility, Reduced Motion & Animations
 *
 * @module subscription/a11y
 */

import { DURATION, EASING, STAGGER } from '../../config/animation-constants.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';

const { trackedTimeout } = createTimeoutTracker();
export { trackedTimeout };

export const TIER_FEATURES_CLASS = 'tier-features';

// ============================================================================
// ICONS (Lucide-style, brand compliant, with aria-hidden)
// ============================================================================

export const ICONS = {
  heart:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
  check:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  close:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  star: '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  sparkles:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/><path d="M5 3v4"/><path d="M19 17v4"/><path d="M3 5h4"/><path d="M17 19h4"/></svg>',
  infinity:
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 12c-2-2.67-4-4-6-4a4 4 0 1 0 0 8c2 0 4-1.33 6-4Zm0 0c2 2.67 4 4 6 4a4 4 0 0 0 0-8c-2 0-4 1.33-6 4Z"/></svg>',
  loader:
    '<svg aria-hidden="true" class="subscription-spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
};

// ============================================================================
// ACCESSIBILITY: Focus Trap
// ============================================================================

let previouslyFocusedElement: HTMLElement | null = null;

const FOCUSABLE_SELECTORS = [
  'button:not([disabled])',
  'a[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function trapFocus(container: HTMLElement, onEscape: () => void): void {
  const focusableElements = container.querySelectorAll(FOCUSABLE_SELECTORS);
  const firstFocusable = focusableElements[0] as HTMLElement;
  const lastFocusable = focusableElements[focusableElements.length - 1] as HTMLElement;

  container.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Tab') {
      if (e.shiftKey && document.activeElement === firstFocusable) {
        e.preventDefault();
        lastFocusable?.focus();
      } else if (!e.shiftKey && document.activeElement === lastFocusable) {
        e.preventDefault();
        firstFocusable?.focus();
      }
    }

    // Escape closes modal
    if (e.key === 'Escape') {
      onEscape();
    }
  });
}

export function saveFocus(): void {
  previouslyFocusedElement = document.activeElement as HTMLElement;
}

export function restoreFocus(): void {
  previouslyFocusedElement?.focus();
  previouslyFocusedElement = null;
}

// ============================================================================
// ACCESSIBILITY: Reduced Motion & Screen Reader Announcements
// ============================================================================

export function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getAnimationDuration(baseDuration: number): number {
  return prefersReducedMotion() ? 0 : baseDuration;
}

export function announceToScreenReader(message: string): void {
  const announcer = document.createElement('div');
  announcer.setAttribute('role', 'status');
  announcer.setAttribute('aria-live', 'polite');
  announcer.setAttribute('aria-atomic', 'true');
  announcer.className = 'sr-only';
  announcer.textContent = message;
  document.body.appendChild(announcer);

  trackedTimeout(() => announcer.remove(), 1000);
}

// ============================================================================
// ANIMATIONS (Respecting prefers-reduced-motion)
// ============================================================================

export function animateModalIn(modal: HTMLElement | null): void {
  if (!modal || prefersReducedMotion()) return;

  const card = modal.querySelector('.subscription-card');
  if (card instanceof HTMLElement) {
    card.animate(
      [
        { transform: 'scale(0.9) translateY(20px)', opacity: '0' },
        { transform: 'scale(1) translateY(0)', opacity: '1' },
      ],
      {
        duration: DURATION.DELIBERATE,
        easing: EASING.SPRING,
        fill: 'forwards',
      }
    );
  }

  const tiers = modal.querySelectorAll('.tier-card');
  tiers.forEach((tier, i) => {
    if (tier instanceof HTMLElement) {
      tier.animate(
        [
          { transform: 'translateY(20px)', opacity: '0' },
          { transform: 'translateY(0)', opacity: '1' },
        ],
        {
          duration: DURATION.SLOW,
          easing: EASING.SPRING_GENTLE,
          delay: DURATION.NORMAL + i * STAGGER.NORMAL,
          fill: 'forwards',
        }
      );
    }
  });
}
