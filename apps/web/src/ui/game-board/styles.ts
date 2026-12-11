export const GAME_BOARD_STYLES = `
  .game-board-container {
    position: fixed;
    bottom: var(--space-xl);
    right: var(--space-xl);
    z-index: var(--z-floating);
    background: var(--color-bg-elevated);
    border-radius: var(--radius-xl);
    padding: var(--space-lg);
    box-shadow: var(--shadow-lg);
    border: 1px solid var(--color-border-subtle);
    min-width: 280px;
    max-width: 360px;
    opacity: 0;
    transform: translateY(20px) scale(0.95);
    pointer-events: none;
    transition: opacity var(--duration-normal) var(--ease-out),
                transform var(--duration-normal) var(--ease-out);
  }

  .game-board-container.visible {
    opacity: 1;
    transform: translateY(0) scale(1);
    pointer-events: auto;
  }

  .game-board-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-md);
    padding-bottom: var(--space-sm);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .game-board-title {
    font-size: var(--text-md);
    font-weight: 600;
    color: var(--color-text-primary);
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .game-board-title svg {
    width: 20px;
    height: 20px;
    color: var(--color-accent-primary);
  }

  .game-board-status {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    padding: var(--space-2xs) var(--space-sm);
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-full);
  }

  .game-board-close {
    background: none;
    border: none;
    padding: var(--space-xs);
    cursor: pointer;
    color: var(--color-text-muted);
    border-radius: var(--radius-md);
    transition: background var(--duration-fast);
  }

  .game-board-close:hover {
    background: var(--color-bg-tertiary);
  }

  .game-board-close:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .game-board-close svg {
    width: 18px;
    height: 18px;
  }

  .ttt-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-xs);
    aspect-ratio: 1;
    margin-bottom: var(--space-md);
  }

  .ttt-cell {
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    justify-content: center;
    aspect-ratio: 1;
    transition: background var(--duration-fast);
  }

  .ttt-cell svg {
    width: 60%;
    height: 60%;
  }

  .ttt-cell.x svg {
    color: var(--color-accent-primary);
  }

  .ttt-cell.o svg {
    color: var(--color-semantic-warning);
  }

  .ttt-cell.winning {
    background: var(--color-semantic-success-bg);
    animation: pulse var(--timing-slow) ease-in-out;
  }

  .ttt-turn-indicator {
    text-align: center;
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .ttt-turn-indicator strong {
    color: var(--color-text-primary);
  }

  .twenty-q-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .twenty-q-progress {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .twenty-q-progress-bar {
    flex: 1;
    height: 8px;
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-full);
    overflow: hidden;
  }

  .twenty-q-progress-fill {
    height: 100%;
    background: var(--color-accent-primary);
    border-radius: var(--radius-full);
    transition: width var(--duration-normal) var(--ease-out);
  }

  .twenty-q-count {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    white-space: nowrap;
  }

  .twenty-q-history {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
    max-height: 120px;
    overflow-y: auto;
  }

  .twenty-q-answer {
    display: flex;
    align-items: center;
    gap: var(--space-2xs);
    padding: var(--space-2xs) var(--space-sm);
    border-radius: var(--radius-full);
    font-size: var(--text-xs);
  }

  .twenty-q-answer.yes {
    background: var(--color-semantic-success-bg);
    color: var(--color-semantic-success);
  }

  .twenty-q-answer.no {
    background: var(--color-semantic-error-bg);
    color: var(--color-semantic-error);
  }

  .twenty-q-answer.maybe {
    background: var(--color-semantic-warning-bg);
    color: var(--color-semantic-warning);
  }

  .twenty-q-answer svg {
    width: 12px;
    height: 12px;
  }

  .word-chain-container {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .word-chain {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
    align-items: center;
    max-height: 150px;
    overflow-y: auto;
  }

  .word-chain-item {
    padding: var(--space-xs) var(--space-sm);
    background: var(--color-bg-secondary);
    border-radius: var(--radius-md);
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    animation: fadeIn var(--duration-normal) var(--ease-out);
  }

  .word-chain-item.current {
    background: var(--color-accent-primary);
    color: var(--color-text-on-accent);
    font-weight: 600;
  }

  .word-chain-item.player {
    border: 2px solid var(--color-accent-primary);
  }

  .word-chain-item.ai {
    border: 2px solid var(--color-persona-ferni);
  }

  .word-chain-arrow {
    color: var(--color-text-muted);
  }`;
