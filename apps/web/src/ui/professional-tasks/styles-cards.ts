import { DURATION } from '../../config/animation-constants.js';
import type { ProfessionalTasksCssTokens } from './types.js';

function getDomainAndTaskStyles(t: ProfessionalTasksCssTokens): string {
  return `
  .professional-domain-card {
    background: var(--color-background-subtle);
    border-radius: var(--radius-lg);
    padding: var(--space-4);
    margin-bottom: var(--space-3);
    border-left: 4px solid var(--color-accent);
    position: relative;
  }

  .professional-domain-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .professional-domain-title {
    font-family: var(--font-display);
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-1);
  }

  .professional-domain-description {
    font-size: ${t.fs090};
    color: var(--color-text-muted);
    margin: 0;
  }

  .professional-domain-actions {
    display: flex;
    gap: var(--space-1);
    flex-shrink: 0;
  }

  .professional-domain-action-btn {
    background: none;
    border: none;
    padding: var(--space-1);
    cursor: pointer;
    color: var(--color-text-muted);
    border-radius: var(--radius-sm);
    transition: all ${DURATION.FAST}ms ease;
  }

  .professional-domain-action-btn:hover {
    background: var(--color-background-hover);
    color: var(--color-text-primary);
  }

  .professional-domain-action-btn.delete:hover {
    color: var(--color-semantic-error);
  }

  .professional-task-card {
    background: var(--color-background-subtle);
    border-radius: var(--radius-lg);
    padding: var(--space-3) var(--space-4);
    margin-bottom: var(--space-2);
    display: flex;
    align-items: center;
    gap: var(--space-3);
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ease;
  }

  .professional-task-card:hover {
    background: var(--color-background-hover);
    transform: translateX(4px);
  }

  .professional-task-icon {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-lg);
    background: var(--color-accent-light);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-accent);
    flex-shrink: 0;
  }

  .professional-task-info {
    flex: 1;
    min-width: 0;
  }

  .professional-task-name {
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-1);
  }

  .professional-task-description {
    font-size: ${t.fs085};
    color: var(--color-text-muted);
    margin: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .professional-task-arrow {
    color: var(--color-text-muted);
    flex-shrink: 0;
  }
`;
}

function getQuickActionAndResponsiveStyles(t: ProfessionalTasksCssTokens): string {
  return `
  .professional-quick-actions {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: var(--space-3);
  }

  .professional-quick-action {
    background: var(--color-background-subtle);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    padding: var(--space-4);
    text-align: center;
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ease;
  }

  .professional-quick-action:hover {
    background: var(--color-background-hover);
    border-color: var(--color-accent);
    transform: translateY(-2px);
  }

  .professional-quick-action-icon {
    width: 32px;
    height: 32px;
    margin: 0 auto var(--space-2);
    color: var(--color-accent);
  }

  .professional-quick-action-label {
    font-size: ${t.fs090};
    font-weight: 500;
    color: var(--color-text-primary);
  }

  /* Mobile Responsiveness */
  @media (max-width: 640px) {
    .professional-tasks-overlay {
      padding: 0;
    }

    .professional-tasks-modal {
      max-width: 100%;
      max-height: 100%;
      border-radius: 0;
    }

    .professional-tasks-header {
      padding: var(--space-3) var(--space-4);
    }

    .professional-tasks-content {
      padding: var(--space-4);
    }

    .professional-section-header {
      flex-direction: column;
      align-items: flex-start;
      gap: var(--space-2);
    }

    .professional-add-btn {
      width: 100%;
      justify-content: center;
    }

    .professional-quick-actions {
      grid-template-columns: 1fr;
    }

    .professional-skills-grid {
      gap: var(--space-2);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .professional-tasks-modal {
      transition: none;
    }
  }
`;
}

export function getProfessionalTasksCardsStyles(t: ProfessionalTasksCssTokens): string {
  return getDomainAndTaskStyles(t) + getQuickActionAndResponsiveStyles(t);
}
