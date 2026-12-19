/**
 * DOM markup and verbatim styles for Ferni Expressions UI.
 *
 * @module ui/ferni-expressions/styles
 */

import { NEUTRAL_DOME_PATHS } from '../face/dome-poses.js';
import type { FerniExpressionsCssTokens } from './types.js';

/**
 * Clean up orphaned elements from HMR hot reloads.
 * Prevents duplicate lid overlays and sparkle containers.
 */
export function cleanupOrphanedElements(): void {
  // Remove any existing lid overlays (from HMR)
  document.querySelectorAll('#avatarLidOverlay').forEach((el) => el.remove());
  document.querySelectorAll('.avatar-lid-overlay').forEach((el) => el.remove());

  // Remove any existing sparkle containers (from HMR)
  document.querySelectorAll('#emotionSparkles').forEach((el) => el.remove());
  document.querySelectorAll('.emotion-sparkles-container').forEach((el) => el.remove());

  // Remove any orphaned icon containers
  document.querySelectorAll('.morph-icon-container').forEach((el) => el.remove());
}

/** Build the SVG eyelid overlay markup. */
export function buildLidOverlayHtml(tokens: FerniExpressionsCssTokens): string {
  return `
    <svg viewBox="0 0 100 100" class="lid-svg" preserveAspectRatio="none">
      <!-- Top lid -->
      <path class="lid-top" d="${NEUTRAL_DOME_PATHS.top}" fill="${tokens.lidFill}"/>
      <!-- Bottom lid (for squinting) -->
      <path class="lid-bottom" d="${NEUTRAL_DOME_PATHS.bottom}" fill="${tokens.lidFill}"/>
      <!-- Dimples - subtle shadows that appear during warm expressions -->
      <!-- Positioned below eyes (cy=47) in cheek area, styled as soft shadows -->
      <ellipse class="dimple dimple-left" cx="28" cy="68" rx="4" ry="3" opacity="0"/>
      <ellipse class="dimple dimple-right" cx="72" cy="68" rx="4" ry="3" opacity="0"/>
    </svg>
    <!-- Warmth sparkle overlay -->
    <div class="warmth-sparkles"></div>
  `;
}

/** Build the injected stylesheet for Ferni expressions. */
export function buildFerniExpressionsCss(tokens: FerniExpressionsCssTokens): string {
  return `
    /* The lid overlay box, and caps live in inline-styles.css only; a copy here won the cascade. */
    .lid-svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    
    /* Lid colour lives in inline-styles.css only: the page colour, the light "cap" that carries
       the expression (Seth, 2026-10-11). A fill here outranked it in light mode. */
    
    /* Dimples - subtle shadow indents for warm expressions */
    .dimple {
      /* Semi-transparent dark creates shadow/indent effect */
      /* Works across all themes since it darkens the avatar color */
      fill: ${tokens.dimpleFill};
      transition: ${tokens.dimpleTransition};
      filter: blur(0.5px);
    }
    
    /* Slightly softer dimples in light themes */
    [data-theme="light"] .dimple,
    [data-theme="zen"] .dimple {
      fill: ${tokens.dimpleLightFill};
    }
    
    /* Warmth sparkles */
    .warmth-sparkles {
      position: absolute;
      inset: 0;
      pointer-events: none;
    }
    
    /* Emotion sparkles container */
    .emotion-sparkles-container {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: var(--z-dropdown);
    }
    
    .emotion-sparkle {
      ${tokens.sparkleBoxShadow};
    }
    
    /* Morph icon container */
    .morph-icon-container {
      z-index: var(--z-docked);
    }
    
    .morph-icon-container svg {
      filter: ${tokens.morphSvgFilter};
    }
    
    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .lid-top, .lid-bottom {
        transition: none;
      }
      
      .emotion-sparkle {
        display: none;
      }
    }
  `;
}
