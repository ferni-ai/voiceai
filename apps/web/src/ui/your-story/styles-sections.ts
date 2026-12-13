export const YOUR_STORY_SECTION_STYLES = `
      .your-story__demo-banner {
        display: flex;
        align-items: flex-start;
        gap: 0.8125rem;
        padding: 1rem 1.3125rem;
        background: linear-gradient(
          135deg,
          var(--color-accent-subtle) 0%,
          var(--color-ferni-tint) 100%
        );
        border: 1px solid var(--color-accent);
        border-radius: var(--radius-xl, 1.25rem);
        margin-bottom: 2.125rem;
        animation: your-story-slide-up var(--duration-slowest) var(--ease-out-expo) var(--duration-standard) both;
      }

      .your-story__demo-banner svg {
        flex-shrink: 0;
        width: 1.25rem;
        height: 1.25rem;
        color: var(--color-accent);
        margin-top: 0.125rem;
      }

      .your-story__demo-banner p {
        margin: 0;
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm);
        line-height: 1.6;
        color: var(--color-text-secondary);
      }

      .your-story__sections {
        display: flex;
        flex-direction: column;
        gap: 2.125rem;
      }

      .your-story__section {
        position: relative;
        padding: 1.3125rem;
        border-radius: var(--radius-xl, 1.25rem);
        background: linear-gradient(
          145deg,
          var(--color-bg-elevated) 0%,
          var(--color-bg-secondary) 100%
        );
        box-shadow: var(--shadow-sm);
        border: 1px solid var(--color-border-subtle);
        animation: your-story-slide-up var(--duration-slowest) var(--ease-out-expo) both;
        transition:
          box-shadow var(--duration-slow) var(--ease-decelerate),
          transform var(--duration-slow) var(--ease-decelerate);
      }

      .your-story__section:hover {
        box-shadow: var(--shadow-lg);
        transform: translateY(-1px);
      }

      .your-story__section:nth-child(1) {
        animation-delay: var(--duration-slow);
        background: linear-gradient(
          145deg,
          var(--color-ferni-tint) 0%,
          var(--color-bg-elevated) 40%,
          var(--color-bg-secondary) 100%
        );
      }

      .your-story__section:nth-child(2) {
        animation-delay: var(--duration-moderate);
        background: linear-gradient(
          145deg,
          var(--color-nayan-tint) 0%,
          var(--color-bg-elevated) 40%,
          var(--color-bg-secondary) 100%
        );
      }

      .your-story__section:nth-child(3) {
        animation-delay: var(--duration-slowest);
        background: linear-gradient(
          145deg,
          var(--color-peter-tint) 0%,
          var(--color-bg-elevated) 40%,
          var(--color-bg-secondary) 100%
        );
      }

      .your-story__section-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg);
        font-weight: 600;
        line-height: 1.3;
        letter-spacing: -0.01em;
        color: var(--color-text-primary);
        margin: 0 0 1.3125rem;
        position: relative;
        padding-left: 0.875rem;
      }

      .your-story__section-title::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0.125rem;
        bottom: 0.125rem;
        width: 3px;
        background: var(--color-accent);
        border-radius: 1.5px;
      }

      .your-story__section:nth-child(2) .your-story__section-title::before {
        background: var(--color-nayan);
      }

      .your-story__section:nth-child(3) .your-story__section-title::before {
        background: var(--color-peter);
      }

      .your-story__hero-viz {
        min-height: 220px;
        margin-bottom: 1.3125rem;
        border-radius: var(--radius-xl, 1.25rem);
        overflow: hidden;
        background: var(--color-bg-tertiary);
        border: 1px solid var(--color-border-subtle);
      }

      .your-story__viz-row > .your-story__hero-viz {
        grid-column: 1 / -1;
      }

      .your-story__compact-viz {
        min-height: 180px;
        background: var(--color-bg-tertiary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-xl, 1.25rem);
        padding: 0.8125rem;
        overflow: hidden;
        transition:
          transform var(--duration-normal) var(--ease-spring),
          box-shadow var(--duration-normal) var(--ease-decelerate);
      }

      .your-story__compact-viz:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg);
      }

      .your-story__compact-viz > * {
        max-width: 100%;
        overflow: hidden;
      }

      .your-story__insight {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm);
        line-height: 1.5;
        color: var(--color-text-secondary);
        margin: 0;
        padding: 0.8125rem 1rem;
        background: var(--color-bg-secondary);
        border-left: 3px solid var(--color-accent);
        border-radius: 0 var(--radius-md, 0.75rem) var(--radius-md, 0.75rem) 0;
      }

      @keyframes your-story-skeleton-pulse {
        0%, 100% { opacity: 0.4; }
        50% { opacity: 0.7; }
      }

      @keyframes your-story-skeleton-shimmer {
        0% { transform: translateX(-100%); }
        100% { transform: translateX(100%); }
      }

      .your-story__skeleton {
        display: flex;
        flex-direction: column;
        gap: 2.125rem;
      }

      .your-story__skeleton-header {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }

      .your-story__skeleton-line {
        height: 0.875rem;
        background: linear-gradient(
          90deg,
          var(--color-border-subtle) 0%,
          var(--color-border-medium) 50%,
          var(--color-border-subtle) 100%
        );
        border-radius: var(--radius-sm, 0.375rem);
        animation: your-story-skeleton-pulse var(--duration-glacial) ease-in-out infinite;
        position: relative;
        overflow: hidden;
      }

      .your-story__skeleton-line::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, var(--color-border-strong) 50%, transparent 100%);
        animation: your-story-skeleton-shimmer var(--duration-epic) ease-in-out infinite;
      }

      .your-story__skeleton-line--title { width: 60%; height: 1.5rem; }
      .your-story__skeleton-line--subtitle { width: 40%; height: 0.75rem; animation-delay: var(--duration-faster); }
      .your-story__skeleton-line--short { width: 50%; height: 0.875rem; }
      .your-story__skeleton-line--section-title { width: 35%; height: 1.125rem; margin-bottom: 0.5rem; }

      .your-story__skeleton-stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 0.8125rem;
        margin-top: 0.5rem;
      }

      .your-story__skeleton-stat {
        height: 4.5rem;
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
      }`;
