/** Journal prompt "Write in Chronicle" action styles for Trust Dashboard. */

export const PROMPT_WRITE_STYLES = `
    .prompt-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-3);
      margin-top: var(--space-3);
    }
    .prompt-difficulty {
      font-size: var(--text-xs);
      color: var(--color-text-muted);
    }
    .prompt-write-btn {
      min-height: var(--tap-target-min, 44px);
      padding: var(--space-2) var(--space-4);
      border: none;
      border-radius: var(--radius-full);
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      font-family: var(--font-body);
      font-size: var(--text-xs);
      font-weight: var(--font-weight-semibold);
      cursor: pointer;
    }
    .prompt-write-btn:hover,
    .prompt-write-btn:focus-visible {
      opacity: 0.9;
    }
`;
