/**
 * Prompt, timer, quality bar, button, status, and enrolled-view styles for Voice Enrollment UI.
 *
 * @module ui/voice-enrollment/styles-states
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { VoiceEnrollmentCssTokens } from './types.js';

export function getVoiceEnrollmentStatesStyles(tokens: VoiceEnrollmentCssTokens): string {
  return getPromptButtonStyles(tokens) + getStatusEnrolledStyles(tokens);
}

function getPromptButtonStyles(tokens: VoiceEnrollmentCssTokens): string {
  return `
    
    /* Prompt text */
    .voice-enrollment-prompt {
      text-align: center;
      font-size: ${tokens.fs14};
      color: ${tokens.textSecondary};
      min-height: 40px;
      margin-bottom: 16px;
    }
    
    .voice-enrollment-prompt em {
      font-style: italic;
      color: ${tokens.textMuted};
    }
    
    /* Timer */
    .voice-enrollment-timer {
      text-align: center;
      font-size: ${tokens.fs32};
      font-weight: 300;
      font-family: var(--font-mono, 'JetBrains Mono', monospace);
      color: var(--color-text-secondary);
      margin-bottom: 24px;
      opacity: 0;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }
    
    .voice-enrollment-timer--visible {
      opacity: 1;
    }
    
    /* Quality indicator */
    .voice-enrollment-quality {
      display: flex;
      align-items: center;
      gap: 8px;
      justify-content: center;
      font-size: ${tokens.fs13};
      color: ${tokens.textMuted};
      margin-bottom: 16px;
    }
    
    .voice-enrollment-quality-bar {
      width: min(100px, 100%);
      height: 4px;
      background: ${tokens.bgSubtle10};
      border-radius: 2px;
      overflow: hidden;
    }
    
    .voice-enrollment-quality-fill {
      height: 100%;
      background: ${tokens.personaPrimary};
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    /* Buttons */
    .voice-enrollment-actions {
      display: flex;
      gap: 12px;
    }
    
    .voice-enrollment-btn {
      flex: 1;
      padding: 14px 20px;
      border-radius: 12px;
      font-size: ${tokens.fs15};
      font-weight: 600;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      border: none;
    }
    
    .voice-enrollment-btn--primary {
      background: ${tokens.personaPrimary};
      color: white;
    }
    
    .voice-enrollment-btn--primary:hover:not(:disabled) {
      background: ${tokens.personaSecondary};
      transform: translateY(-1px);
    }
    
    .voice-enrollment-btn--primary:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    
    .voice-enrollment-btn--secondary {
      background: ${tokens.bgSubtle05};
      color: ${tokens.textSecondary};
    }
    
    .voice-enrollment-btn--secondary:hover {
      background: ${tokens.bgHover10};
    }
    
    .voice-enrollment-btn--danger {
      background: transparent;
      color: ${tokens.destructive};
    }
    
    .voice-enrollment-btn--danger:hover {
      background: ${tokens.dangerHoverBg};
    }`;
}

function getStatusEnrolledStyles(tokens: VoiceEnrollmentCssTokens): string {
  return `
    
    /* Status messages */
    .voice-enrollment-status {
      text-align: center;
      padding: 40px 20px;
    }
    
    .voice-enrollment-status-icon {
      width: 64px;
      height: 64px;
      margin: 0 auto 16px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    
    .voice-enrollment-status-icon--success {
      background: ${tokens.personaPrimary};
      color: white;
    }
    
    .voice-enrollment-status-icon--error {
      background: ${tokens.destructive};
      color: white;
    }
    
    .voice-enrollment-status-icon--info {
      background: ${tokens.warning};
      color: white;
    }
    
    .voice-enrollment-status-icon svg {
      width: 32px;
      height: 32px;
    }
    
    .voice-enrollment-status-title {
      font-size: ${tokens.fs20};
      font-weight: 600;
      color: ${tokens.textPrimary};
      margin: 0 0 8px;
    }
    
    .voice-enrollment-status-message {
      font-size: ${tokens.fs14};
      color: ${tokens.textSecondary};
      margin: 0 0 24px;
    }
    
    /* Already enrolled view */
    .voice-enrollment-enrolled {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 20px;
    }
    
    .voice-enrollment-enrolled-stats {
      display: flex;
      gap: 24px;
      margin-bottom: 24px;
    }
    
    .voice-enrollment-stat {
      text-align: center;
    }
    
    .voice-enrollment-stat-value {
      font-size: ${tokens.fs24};
      font-weight: 600;
      color: var(--color-text-secondary);
    }
    
    .voice-enrollment-stat-label {
      font-size: ${tokens.fs12};
      color: ${tokens.textMuted};
    }
  `;
}
