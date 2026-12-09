export const YOUR_STORY_SECTION_STYLES = `
      .your-story__demo-banner {
        display: flex;
        align-items: flex-start;
        gap: 0.8125rem;
        padding: 1rem 1.3125rem;
        background: linear-gradient(
          135deg,
          var(--color-accent-subtle, rgba(61, 90, 69, 0.06)) 0%,
          rgba(61, 90, 69, 0.02) 100%
        );
        border: 1px solid var(--color-accent, rgba(61, 90, 69, 0.2));
        border-radius: var(--radius-xl, 1.25rem);
        margin-bottom: 2.125rem;
        animation: your-story-slide-up 500ms cubic-bezier(0.16, 1, 0.3, 1) 250ms both;
      }

      .your-story__demo-banner svg {
        flex-shrink: 0;
        width: 1.25rem;
        height: 1.25rem;
        color: var(--color-accent, #3D5A45);
        margin-top: 0.125rem;
      }

      .your-story__demo-banner p {
        margin: 0;
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.8125rem;
        line-height: 1.6;
        color: var(--color-text-secondary, #5c544a);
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
          var(--color-bg-elevated, rgba(255, 253, 251, 0.95)) 0%,
          var(--color-bg-secondary, rgba(250, 246, 240, 0.8)) 100%
        );
        box-shadow: var(--shadow-sm, 0 4px 16px rgba(44, 37, 32, 0.04));
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
        animation: your-story-slide-up 500ms cubic-bezier(0.16, 1, 0.3, 1) both;
        transition:
          box-shadow 300ms cubic-bezier(0.2, 0, 0.2, 1),
          transform 300ms cubic-bezier(0.2, 0, 0.2, 1);
      }

      .your-story__section:hover {
        box-shadow: var(--shadow-lg, 0 8px 24px rgba(44, 37, 32, 0.06));
        transform: translateY(-1px);
      }

      .your-story__section:nth-child(1) {
        animation-delay: 300ms;
        background: linear-gradient(
          145deg,
          rgba(61, 90, 69, 0.025) 0%,
          var(--color-bg-elevated, rgba(255, 253, 251, 0.95)) 40%,
          var(--color-bg-secondary, rgba(250, 246, 240, 0.8)) 100%
        );
      }

      .your-story__section:nth-child(2) {
        animation-delay: 400ms;
        background: linear-gradient(
          145deg,
          rgba(184, 149, 106, 0.025) 0%,
          var(--color-bg-elevated, rgba(255, 253, 251, 0.95)) 40%,
          var(--color-bg-secondary, rgba(250, 246, 240, 0.8)) 100%
        );
      }

      .your-story__section:nth-child(3) {
        animation-delay: 500ms;
        background: linear-gradient(
          145deg,
          rgba(58, 107, 115, 0.025) 0%,
          var(--color-bg-elevated, rgba(255, 253, 251, 0.95)) 40%,
          var(--color-bg-secondary, rgba(250, 246, 240, 0.8)) 100%
        );
      }

      .your-story__section-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: 1.125rem;
        font-weight: 600;
        line-height: 1.3;
        letter-spacing: -0.01em;
        color: var(--color-text-primary, #2C2520);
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
        background: var(--color-accent, #3D5A45);
        border-radius: 1.5px;
      }

      .your-story__section:nth-child(2) .your-story__section-title::before {
        background: var(--persona-nayan-primary, #b8956a);
      }

      .your-story__section:nth-child(3) .your-story__section-title::before {
        background: var(--persona-peter-primary, #3a6b73);
      }

      .your-story__hero-viz {
        min-height: 220px;
        margin-bottom: 1.3125rem;
        border-radius: var(--radius-xl, 1.25rem);
        overflow: hidden;
        background: var(--color-bg-tertiary, #f9f8f6);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
      }

      .your-story__viz-row > .your-story__hero-viz {
        grid-column: 1 / -1;
      }

      .your-story__compact-viz {
        min-height: 180px;
        background: var(--color-bg-tertiary, #f9f8f6);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
        border-radius: var(--radius-xl, 1.25rem);
        padding: 0.8125rem;
        overflow: hidden;
        transition:
          transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1),
          box-shadow 200ms cubic-bezier(0.2, 0, 0.2, 1);
      }

      .your-story__compact-viz:hover {
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.06));
      }

      .your-story__compact-viz > * {
        max-width: 100%;
        overflow: hidden;
      }

      .your-story__insight {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.8125rem;
        line-height: 1.5;
        color: var(--color-text-secondary, #5c544a);
        margin: 0;
        padding: 0.8125rem 1rem;
        background: var(--color-bg-secondary, #faf9f7);
        border-left: 3px solid var(--color-accent, rgba(61, 90, 69, 0.3));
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
          var(--color-border-subtle, rgba(44, 37, 32, 0.08)) 0%,
          var(--color-border-medium, rgba(44, 37, 32, 0.12)) 50%,
          var(--color-border-subtle, rgba(44, 37, 32, 0.08)) 100%
        );
        border-radius: var(--radius-sm, 0.375rem);
        animation: your-story-skeleton-pulse 1.5s ease-in-out infinite;
        position: relative;
        overflow: hidden;
      }

      .your-story__skeleton-line::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.3) 50%, transparent 100%);
        animation: your-story-skeleton-shimmer 2s ease-in-out infinite;
      }

      .your-story__skeleton-line--title { width: 60%; height: 1.5rem; }
      .your-story__skeleton-line--subtitle { width: 40%; height: 0.75rem; animation-delay: 0.1s; }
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
          var(--color-bg-tertiary, rgba(44, 37, 32, 0.04)) 0%,
          var(--color-bg-secondary, rgba(44, 37, 32, 0.06)) 100%
        );
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
        animation: your-story-skeleton-pulse 1.5s ease-in-out infinite;
        position: relative;
        overflow: hidden;
      }`;
