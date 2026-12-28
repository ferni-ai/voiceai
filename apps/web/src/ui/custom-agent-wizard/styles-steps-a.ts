/**
 * Custom Agent Wizard Steps 1-3 Styles (Type, Form, Voice, Recording)
 *
 * @module custom-agent-wizard/styles-steps-a
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { VOICE_PICKER_CSS } from '../voice-library-picker.js';

const WIZARD_STEPS_A_STYLES = `
    /* Type Selection */
    .type-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-md, 16px);
    }

    .type-card {
      background: var(--color-bg-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-lg, 16px);
      padding: var(--space-lg, 24px);
      cursor: pointer;
      text-align: left;
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
      position: relative;
    }

    .type-card:hover {
      background: var(--color-bg-tertiary);
      border-color: var(--color-border-subtle);
    }

    .type-card--selected {
      border-color: var(--color-accent-primary);
      background: var(--color-accent-subtle);
    }

    .type-icon {
      margin-bottom: var(--space-sm, 8px);
      color: var(--color-accent-text);
    }

    .type-card--selected .type-icon {
      color: var(--color-accent-text);
    }

    .type-name {
      font-size: var(--text-lg);
      font-weight: 600;
      margin: 0 0 var(--space-xs, 4px);
      color: var(--color-text-primary);
    }

    .type-description {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 0 0 var(--space-sm, 8px);
      line-height: 1.4;
    }

    .type-features {
      list-style: none;
      padding: 0;
      margin: 0;
      font-size: var(--text-xs);
      color: var(--color-text-dimmed);
    }

    .type-features li {
      padding-left: 1em;
      position: relative;
    }

    .type-features li::before {
      content: '•';
      position: absolute;
      left: 0;
      color: var(--color-accent-text);
    }

    .type-selected-indicator {
      position: absolute;
      top: var(--space-sm);
      right: var(--space-sm);
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: var(--color-accent-primary);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-on-accent);
      opacity: 0;
      transform: scale(0.5);
      transition: all ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .type-card--selected .type-selected-indicator {
      opacity: 1;
      transform: scale(1);
    }

    /* Form Elements */
    .form-group {
      margin-bottom: var(--space-lg, 24px);
    }

    .form-label {
      display: block;
      font-size: var(--text-base);
      font-weight: 500;
      color: var(--color-text-primary);
      margin-bottom: var(--space-xs, 4px);
    }

    .form-input {
      width: 100%;
      padding: var(--space-sm, 12px) var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-size: var(--text-base);
      transition: all ${DURATION.FAST}ms;
    }

    .form-input:focus {
      outline: 2px solid var(--color-utility-focus-ring);
      outline-offset: 1px;
      border-color: var(--color-accent-primary);
    }

    .form-textarea {
      resize: vertical;
      min-height: 100px;
    }

    .form-hint {
      display: block;
      font-size: var(--text-xs);
      color: var(--color-text-dimmed);
      margin-top: var(--space-xs, 4px);
    }

    .icon-picker {
      display: flex;
      gap: var(--space-xs, 4px);
      flex-wrap: wrap;
    }

    .icon-option {
      width: 40px;
      height: 40px;
      border-radius: var(--radius-md, 8px);
      border: 2px solid transparent;
      background: var(--color-bg-secondary);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-muted);
    }

    .icon-option:hover {
      background: var(--color-bg-tertiary);
      color: var(--color-accent-text);
    }

    .icon-option--selected {
      border-color: var(--color-accent-primary);
      background: var(--color-accent-glow);
      color: var(--color-accent-text);
    }

    /* Voice Options */
    .voice-options {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--space-md, 16px);
      margin-bottom: var(--space-xl, 32px);
    }

    .voice-option {
      background: var(--color-bg-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-lg, 16px);
      padding: var(--space-md, 16px);
      cursor: pointer;
      text-align: center;
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .voice-option:hover {
      background: var(--color-bg-tertiary);
      border-color: var(--color-border-subtle);
    }

    .voice-option--selected {
      border-color: var(--color-accent-primary);
      background: var(--color-accent-subtle);
    }

    .voice-option-icon {
      margin-bottom: var(--space-sm, 8px);
      color: var(--color-text-muted);
    }

    .voice-option--selected .voice-option-icon {
      color: var(--color-accent-text);
    }

    .voice-option-content h3 {
      font-size: var(--text-base);
      font-weight: 600;
      margin: 0 0 var(--space-xs, 4px);
      color: var(--color-text-primary);
    }

    .voice-option-content p {
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      margin: 0;
    }

    /* Recording UI */
    .recording-area {
      text-align: center;
      padding: var(--space-xl, 32px);
    }

    .recording-circle {
      width: 80px;
      height: 80px;
      border-radius: 50%;
      background: var(--color-bg-tertiary);
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 0 auto var(--space-lg, 24px);
      color: var(--color-text-muted);
      transition: all ${DURATION.NORMAL}ms;
    }

    .recording-circle.recording {
      background: var(--color-semantic-error-tint);
      color: var(--color-semantic-error);
      animation: pulse var(--duration-glacial) infinite;
    }

    @keyframes pulse {
      0%, 100% { transform: scale(1); opacity: 1; }
      50% { transform: scale(1.06); opacity: 0.78; }
    }

    .recording-btn {
      padding: var(--space-sm, 12px) var(--space-lg, 24px);
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      border: none;
      border-radius: var(--radius-full, 999px);
      font-size: var(--text-base);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.NORMAL}ms;
    }

    .recording-btn:hover {
      filter: brightness(1.1);
    }

    .recording-btn--stop {
      background: var(--color-semantic-error);
    }

    .recording-hint {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin-top: var(--space-sm, 8px);
    }

    ${VOICE_PICKER_CSS}
  `;

export function getWizardStepsAStyles(): string {
  return WIZARD_STEPS_A_STYLES;
}
