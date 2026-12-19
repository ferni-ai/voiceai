/**
 * Wellbeing Dashboard Empty State Animations, Hero & Preview Cards Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module wellbeing-dashboard/styles-empty
 */

import type { WellbeingCssTokens } from './types.js';

function part1(t: WellbeingCssTokens): string {
  return `  
  /* Empty State - Storytelling Design */
  /* =========================================
   * MAGICAL EMPTY STATE 
   * - Animated gradients & glowing cards
   * - Shimmer effects & floating particles
   * - Full-color vibrant dimensions
   * ========================================= */

  @keyframes wellbeing-gradient-flow {
    0%, 100% { background-position: 0% 50%; }
    50% { background-position: 100% 50%; }
  }

  @keyframes wellbeing-pulse-glow {
    0%, 100% { opacity: 0.6; transform: scale(1); }
    50% { opacity: 1; transform: scale(1.05); }
  }

  @keyframes wellbeing-shimmer {
    0% { background-position: -200% 0; }
    100% { background-position: 200% 0; }
  }

  /* Apple-style gentle breathing - organic, not bouncy */
  @keyframes wellbeing-breathe {
    0%, 100% { 
      transform: scale(1); 
      opacity: 1;
    }
    50% { 
      transform: scale(1.02); 
      opacity: 0.95;
    }
  }
  
  /* Heartbeat animation - alive and warm */
  @keyframes wellbeing-heartbeat {
    0%, 100% { transform: scale(1); }
    14% { transform: scale(1.15); }
    28% { transform: scale(1); }
    42% { transform: scale(1.1); }
    70% { transform: scale(1); }
  }

  @keyframes wellbeing-sparkle {
    0%, 100% { opacity: 0; transform: scale(0) rotate(0deg); }
    50% { opacity: 1; transform: scale(1) rotate(180deg); }
  }

  @keyframes wellbeing-fade-in-up {
    from { opacity: 0; transform: translateY(20px); }
    to { opacity: 1; transform: translateY(0); }
  }

  @keyframes wellbeing-calendar-wave {
    0%, 100% { transform: scale(1); opacity: var(--base-opacity); }
    50% { transform: scale(1.1); opacity: calc(var(--base-opacity) * 1.5); }
  }

  .wellbeing-empty {
    position: relative;
    padding: var(--space-6, 24px) var(--space-4, 16px);
    color: var(--color-text-secondary);
    overflow: hidden;
    /* Subtle animated gradient background */
    background: 
      linear-gradient(
        135deg,
        ${t.cFrn03} 0%,
        ${t.cPtr03} 25%,
        ${t.cMya03} 50%,
        ${t.cNyn03} 75%,
        ${t.cFrn03} 100%
      );
    background-size: 400% 400%;
    animation: wellbeing-gradient-flow ${t.t15s} ease infinite;
  }

  /* Floating sparkle particles */
  .wellbeing-empty::before,
  .wellbeing-empty::after {
    content: '';
    position: absolute;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    pointer-events: none;
  }
  
  .wellbeing-empty::before {
    top: 20%;
    left: 15%;
    background: radial-gradient(circle, var(--color-ferni) 0%, transparent 70%);
    animation: wellbeing-sparkle ${t.t4} ease-in-out infinite;
    animation-delay: ${t.t0};
  }
  
  .wellbeing-empty::after {
    top: 60%;
    right: 20%;
    background: radial-gradient(circle, var(--color-maya) 0%, transparent 70%);
    animation: wellbeing-sparkle ${t.t4} ease-in-out infinite;
    animation-delay: ${t.t2};
  }
  
  /* Apple-style centered hero layout */
  .wellbeing-empty__hero {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-6, 24px);
    animation: wellbeing-fade-in-up ${t.t06} ${t.eGentle} both;
  }`;
}

function part2(t: WellbeingCssTokens): string {
  return `  
  .wellbeing-empty__icon {
    width: 56px;
    height: 56px;
    /* Ferni's warm sage green */
    color: var(--color-ferni-on-surface);
    /* Soft glow for warmth */
    filter: ${t.ds1};
    /* Organic heartbeat - alive and gentle */
    animation: wellbeing-heartbeat ${t.t25} ${t.eGentle} infinite;
  }

  .wellbeing-empty__icon svg {
    width: 100%;
    height: 100%;
    /* Fill the heart for warmth */
    fill: currentColor;
    stroke: none;
  }
  
  .wellbeing-empty__text {
    max-width: 320px;
  }
  
  .wellbeing-empty__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.f22};
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-3, 12px) 0;
    line-height: 1.35;
    letter-spacing: -0.01em;
  }
  
  .wellbeing-empty__subtitle {
    font-size: ${t.f15};
    color: var(--color-text-secondary);
    line-height: 1.6;
    margin: 0;
  }
  
  /* Preview Section - What's Coming */
  .wellbeing-empty__preview {
    margin-bottom: var(--space-6, 24px);
    animation: wellbeing-fade-in-up ${t.t06} ease-out both;
    animation-delay: ${t.t01};
  }
  
  .wellbeing-empty__preview-label {
    font-size: ${t.f11};
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-ferni-text);
    margin-bottom: var(--space-4, 16px);
    text-align: center;
  }
  
  .wellbeing-empty__dimensions {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-3, 12px);
  }
  
  .wellbeing-empty__dimension {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2, 8px);
    padding: var(--space-4, 16px) var(--space-2, 8px);
    background: var(--color-bg-elevated, ${t.cBgElev});
    border-radius: var(--radius-xl, 16px);
    border: 1px solid var(--color-border-subtle, ${t.cInk08});
    box-shadow: 
      ${t.s2};
    /* Apple-style subtle transitions */
    transition: 
      transform ${t.t04} ${t.eGentle},
      box-shadow ${t.t04} ${t.eGentle};
    /* Gentle breathing - organic, alive */
    animation: wellbeing-breathe ${t.t4} ${t.eGentle} infinite;
    /* Stagger for natural feel - like a wave */
    animation-delay: calc(var(--dimension-index, 0) * ${t.t03});
  }
  
  .wellbeing-empty__dimension:nth-child(1) { --dimension-index: 0; }
  .wellbeing-empty__dimension:nth-child(2) { --dimension-index: 1; }
  .wellbeing-empty__dimension:nth-child(3) { --dimension-index: 2; }
  .wellbeing-empty__dimension:nth-child(4) { --dimension-index: 3; }
  .wellbeing-empty__dimension:nth-child(5) { --dimension-index: 4; }
  .wellbeing-empty__dimension:nth-child(6) { --dimension-index: 5; }
  
  .wellbeing-empty__dimension:hover {
    /* Apple-style lift - subtle, refined */
    transform: translateY(-2px) scale(1.02);
    box-shadow: 
      ${t.s3};
  }
  
  .wellbeing-empty__dimension-icon {
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    color: inherit;
    /* Subtle glow, not overwhelming */
    filter: ${t.ds2};
    transition: 
      transform ${t.t04} ${t.eGentle},
      filter ${t.t04} ${t.eGentle};
  }
  
  .wellbeing-empty__dimension:hover .wellbeing-empty__dimension-icon {
    /* Refined hover - not bouncy */
    transform: scale(1.08);
    filter: ${t.ds3};
  }`;
}

export function getWellbeingEmptyStyles(t: WellbeingCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
