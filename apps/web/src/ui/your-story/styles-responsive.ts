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
        .your-story__stat-value { font-size: 1.25rem; }
        .your-story__stat-label { font-size: 0.625rem; }
        .your-story__viz-row { grid-template-columns: 1fr; gap: 0.8125rem; }
        .your-story__section-title { font-size: 1rem; }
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
          animation: none !important;
          transition: opacity 150ms linear !important;
          transform: none !important;
        }

        .your-story__stage-bar::after { animation: none !important; display: none; }
        .your-story__stage-bar::before { box-shadow: none; }
        .your-story__stage:hover { transform: none; }
        .your-story__stat svg,
        .your-story__milestone svg,
        .your-story__close svg { transition: none !important; }
        .your-story--visible .your-story__card { transform: none; }
        .your-story__loading-spinner { animation: your-story-spin 1.5s linear infinite; }
        .your-story__compact-viz:hover { transform: none; }
        .your-story__milestone:hover { transform: none; }
        .your-story__stage-bar { transition: width 200ms linear; }

        .your-story__skeleton-line,
        .your-story__skeleton-stat,
        .your-story__skeleton-viz-card,
        .your-story__skeleton-progress::after,
        .your-story__skeleton-line::after,
        .your-story__skeleton-stat::after,
        .your-story__skeleton-viz-card::after {
          animation: none !important;
        }
      }

      @media (prefers-color-scheme: dark) {
        .your-story__card {
          background: rgba(44, 37, 32, 0.85);
          border-color: rgba(255, 255, 255, 0.06);
        }

        .your-story__card::before {
          background: linear-gradient(180deg, rgba(255, 255, 255, 0.03) 0%, transparent 100%);
        }

        .your-story__section {
          background: linear-gradient(
            145deg,
            rgba(44, 37, 32, 0.6) 0%,
            rgba(55, 47, 42, 0.5) 100%
          );
          border-color: rgba(255, 255, 255, 0.06);
          box-shadow: var(--shadow-md, 0 4px 16px rgba(0, 0, 0, 0.15));
        }

        .your-story__section:hover {
          box-shadow: var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.2));
        }

        .your-story__section:nth-child(1) {
          background: linear-gradient(
            145deg,
            rgba(61, 90, 69, 0.08) 0%,
            rgba(44, 37, 32, 0.6) 40%,
            rgba(55, 47, 42, 0.5) 100%
          );
        }

        .your-story__section:nth-child(2) {
          background: linear-gradient(
            145deg,
            rgba(184, 149, 106, 0.08) 0%,
            rgba(44, 37, 32, 0.6) 40%,
            rgba(55, 47, 42, 0.5) 100%
          );
        }

        .your-story__section:nth-child(3) {
          background: linear-gradient(
            145deg,
            rgba(58, 107, 115, 0.08) 0%,
            rgba(44, 37, 32, 0.6) 40%,
            rgba(55, 47, 42, 0.5) 100%
          );
        }

        .your-story__stat {
          background: rgba(255, 255, 255, 0.04);
          border-color: rgba(255, 255, 255, 0.08);
        }

        .your-story__stat:hover { background: rgba(255, 255, 255, 0.06); }

        .your-story__compact-viz {
          background: rgba(44, 37, 32, 0.5);
          border-color: rgba(255, 255, 255, 0.06);
        }

        .your-story__compact-viz:hover {
          box-shadow: var(--shadow-lg, 0 8px 24px rgba(0, 0, 0, 0.3));
        }

        .your-story__stage {
          background: linear-gradient(
            135deg,
            rgba(44, 37, 32, 0.7) 0%,
            rgba(55, 47, 42, 0.6) 100%
          );
          border-color: rgba(255, 255, 255, 0.06);
          box-shadow: var(--shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.2));
        }

        .your-story__stage:hover {
          box-shadow: var(--shadow-md, 0 4px 16px rgba(0, 0, 0, 0.25));
        }

        .your-story__stage-progress { background: rgba(255, 255, 255, 0.1); }

        .your-story__stage-bar::before {
          border-color: rgba(44, 37, 32, 0.9);
          box-shadow: var(--shadow-glow, 0 0 8px rgba(61, 90, 69, 0.5));
        }
      }
  `;
