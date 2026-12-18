/**
 * Digital Twin Profile Form, Chapter, Slider, Toggle & Value Styles (Design-Tokenized)
 *
 * @module digital-twin-profile/styles-forms
 */

import { DURATION } from '../../config/animation-constants.js';

const TWIN_PROFILE_FORM_STYLES = `
    .intro-features {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-md, 16px);
      margin-bottom: var(--space-lg, 24px);
    }

    .feature {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 8px);
      padding: var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-lg, 12px);
    }

    .feature-text {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
    }

    .intro-note {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      color: var(--color-text-muted);
    }

    /* Form Styles */
    .form-group {
      margin-bottom: var(--space-lg, 24px);
    }

    .form-group--half {
      flex: 1;
    }

    .form-row {
      display: flex;
      gap: var(--space-md, 16px);
    }

    .form-label {
      display: block;
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-base);
      font-weight: 600;
      color: var(--color-text-primary);
      margin-bottom: var(--space-xs, 4px);
    }

    .form-hint {
      display: block;
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      margin-bottom: var(--space-sm, 8px);
    }

    .form-input,
    .form-textarea {
      width: 100%;
      padding: var(--space-sm, 10px) var(--space-md, 14px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-base);
      transition: border-color ${DURATION.FAST}ms;
    }

    .form-input:focus,
    .form-textarea:focus {
      outline: none;
      border-color: var(--color-accent-primary);
    }

    .form-textarea {
      min-height: 80px;
      resize: vertical;
    }

    /* Add Button */
    .add-btn {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs, 6px);
      padding: var(--space-xs, 8px) var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 1px dashed var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-muted);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .add-btn:hover,
    .add-btn:focus-visible {
      background: var(--color-bg-tertiary);
      border-color: var(--color-accent-primary);
      color: var(--color-text-primary);
    }

    .add-btn--small {
      padding: var(--space-xs, 6px) var(--space-sm, 10px);
      font-size: var(--text-sm);
    }

    /* Chapters */
    .chapters-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 12px);
      margin-bottom: var(--space-sm, 12px);
    }

    .chapter-card {
      padding: var(--space-md, 14px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-lg, 12px);
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 8px);
    }

    .chapter-title,
    .chapter-years,
    .chapter-desc {
      width: 100%;
      padding: var(--space-xs, 8px) var(--space-sm, 12px);
      background: var(--color-bg-tertiary);
      border: 1px solid transparent;
      border-radius: var(--radius-sm, 6px);
      color: var(--color-text-primary);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
    }

    .chapter-title:focus,
    .chapter-years:focus,
    .chapter-desc:focus {
      outline: none;
      border-color: var(--color-accent-primary);
    }

    .chapter-desc {
      min-height: 60px;
      resize: none;
    }

    .chapter-remove,
    .remove-btn {
      background: none;
      border: none;
      color: var(--color-text-muted);
      cursor: pointer;
      font-size: var(--text-sm);
      padding: var(--space-xs, 4px) var(--space-sm, 8px);
      align-self: flex-end;
    }

    .chapter-remove:hover,
    .remove-btn:hover {
      color: var(--color-semantic-error);
    }

    /* Relationships & Phrases */
    .relationships-list,
    .phrases-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-xs, 8px);
      margin-bottom: var(--space-sm, 12px);
    }

    .relationship-row,
    .phrase-row {
      display: flex;
      gap: var(--space-sm, 8px);
      align-items: center;
    }

    .relationship-row input,
    .phrase-row input {
      flex: 1;
      padding: var(--space-xs, 8px) var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
    }

    .relationship-row input:focus,
    .phrase-row input:focus {
      outline: none;
      border-color: var(--color-accent-primary);
    }

    /* Emotion Grid */
    .emotion-grid {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 10px);
    }

    .emotion-input {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 10px);
    }

    .emotion-label {
      min-width: min(120px, 100%);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
    }

    .emotion-input input {
      flex: 1;
      padding: var(--space-xs, 8px) var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
    }

    /* Sliders */
    .slider-container {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 12px);
    }

    .slider-label {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      min-width: 70px;
    }

    .slider-label:last-child {
      text-align: right;
    }

    .form-slider {
      flex: 1;
      height: 6px;
      -webkit-appearance: none;
      appearance: none;
      background: var(--color-bg-secondary);
      border-radius: 3px;
      outline: none;
    }

    .form-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 18px;
      height: 18px;
      background: var(--color-accent-primary);
      border-radius: 50%;
      cursor: pointer;
    }

    .form-slider::-moz-range-thumb {
      width: 18px;
      height: 18px;
      background: var(--color-accent-primary);
      border-radius: 50%;
      cursor: pointer;
      border: none;
    }
  `;

export function getTwinProfileFormStyles(): string {
  return TWIN_PROFILE_FORM_STYLES;
}
