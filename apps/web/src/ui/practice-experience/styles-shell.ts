/**
 * Practice Experience Overlay, Header & Text Step Styles
 *
 * Verbatim CSS extracted from practice-experience.ui.ts with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module practice-experience/styles-shell
 */

import type { PracticeCssTokens } from './types.js';

function part1(t: PracticeCssTokens): string {
  return `
  .practice-experience-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-system);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    visibility: hidden;
    transition: opacity ${t.durSlow} ease, visibility ${t.durSlow} ease;
  }

  .practice-experience-overlay.open {
    opacity: 1;
    visibility: visible;
  }

  .practice-experience-backdrop {
    position: absolute;
    inset: 0;
    ${t.backdropBg}
    backdrop-filter: blur(var(--glass-blur-strong));
    -webkit-backdrop-filter: blur(var(--glass-blur-strong));
  }

  .practice-experience-container {
    position: relative;
    width: 100%;
    max-width: 600px;
    max-height: 90vh;
    margin: var(--space-4);
    background: ${t.bgElevated};
    border-radius: var(--radius-2xl, 24px);
    box-shadow: var(--shadow-2xl);
    overflow: hidden;
    transform: scale(0.95) translateY(20px);
    transition: transform ${t.durSlow} ${t.easingSpring};
    display: flex;
    flex-direction: column;
  }

  .practice-experience-overlay.open .practice-experience-container {
    transform: scale(1) translateY(0);
  }

  /* Header */
  .practice-experience-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-4) var(--space-6);
    border-bottom: 1px solid ${t.borderSubtleLow};
  }

  .practice-experience-header h2 {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fsTitle};
    font-weight: 600;
    color: ${t.textPrimary};
    margin: 0;
  }

  .practice-close-btn {
    width: 40px;
    height: 40px;
    border: none;
    background: transparent;
    cursor: pointer;
    border-radius: var(--radius-full, 9999px);
    display: flex;
    align-items: center;
    justify-content: center;
    color: ${t.textMuted};
    transition: all ${t.durFast} ease;
  }

  .practice-close-btn:hover {
    background: ${t.bgSubtle};
    color: ${t.textPrimary};
  }

  /* Progress bar */
  .practice-progress {
    height: 4px;
    background: ${t.bgSubtle};
  }

  .practice-progress-bar {
    height: 100%;
    background: ${t.accent};
    transition: width ${t.durSlow} ease;
  }

  /* Content */
`;
}

function part2(t: PracticeCssTokens): string {
  return `  .practice-experience-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-8) var(--space-6);
    display: flex;
    flex-direction: column;
    min-height: 400px;
  }

  /* Step container */
  .practice-step {
    flex: 1;
    display: flex;
    flex-direction: column;
    animation: fadeInUp ${t.durSlow} ease;
  }

  @keyframes fadeInUp {
    from {
      opacity: 0;
      transform: translateY(20px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  /* Step title */
  .practice-step-title {
    font-family: var(--font-narrative, 'EB Garamond', Georgia, serif);
    font-size: ${t.fsStepTitle};
    font-weight: 500;
    color: ${t.textPrimary};
    margin: 0 0 var(--space-3) 0;
    text-align: center;
  }

  /* Step content */
  .practice-step-content {
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsStepContent};
    line-height: 1.6;
    color: ${t.textSecondary};
    text-align: center;
    margin-bottom: var(--space-6);
  }

  /* Ferni message bubble */
  .ferni-message {
    background: linear-gradient(135deg, 
      ${t.accent} 0%, 
      ${t.personaFerni} 100%
    );
    color: white;
    padding: var(--space-4) var(--space-5);
    border-radius: var(--radius-xl, 16px);
    border-bottom-left-radius: var(--radius-sm, 4px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsBody};
    font-style: italic;
    line-height: 1.5;
    margin-bottom: var(--space-6);
    max-width: 85%;
    align-self: flex-start;
    box-shadow: var(--shadow-glow);
  }

  /* Text input area */
  .practice-textarea {
    width: 100%;
    min-height: 120px;
    padding: var(--space-4);
    border: 2px solid ${t.borderSubtleMid};
    border-radius: var(--radius-lg, 12px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsInput};
    line-height: 1.6;
    color: ${t.textPrimary};
    background: ${t.bgElevated};
    resize: none;
    transition: border-color ${t.durFast} ease, box-shadow ${t.durFast} ease;
  }

  .practice-textarea:focus {
    outline: none;
    border-color: ${t.accent};
    box-shadow: var(--shadow-glow);
  }

  .practice-textarea::placeholder {
    color: ${t.textMuted};
  }

`;
}

export function getPracticeShellStyles(t: PracticeCssTokens): string {
  return part1(t) + part2(t);
}
