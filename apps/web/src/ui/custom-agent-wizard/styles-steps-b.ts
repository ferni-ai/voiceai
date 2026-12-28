/**
 * Custom Agent Wizard Steps 3-5 Styles (Uploads, Voice Cards, Personality)
 *
 * @module custom-agent-wizard/styles-steps-b
 */

import { DURATION } from '../../config/animation-constants.js';

const WIZARD_STEPS_B_STYLES = `
    .recorded-preview {
      margin-top: var(--space-lg, 24px);
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-md, 8px);
    }

    .recorded-preview audio {
      width: 100%;
      margin-bottom: var(--space-sm, 8px);
    }

    .preview-action {
      background: none;
      border: none;
      color: var(--color-accent-text);
      font-size: var(--text-sm);
      cursor: pointer;
    }

    .upload-alternative {
      margin-top: var(--space-lg, 24px);
      text-align: center;
    }

    .divider-text {
      color: var(--color-text-dimmed);
      font-size: var(--text-sm);
    }

    .upload-btn {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      margin-top: var(--space-sm, 8px);
      padding: var(--space-sm, 8px) var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 1px dashed var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-muted);
      font-size: var(--text-sm);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .upload-btn:hover {
      border-color: var(--color-accent-primary);
      color: var(--color-accent-text);
    }

    /* Voice Library */
    .voice-grid {
      display: grid;
      gap: var(--space-sm, 8px);
    }

    .voice-card {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      text-align: left;
      transition: all ${DURATION.NORMAL}ms;
    }

    .voice-card:hover {
      background: var(--color-bg-tertiary);
    }

    .voice-card--selected {
      border-color: var(--color-accent-primary);
    }

    .voice-avatar {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: var(--color-bg-tertiary);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-muted);
    }

    .voice-info {
      flex: 1;
    }

    .voice-name {
      font-size: var(--text-base);
      font-weight: 600;
      margin: 0 0 var(--space-2xs, 2px);
      color: var(--color-text-primary);
    }

    .voice-description {
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 0 0 var(--space-xs, 4px);
    }

    .voice-tags {
      display: flex;
      gap: var(--space-xs, 4px);
    }

    .voice-tag {
      font-size: var(--text-2xs);
      padding: 2px 6px;
      background: var(--tonal-surface-1);
      border-radius: var(--radius-sm, 4px);
      color: var(--color-text-dimmed);
    }

    .voice-preview-btn {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: none;
      background: var(--color-bg-tertiary);
      color: var(--color-text-muted);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all ${DURATION.FAST}ms;
    }

    .voice-preview-btn:hover {
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
    }

    .voice-skip-message {
      text-align: center;
      color: var(--color-text-muted);
      padding: var(--space-xl, 32px);
    }

    /* Personality Sliders */
    .personality-sliders {
      display: grid;
      gap: var(--space-lg, 24px);
      margin-bottom: var(--space-xl, 32px);
    }

    .slider-group {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs, 4px);
    }

    .slider-label {
      display: flex;
      justify-content: space-between;
      font-size: var(--text-base);
      color: var(--color-text-primary);
    }

    .slider-value {
      color: var(--color-accent-text);
      font-weight: 500;
    }

    .personality-slider {
      width: 100%;
      height: 6px;
      border-radius: 3px;
      background: var(--color-bg-secondary);
      appearance: none;
      cursor: pointer;
    }

    .personality-slider::-webkit-slider-thumb {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: var(--color-accent-primary);
      border: none;
      appearance: none;
      cursor: pointer;
      box-shadow: var(--shadow-sm);
    }

    .slider-labels {
      display: flex;
      justify-content: space-between;
      font-size: var(--text-2xs);
      color: var(--color-text-dimmed);
    }

    /* Traits */
    .traits-grid {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-xs, 4px);
    }

    .trait-chip {
      padding: var(--space-xs, 6px) var(--space-sm, 12px);
      border-radius: var(--radius-full, 999px);
      border: 1px solid var(--color-border-subtle);
      background: transparent;
      color: var(--color-text-muted);
      font-size: var(--text-sm);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .trait-chip:hover {
      border-color: var(--color-accent-primary);
      color: var(--color-accent-text);
    }

    .trait-chip--selected {
      background: var(--color-accent-primary);
      border-color: var(--color-accent-primary);
      color: var(--color-text-on-accent);
    }

    /* Profile Options */
    .profile-options {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--space-sm, 8px);
    }

    .profile-option {
      padding: var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      text-align: center;
      transition: all ${DURATION.NORMAL}ms;
    }

    .profile-option:hover {
      background: var(--color-bg-tertiary);
    }

    .profile-option--selected {
      border-color: var(--color-accent-primary);
    }

    .profile-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: var(--space-xs, 4px);
      color: var(--color-text-muted);
    }

    .profile-option--selected .profile-icon {
      color: var(--color-accent-text);
    }

    .profile-name {
      font-size: var(--text-base);
      font-weight: 600;
      color: var(--color-text-primary);
      display: block;
    }

    .profile-desc {
      font-size: var(--text-2xs);
      color: var(--color-text-muted);
    }
  `;

export function getWizardStepsBStyles(): string {
  return WIZARD_STEPS_B_STYLES;
}
