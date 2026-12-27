/**
 * Shell, card, header, visualizer, and progress-dot styles for Voice Enrollment UI.
 *
 * @module ui/voice-enrollment/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { ENROLLMENT_DIALOG_CSS } from '../voice-enrollment-content.js';
import type { VoiceEnrollmentCssTokens } from './types.js';

export function getVoiceEnrollmentShellStyles(tokens: VoiceEnrollmentCssTokens): string {
  return getCardHeaderStyles(tokens) + getVisualizerProgressStyles(tokens);
}

function getCardHeaderStyles(tokens: VoiceEnrollmentCssTokens): string {
  return `
    .voice-enrollment-modal {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: var(--z-tooltip);
      opacity: 0;
      visibility: hidden;
      transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD},
                  visibility ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    .voice-enrollment-modal--visible {
      opacity: 1;
      visibility: visible;
    }
    
    .voice-enrollment-backdrop {
      position: absolute;
      inset: 0;
      background: ${tokens.backdropBg};
    }

    ${ENROLLMENT_DIALOG_CSS}

    .voice-enrollment-card {
      position: relative;
      background: ${tokens.cardBg};
      border: 1px solid ${tokens.borderSubtleWarm};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${tokens.cardShadow};
      max-width: clamp(336px, 90vw, 480px);
      width: calc(100% - 48px);
      max-height: calc(100vh - 48px);
      overflow: hidden;
      transform: scale(0.9) translateY(20px);
      transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
    }
    
    .voice-enrollment-modal--visible .voice-enrollment-card {
      transform: scale(1) translateY(0);
    }
    
    .voice-enrollment-header {
      padding: 24px 24px 16px;
      border-bottom: 1px solid ${tokens.borderSubtle08};
      position: relative;
    }
    
    .voice-enrollment-eyebrow {
      font-size: ${tokens.fs11};
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--color-text-secondary);
      margin-bottom: 4px;
    }
    
    .voice-enrollment-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', system-ui);
      font-size: ${tokens.fs22};
      font-weight: 600;
      color: ${tokens.textPrimary};
      margin: 0;
    }
    
    .voice-enrollment-close {
      position: absolute;
      top: 16px;
      right: 16px;
      width: 32px;
      height: 32px;
      border: none;
      background: ${tokens.bgSubtle05};
      border-radius: 50%;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${tokens.textSecondary};
      transition: background ${DURATION.FAST}ms ${EASING.STANDARD},
                  color ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .voice-enrollment-close:hover {
      background: ${tokens.bgHover10};
      color: ${tokens.textPrimary};
    }
    
    .voice-enrollment-close svg {
      width: 18px;
      height: 18px;
    }
    
    .voice-enrollment-content {
      padding: 24px;
    }
    
    .voice-enrollment-description {
      font-size: ${tokens.fs15};
      line-height: 1.6;
      color: ${tokens.textSecondary};
      margin: 0 0 24px;
    }`;
}

function getVisualizerProgressStyles(tokens: VoiceEnrollmentCssTokens): string {
  return `
    
    /* Recording visualizer */
    .voice-enrollment-visualizer {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 160px;
      margin-bottom: 24px;
    }
    
    .voice-enrollment-mic-container {
      position: relative;
      width: min(100px, 100%);
      height: 100px;
    }
    
    .voice-enrollment-mic-pulse {
      position: absolute;
      inset: -20px;
      border-radius: 50%;
      background: ${tokens.personaPrimary};
      opacity: 0;
      transform: scale(0.8);
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }
    
    .voice-enrollment-mic-pulse--active {
      opacity: 0.15;
      animation: ${tokens.micPulseAnimation};
    }
    
    @keyframes mic-pulse {
      0%, 100% { transform: scale(0.9); opacity: 0.15; }
      50% { transform: scale(1.1); opacity: 0.25; }
    }
    
    .voice-enrollment-mic-circle {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      background: ${tokens.personaPrimary};
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      transition: transform ${DURATION.FAST}ms ${EASING.SPRING},
                  box-shadow ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }
    
    .voice-enrollment-mic-circle--recording {
      box-shadow: ${tokens.recordingRingShadow};
    }
    
    .voice-enrollment-mic-circle svg {
      width: 40px;
      height: 40px;
    }
    
    /* Audio level indicator */
    .voice-enrollment-level {
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      border: 3px solid ${tokens.personaPrimary};
      opacity: 0;
      transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .voice-enrollment-level--active {
      opacity: 1;
    }
    
    /* Progress indicator */
    .voice-enrollment-progress {
      display: flex;
      gap: 8px;
      justify-content: center;
      margin-bottom: 24px;
    }
    
    .voice-enrollment-progress-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: ${tokens.bgSubtle10};
      transition: background ${DURATION.NORMAL}ms ${EASING.STANDARD},
                  transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }
    
    .voice-enrollment-progress-dot--complete {
      background: ${tokens.personaPrimary};
      transform: scale(1.1);
    }
    
    .voice-enrollment-progress-dot--current {
      background: ${tokens.personaPrimary};
      animation: ${tokens.dotPulseAnimation};
    }
    
    @keyframes dot-pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.3); }
    }`;
}
