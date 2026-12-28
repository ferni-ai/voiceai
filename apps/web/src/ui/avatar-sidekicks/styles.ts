/**
 * Avatar Sidekicks Verbatim Styles
 *
 * @module avatar-sidekicks/styles
 */

import type { SidekickCssTokens } from './icons.js';

const STYLE_ID = 'avatar-sidekicks-styles';

export function injectSidekickStyles(t: SidekickCssTokens): void {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    /* ========================================================================
       Avatar Sidekicks - Floating side companion icons
       ======================================================================== */
    
    /* Allow overflow so sidekicks can appear outside the avatar bounds */
    .avatar-container:has(.avatar-sidekicks-container) {
      overflow: visible ${t.important};
    }
    
    .avatar-sidekicks-container {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: var(--z-floating);
      overflow: visible;
    }
    
    /* Sidekick slots - positioned beside the avatar */
    .sidekick-slot {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      align-items: center;
      justify-content: center;
      width: 40px;
      height: 40px;
    }
    
    .sidekick-slot--left {
      right: calc(100% + 12px);
    }
    
    .sidekick-slot--right {
      left: calc(100% + 12px);
    }
    
    /* Sidekick icon styling */
    .sidekick-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      filter: ${t.iconShadow};
      will-change: transform, opacity;
    }
    
    .sidekick-icon svg {
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    
    /* Size variants */
    .sidekick-icon--sm { transform-origin: center; }
    .sidekick-icon--md { transform-origin: center; }
    .sidekick-icon--lg { transform-origin: center; }
    
    /* Subtle glow on icons */
    .sidekick-icon::after {
      content: '';
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      background: radial-gradient(
        circle,
        ${t.glowBg} 0%,
        transparent 70%
      );
      opacity: 0.5;
      pointer-events: none;
      z-index: -1;
    }
    
    /* Reduced motion - no animation */
    @media (prefers-reduced-motion: reduce) {
      .avatar-sidekicks-container {
        display: none;
      }
    }
    
    /* Dark theme adjustments */
    [data-theme='midnight'] .sidekick-icon {
      filter: ${t.darkIconShadow};
    }
    
    /* Responsive - hide on very small screens */
    @media (max-width: 360px) {
      .sidekick-slot {
        display: none;
      }
    }
  `;

  document.head.appendChild(style);
}

export function removeSidekickStyles(): void {
  const styleElement = document.getElementById(STYLE_ID);
  styleElement?.remove();
}
