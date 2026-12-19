import { DURATION, EASING } from '../../config/animation-constants.js';
import type { ProfessionalTasksCssTokens } from './types.js';

function getOverlayAndHeaderStyles(t: ProfessionalTasksCssTokens): string {
  return `
  .professional-tasks-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal); /* the layer every dialog shares: the last opened is on top */
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4);
  }

  .professional-tasks-backdrop {
    position: absolute;
    inset: 0;
    background: ${t.cBackdrop};
  }

  .professional-tasks-modal {
    position: relative;
    width: 100%;
    max-width: clamp(420px, 90vw, 600px);
    max-height: 85vh;
    background: ${t.cBgElevated};
    border: 1px solid ${t.cBorderSubtle};
    border-radius: var(--radius-xl, 20px);
    box-shadow: ${t.shadowModal};
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transform: scale(0.95);
    opacity: 0;
    transition: transform ${DURATION.SLOW}ms ${EASING.SPRING},
                opacity ${DURATION.SLOW}ms ${EASING.GENTLE};
  }

  .professional-tasks-modal.visible {
    transform: scale(1);
    opacity: 1;
  }

  .professional-tasks-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-4) var(--space-5);
    border-bottom: 1px solid var(--color-border);
  }

  .professional-tasks-title {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }

  .professional-tasks-eyebrow {
    font-size: ${t.fs070};
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-text-muted);
    font-weight: 600;
  }

  .professional-tasks-name {
    font-family: var(--font-display);
    font-size: ${t.fs125};
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0;
  }

  .professional-close-btn {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-full);
    background: transparent;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-muted);
    transition: all ${DURATION.FAST}ms ease;
  }

  .professional-close-btn:hover {
    background: var(--color-background-hover);
    color: var(--color-text-primary);
  }
`;
}

function getSectionAndSkillStyles(t: ProfessionalTasksCssTokens): string {
  return `
  .professional-tasks-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-5);
  }

  .professional-section {
    margin-bottom: var(--space-6);
  }

  .professional-section-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-3);
  }

  .professional-section-title {
    font-family: var(--font-display);
    font-size: ${t.fs100};
    font-weight: 600;
    color: var(--color-text-primary);
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .professional-section-title svg {
    color: var(--color-accent);
  }

  .professional-add-btn {
    font-size: ${t.fs080};
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-lg);
    background: var(--color-accent);
    color: var(--color-text-on-accent);
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    transition: all ${DURATION.FAST}ms ease;
  }

  .professional-add-btn:hover {
    background: var(--color-accent-hover);
    transform: translateY(-1px);
  }

  .professional-empty-state {
    text-align: center;
    padding: var(--space-6);
    background: var(--color-background-subtle);
    border-radius: var(--radius-xl);
    border: 2px dashed var(--color-border);
  }

  .professional-empty-icon {
    width: 48px;
    height: 48px;
    margin: 0 auto var(--space-3);
    color: var(--color-text-muted);
  }

  .professional-empty-title {
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2);
  }

  .professional-empty-text {
    font-size: ${t.fs090};
    color: var(--color-text-muted);
    margin: 0;
  }

  .professional-skills-grid {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .professional-skill-tag {
    background: linear-gradient(135deg, var(--color-accent-light), var(--color-background-subtle));
    border-radius: var(--radius-full);
    padding: var(--space-2) var(--space-3);
    font-size: ${t.fs085};
    color: var(--color-text-primary);
    border: 1px solid var(--color-border);
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  .professional-skill-tag svg {
    width: 14px;
    height: 14px;
    color: var(--color-accent);
  }

  .professional-skill-tag .skill-actions {
    display: flex;
    gap: var(--space-1);
    margin-left: var(--space-1);
  }

  .professional-skill-tag .skill-action-btn {
    background: none;
    border: none;
    padding: 2px;
    cursor: pointer;
    color: var(--color-text-muted);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-sm);
    transition: all ${DURATION.FAST}ms ease;
  }

  .professional-skill-tag .skill-action-btn:hover {
    background: var(--color-background-hover);
    color: var(--color-text-primary);
  }

  .professional-skill-tag .skill-action-btn.delete:hover {
    color: var(--color-semantic-error);
  }
`;
}

export function getProfessionalTasksShellStyles(t: ProfessionalTasksCssTokens): string {
  return getOverlayAndHeaderStyles(t) + getSectionAndSkillStyles(t);
}
