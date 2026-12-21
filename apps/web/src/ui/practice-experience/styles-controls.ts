/**
 * Practice Experience Breathing, Completion & Navigation Styles
 *
 * Verbatim CSS extracted from practice-experience.ui.ts with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module practice-experience/styles-controls
 */

import type { PracticeCssTokens } from './types.js';

function part1(t: PracticeCssTokens): string {
  return `  /* Breathing exercise */
  .practice-breathing {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    flex: 1;
    padding: var(--space-8) 0;
  }

  .breathing-circle {
    width: 160px;
    height: 160px;
    border-radius: 50%;
    background: linear-gradient(135deg, 
      ${t.accent} 0%, 
      ${t.personaFerni} 100%
    );
    display: flex;
    align-items: center;
    justify-content: center;
    transition: transform ${t.durBreath} ease-in-out;
    box-shadow: ${t.shadowBreath};
  }

  .breathing-circle.inhale {
    transform: scale(1.3);
  }

  .breathing-circle.exhale {
    transform: scale(0.9);
  }

  .breathing-circle.hold {
    transform: scale(1.3);
  }

  .breathing-instruction {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fsTitle};
    font-weight: 500;
    color: white;
    text-transform: capitalize;
  }

  .breathing-timer {
    margin-top: var(--space-6);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsTimer};
    color: ${t.textMuted};
  }

  /* Completion */
  .practice-completion {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    flex: 1;
    padding: var(--space-8) 0;
  }

  .completion-icon {
    width: 80px;
    height: 80px;
    border-radius: 50%;
    background: linear-gradient(135deg, 
      ${t.accent} 0%, 
      ${t.personaFerni} 100%
    );
    display: flex;
    align-items: center;
    justify-content: center;
    color: white;
    margin-bottom: var(--space-6);
    animation: completionPulse ${t.durPulse} ease infinite;
  }

  @keyframes completionPulse {
    0%, 100% { box-shadow: ${t.shadowPulseStart}; }
    50% { box-shadow: ${t.shadowPulseMid}; }
  }

  /* Navigation */
  .practice-navigation {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: var(--space-4) var(--space-6);
    border-top: 1px solid ${t.borderSubtleLow};
    background: ${t.bgElevated};
  }

`;
}

function part2(t: PracticeCssTokens): string {
  return `  .practice-nav-btn {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5);
    border: none;
    border-radius: var(--radius-full, 9999px);
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsBody};
    font-weight: 500;
    cursor: pointer;
    transition: all ${t.durFast} ease;
  }

  .practice-nav-btn.secondary {
    background: transparent;
    color: ${t.textMuted};
  }

  .practice-nav-btn.secondary:hover {
    background: ${t.bgSubtle};
    color: ${t.textPrimary};
  }

  .practice-nav-btn.primary {
    background: ${t.accent};
    color: var(--color-text-on-accent);
  }

  .practice-nav-btn.primary:hover {
    background: ${t.personaFerni};
    transform: translateX(4px);
  }

  .practice-nav-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }

  /* Voice mode banner */
  .voice-mode-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    background: linear-gradient(135deg, 
      ${t.accent} 0%, 
      ${t.personaFerni} 100%
    );
    color: white;
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsTimer};
  }

  .voice-mode-banner button {
    ${t.whiteAlphaMid}
    border: none;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-full, 9999px);
    color: white;
    font-size: ${t.fsSmall};
    font-weight: 500;
    cursor: pointer;
    margin-left: var(--space-2);
    transition: background ${t.durFast} ease;
  }

  .voice-mode-banner button:hover {
    ${t.whiteAlphaHigh}
  }

  /* Skip to voice button */
  .skip-to-voice-btn {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
    background: transparent;
    border: 1px solid ${t.borderSubtleHigh};
    border-radius: var(--radius-full, 9999px);
    color: ${t.textMuted};
    font-family: var(--font-body, Inter, sans-serif);
    font-size: ${t.fsSmall};
    cursor: pointer;
    transition: all ${t.durFast} ease;
    margin-top: var(--space-4);
  }

  .skip-to-voice-btn:hover {
    border-color: ${t.accent};
    color: ${t.accent};
  }
`;
}

export function getPracticeControlStyles(t: PracticeCssTokens): string {
  return part1(t) + part2(t);
}
