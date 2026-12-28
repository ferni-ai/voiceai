/**
 * Conversation Memory Footer, Skeleton, Error & Motion Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module conversation-memory/styles-states
 */

import type { MemoryCssTokens } from './types.js';

function part1(t: MemoryCssTokens): string {
  return `  /* Footer */
  .memory-modal__footer {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-top: 1px solid ${t.borderSubtle};
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-shrink: 0;
  }
  
  .memory-modal__footer-info {
    font-size: ${t.fs13};
    color: ${t.textMuted};
  }
  
  .memory-btn {
    padding: var(--space-3, 12px) var(--space-5, 20px);
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fs15};
    font-weight: 500;
    cursor: pointer;
    transition: all ${t.durFast} ease;
    border: none;
    background: ${t.bgSubtle05};
    color: ${t.textPrimary};
  }
  
  .memory-btn:hover {
    background: ${t.bgHover10};
  }
  
  /* Loading Skeleton */
  .memory-stats-loading {
    display: flex;
    gap: var(--space-4, 16px);
  }
  
  .memory-stat-skeleton {
    flex: 1;
    text-align: center;
    padding: var(--space-2, 8px);
  }
  
  .memory-skeleton {
    background: linear-gradient(90deg, 
      ${t.skeletonBgA} 25%,
      ${t.skeletonBgB} 50%,
      ${t.skeletonBgA} 75%
    );
    background-size: 200% 100%;
    animation: memory-shimmer ${t.durShimmer} infinite;
    border-radius: var(--radius-sm, 4px);
  }
  
  .memory-skeleton--value {
    height: 28px;
    width: 40px;
    margin: 0 auto var(--space-1, 4px);
    border-radius: var(--radius-md, 8px);
  }
  
  .memory-skeleton--label {
    height: 14px;
    width: 70px;
    margin: 0 auto;
  }
  
  @keyframes memory-shimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }
  
`;
}

function part2(t: MemoryCssTokens): string {
  return `  /* Demo Mode Banner */
  .memory-demo-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
    width: 100%;
    padding: var(--space-2, 8px) var(--space-3, 12px);
    margin-bottom: var(--space-3, 12px);
    background: linear-gradient(90deg, 
      ${t.demoGradA} 0%,
      ${t.detailIconBg} 100%
    );
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fs12};
    color: ${t.peter};
  }
  
  .memory-demo-banner__icon {
    width: 16px;
    height: 16px;
    opacity: 0.7;
  }
  
  .memory-demo-banner__icon svg {
    width: 100%;
    height: 100%;
  }
  
  .memory-demo-banner__text {
    font-weight: 500;
  }
  
  /* Error State */
  .memory-error {
    text-align: center;
    padding: var(--space-8, 32px) var(--space-4, 16px);
    color: ${t.textSecondary};
  }
  
  .memory-error__icon {
    font-size: ${t.fs48};
    margin-bottom: var(--space-3, 12px);
    opacity: 0.5;
  }
  
  .memory-error__title {
    font-size: ${t.fs16};
    font-weight: 600;
    color: ${t.textPrimary};
    margin-bottom: var(--space-2, 8px);
  }
  
  .memory-error__text {
    font-size: ${t.fs14};
    margin-bottom: var(--space-4, 16px);
  }
  
  .memory-error__retry {
    padding: var(--space-2, 8px) var(--space-4, 16px);
    background: ${t.personaPrimary};
    color: white;
    border: none;
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fs14};
    font-weight: 500;
    cursor: pointer;
    transition: background ${t.durFast} ease;
  }
  
  .memory-error__retry:hover {
    background: ${t.personaSecondary};
  }
  
  .memory-error__retry:focus-visible {
    outline: 2px solid ${t.personaPrimary};
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .memory-modal-overlay,
    .memory-modal,
    .memory-tab,
    .memory-conversation,
    .memory-topic-pill,
    .memory-btn,
    .memory-search__input,
    .memory-modal__close,
    .memory-error__retry {
      transition: none;
    }
    .memory-spinner,
    .memory-skeleton {
      animation: none;
    }
  }
`;
}

export function getMemoryStatesStyles(t: MemoryCssTokens): string {
  return part1(t) + part2(t);
}
