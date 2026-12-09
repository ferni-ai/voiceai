export const YOUR_STORY_SECTION_STYLES_2 = `
      .your-story__skeleton-stat::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.2) 50%, transparent 100%);
        animation: your-story-skeleton-shimmer 2s ease-in-out infinite;
      }

      .your-story__skeleton-stat:nth-child(2) { animation-delay: 0.15s; }
      .your-story__skeleton-stat:nth-child(3) { animation-delay: 0.3s; }

      .your-story__skeleton-stage {
        padding: 1rem;
        background: var(--color-bg-tertiary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
      }

      .your-story__skeleton-progress {
        height: 6px;
        background: var(--color-border-subtle, rgba(44, 37, 32, 0.08));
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
        background: linear-gradient(90deg, var(--color-accent, #3D5A45) 0%, rgba(61, 90, 69, 0.5) 100%);
        border-radius: 3px;
        animation: your-story-skeleton-pulse 1.5s ease-in-out infinite;
      }

      .your-story__skeleton-section {
        padding: 1.3125rem;
        background: linear-gradient(
          145deg,
          var(--color-bg-elevated, rgba(255, 253, 251, 0.95)) 0%,
          var(--color-bg-secondary, rgba(250, 246, 240, 0.8)) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
      }

      .your-story__skeleton-section:nth-child(2) { animation-delay: 0.2s; }
      .your-story__skeleton-section:nth-child(3) { animation-delay: 0.4s; }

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
          var(--color-bg-tertiary, rgba(44, 37, 32, 0.04)) 0%,
          var(--color-bg-secondary, rgba(44, 37, 32, 0.06)) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
        animation: your-story-skeleton-pulse 1.5s ease-in-out infinite;
        position: relative;
        overflow: hidden;
      }

      .your-story__skeleton-viz-card::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.2) 50%, transparent 100%);
        animation: your-story-skeleton-shimmer 2s ease-in-out infinite;
      }

      .your-story__skeleton-viz-card:nth-child(1) { animation-delay: 0s; }
      .your-story__skeleton-viz-card:nth-child(2) { animation-delay: 0.1s; }
      .your-story__skeleton-viz-card:nth-child(3) { animation-delay: 0.2s; }
      .your-story__skeleton-viz-card:nth-child(4) { animation-delay: 0.3s; }

      .your-story__loading-text {
        text-align: center;
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.8125rem;
        color: var(--color-text-muted, #8a8279);
        margin-top: 1rem;
      }

      .your-story__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 3.4rem;
        color: var(--color-text-muted, #8a8279);
        text-align: center;
      }

      .your-story__loading-spinner {
        width: 2.5rem;
        height: 2.5rem;
        border: 2px solid var(--color-border-subtle, #e5e2de);
        border-top-color: var(--color-accent, #3D5A45);
        border-radius: 50%;
        animation: your-story-spin 0.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        margin-bottom: 1rem;
      }

      .your-story__loading p {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.8125rem;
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
