export const YOUR_STORY_RESPONSIVE_STYLES = `
      @media (max-width: 639px) {
        .your-story__card {
          width: 100%;
          max-width: 100%;
          max-height: 100vh;
          border-radius: var(--radius-xl, 1.25rem) var(--radius-xl, 1.25rem) 0 0;
          margin-top: auto;
        }

        .your-story__content {
          padding: 1.5rem 1.25rem 2rem;
          max-height: calc(100vh - 1rem);
        }

        .your-story__header-top {
          flex-direction: column-reverse;
          gap: 0.75rem;
        }

        .your-story__close {
          align-self: flex-end;
          margin-bottom: -0.5rem;
        }

        .your-story__stats { gap: 0.5rem; }
        .your-story__stat { padding: 0.5rem; }
        .your-story__stat-value { font-size: var(--text-xl); }
        .your-story__stat-label { font-size: var(--text-2xs); }
        .your-story__viz-row { grid-template-columns: 1fr; gap: 0.8125rem; }
        .your-story__section-title { font-size: var(--text-base); }
        .your-story__sections { gap: 1.3125rem; }
        .your-story__section { padding: 0.8125rem; border-radius: var(--radius-lg, 0.75rem); }
        .your-story__section:hover { transform: none; }
        .your-story__hero-viz { min-height: 180px; margin-bottom: 0.8125rem; }
        .your-story__compact-viz {
          min-height: 140px;
          padding: 0.625rem;
          border-radius: var(--radius-lg, 0.75rem);
        }
        .your-story__compact-viz:hover { transform: none; }

        .your-story__skeleton { gap: 1.3125rem; }
        .your-story__skeleton-stats { grid-template-columns: repeat(2, 1fr); }
        .your-story__skeleton-stat:last-child { grid-column: span 2; }
        .your-story__skeleton-viz-grid { grid-template-columns: 1fr; gap: 0.625rem; }
        .your-story__skeleton-viz-card { height: 100px; }
        .your-story__skeleton-section { padding: 0.8125rem; }
      }

      @media (min-width: 480px) and (max-width: 639px) {
        .your-story__viz-row { grid-template-columns: repeat(2, 1fr); gap: 0.625rem; }
        .your-story__stats { grid-template-columns: repeat(3, 1fr); }
        .your-story__stat:last-child { grid-column: auto; }
      }

      @media (min-width: 640px) and (max-width: 1023px) {
        .your-story__card { width: min(90%, 42rem); }
        .your-story__content { padding: 2rem; }
        .your-story__sections { gap: 1.618rem; }
        .your-story__section { padding: 1rem; }
        .your-story__viz-row { gap: 0.8125rem; }
        .your-story__hero-viz { min-height: 200px; }
        .your-story__compact-viz { min-height: 160px; }
      }

      @media (min-width: 1024px) {
        .your-story__card { width: min(90%, 52rem); }
        .your-story__content { padding: 2.5rem 3rem; }
        .your-story__sections { gap: 2.125rem; }
        .your-story__section { padding: 1.3125rem; }
        .your-story__viz-row { gap: 1.3125rem; }
        .your-story__hero-viz { min-height: 240px; }
        .your-story__compact-viz { min-height: 200px; }
      }

      @media (prefers-reduced-motion: reduce) {
        .your-story,
        .your-story__card,
        .your-story__header,
        .your-story__section,
        .your-story__demo-banner,
        .your-story__stats,
        .your-story__stage,
        .your-story__milestones {
          animation: none;
          transition: opacity var(--duration-fast) linear;
          transform: none;
        }

        .your-story__stage-bar::after { animation: none; display: none; }
        .your-story__stage-bar::before { box-shadow: none; }
        .your-story__stage:hover { transform: none; }
        .your-story__stat svg,
        .your-story__milestone svg,
        .your-story__close svg { transition: none; }
        .your-story--visible .your-story__card { transform: none; }
        .your-story__loading-spinner { animation: your-story-spin var(--duration-glacial) linear infinite; }
        .your-story__compact-viz:hover { transform: none; }
        .your-story__milestone:hover { transform: none; }
        .your-story__stage-bar { transition: width var(--duration-normal) linear; }

        .your-story__skeleton-line,
        .your-story__skeleton-stat,
        .your-story__skeleton-viz-card,
        .your-story__skeleton-progress::after,
        .your-story__skeleton-line::after,
        .your-story__skeleton-stat::after,
        .your-story__skeleton-viz-card::after {
          animation: none;
        }
      }

      @media (prefers-color-scheme: dark) {
        .your-story__card {
          background: var(--color-background-overlay);
          border-color: var(--color-border-subtle);
        }

        .your-story__card::before {
          background: linear-gradient(180deg, var(--color-glass-ultra-thin-background) 0%, transparent 100%);
        }

        .your-story__section {
          background: linear-gradient(
            145deg,
            var(--color-background-secondary) 0%,
            var(--color-background-tertiary) 100%
          );
          border-color: var(--color-border-subtle);
          box-shadow: var(--shadow-md);
        }

        .your-story__section:hover {
          box-shadow: var(--shadow-lg);
        }

        .your-story__section:nth-child(1) {
          background: linear-gradient(
            145deg,
            var(--color-ferni-tint) 0%,
            var(--color-background-secondary) 40%,
            var(--color-background-tertiary) 100%
          );
        }

        .your-story__section:nth-child(2) {
          background: linear-gradient(
            145deg,
            var(--color-nayan-tint) 0%,
            var(--color-background-secondary) 40%,
            var(--color-background-tertiary) 100%
          );
        }

        .your-story__section:nth-child(3) {
          background: linear-gradient(
            145deg,
            var(--color-peter-tint) 0%,
            var(--color-background-secondary) 40%,
            var(--color-background-tertiary) 100%
          );
        }

        .your-story__stat {
          background: var(--color-tonal-surface1-background);
          border-color: var(--color-border-subtle);
        }

        .your-story__stat:hover { background: var(--color-tonal-surface2-background); }

        .your-story__compact-viz {
          background: var(--color-background-secondary);
          border-color: var(--color-border-subtle);
        }

        .your-story__compact-viz:hover {
          box-shadow: var(--shadow-lg);
        }

        .your-story__stage {
          background: linear-gradient(
            135deg,
            var(--color-background-secondary) 0%,
            var(--color-background-tertiary) 100%
          );
          border-color: var(--color-border-subtle);
          box-shadow: var(--shadow-sm);
        }

        .your-story__stage:hover {
          box-shadow: var(--shadow-md);
        }

        .your-story__stage-progress { background: var(--color-tonal-surface3-background); }

        .your-story__stage-bar::before {
          border-color: var(--color-background-primary);
          box-shadow: var(--shadow-glow);
        }
      }
  `;
