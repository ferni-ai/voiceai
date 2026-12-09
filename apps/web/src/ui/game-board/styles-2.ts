export const GAME_BOARD_STYLES_2 = `
  .word-turn {
    text-align: center;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    padding: var(--space-sm);
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-md);
  }

  .story-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .story-chapter {
    padding: var(--space-sm);
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    line-height: 1.5;
    max-height: 150px;
    overflow-y: auto;
  }

  .story-progress {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    font-size: var(--text-xs);
    color: var(--color-text-muted);
  }

  .story-progress svg {
    width: 16px;
    height: 16px;
    color: var(--color-accent-primary);
  }

  .wyr-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .wyr-options {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .wyr-option {
    padding: var(--space-md);
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    text-align: center;
    border: 2px solid transparent;
    transition: border-color var(--duration-fast);
  }

  .wyr-option.selected {
    border-color: var(--color-accent-primary);
    background: var(--color-accent-primary-10);
  }

  .wyr-or {
    text-align: center;
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
  }

  .wyr-round {
    text-align: center;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .generic-game-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
    align-items: center;
    padding: var(--space-md);
  }

  .generic-game-prompt {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
    text-align: center;
    font-style: italic;
    padding: var(--space-md);
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    width: 100%;
  }

  .generic-game-status {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    text-align: center;
    padding: var(--space-sm);
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-md);
  }

  .game-complete {
    text-align: center;
    padding: var(--space-lg);
  }

  .game-complete svg {
    width: 48px;
    height: 48px;
    color: var(--color-semantic-success);
    margin-bottom: var(--space-sm);
  }

  .game-complete-text {
    font-size: var(--text-md);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  @keyframes fadeIn {
    from {
      opacity: 0;
      transform: scale(0.9);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }

  @keyframes pulse {
    0%, 100% {
      transform: scale(1);
    }
    50% {
      transform: scale(1.05);
    }
  }

  .game-board-container.disconnected {
    border-color: var(--color-semantic-error);
    opacity: 0.85;
  }

  .game-board-container.stale {
    border-color: var(--color-semantic-warning);
  }

  .game-connection-banner {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-sm) var(--space-md);
    margin-bottom: var(--space-md);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    animation: fadeIn var(--duration-normal) ease-out;
  }

  .game-connection-banner--error {
    background: var(--color-semantic-error-bg, rgba(239, 68, 68, 0.1));
    color: var(--color-semantic-error);
    border: 1px solid var(--color-semantic-error);
  }

  .game-connection-banner--warning {
    background: var(--color-semantic-warning-bg, rgba(245, 158, 11, 0.1));
    color: var(--color-semantic-warning);
    border: 1px solid var(--color-semantic-warning);
  }

  .game-connection-banner svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
  }

  .game-abandoned {
    text-align: center;
    padding: var(--space-lg);
    color: var(--color-text-muted);
  }

  .game-abandoned-icon {
    margin-bottom: var(--space-md);
    color: var(--color-text-dimmed);
  }

  .game-abandoned-text {
    font-size: var(--text-md);
    margin-bottom: var(--space-sm);
  }

  .game-abandoned-subtext {
    font-size: var(--text-sm);
    color: var(--color-text-dimmed);
  }

  @media (prefers-reduced-motion: reduce) {
    .game-board-container {
      transition: opacity var(--duration-fast);
    }

    .ttt-cell.winning,
    .word-chain-item,
    .game-connection-banner {
      animation: none;
    }
  }
`;
