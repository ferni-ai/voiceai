export const YOUR_STORY_SECTION_STYLES_2 = `
      .your-story__skeleton-stat::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, var(--color-border-medium) 50%, transparent 100%);
        animation: your-story-skeleton-shimmer var(--duration-epic) ease-in-out infinite;
      }

      .your-story__skeleton-stat:nth-child(2) { animation-delay: var(--duration-fast); }
      .your-story__skeleton-stat:nth-child(3) { animation-delay: var(--duration-slow); }

      .your-story__skeleton-stage {
        padding: 1rem;
        background: var(--color-bg-tertiary);
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle);
      }

      .your-story__skeleton-progress {
        height: 6px;
        background: var(--color-border-subtle);
        border-radius: 3px;
        margin-top: 0.5rem;
        position: relative;
        overflow: hidden;
      }

      .your-story__skeleton-progress::after {
        content: '';
        position: absolute;
        top: 0;
        left: 0;
        width: 40%;
        height: 100%;
        background: linear-gradient(90deg, var(--color-accent) 0%, var(--color-accent-glow) 100%);
        border-radius: 3px;
        animation: your-story-skeleton-pulse var(--duration-glacial) ease-in-out infinite;
      }

      .your-story__skeleton-section {
        padding: 1.3125rem;
        background: linear-gradient(
          145deg,
          var(--color-bg-elevated) 0%,
          var(--color-bg-secondary) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle);
      }

      .your-story__skeleton-section:nth-child(2) { animation-delay: var(--duration-normal); }
      .your-story__skeleton-section:nth-child(3) { animation-delay: var(--duration-moderate); }

      .your-story__skeleton-viz-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 1rem;
        margin-top: 0.5rem;
      }

      .your-story__skeleton-viz-card {
        height: 140px;
        background: linear-gradient(
          135deg,
          var(--color-bg-tertiary) 0%,
          var(--color-bg-secondary) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle);
        animation: your-story-skeleton-pulse var(--duration-glacial) ease-in-out infinite;
        position: relative;
        overflow: hidden;
      }

      .your-story__skeleton-viz-card::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, var(--color-border-medium) 50%, transparent 100%);
        animation: your-story-skeleton-shimmer var(--duration-epic) ease-in-out infinite;
      }

      .your-story__skeleton-viz-card:nth-child(1) { animation-delay: var(--duration-instant); }
      .your-story__skeleton-viz-card:nth-child(2) { animation-delay: var(--duration-faster); }
      .your-story__skeleton-viz-card:nth-child(3) { animation-delay: var(--duration-normal); }
      .your-story__skeleton-viz-card:nth-child(4) { animation-delay: var(--duration-slow); }

      .your-story__loading-text {
        text-align: center;
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin-top: 1rem;
      }

      .your-story__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 3.4rem;
        color: var(--color-text-muted);
        text-align: center;
      }

      .your-story__loading-spinner {
        width: 2.5rem;
        height: 2.5rem;
        border: 2px solid var(--color-border-subtle);
        border-top-color: var(--color-accent);
        border-radius: 50%;
        animation: your-story-spin var(--duration-celebration) var(--ease-standard) infinite;
        margin-bottom: 1rem;
      }

      .your-story__loading p {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm);
        margin: 0;
      }

      @keyframes your-story-spin {
        to { transform: rotate(360deg); }
      }

      @keyframes your-story-fade-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }

      @keyframes your-story-slide-up {
        from { opacity: 0; transform: translateY(1rem); }
        to { opacity: 1; transform: translateY(0); }
      }
  `;
