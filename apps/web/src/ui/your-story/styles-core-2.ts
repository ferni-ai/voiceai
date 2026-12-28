export const YOUR_STORY_CORE_STYLES_2 = `
      .your-story__stage-name {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-base);
        font-weight: 600;
        color: var(--color-accent);
        letter-spacing: -0.01em;
      }

      .your-story__stage-tagline {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-xs);
        font-weight: 500;
        font-style: italic;
        color: var(--color-text-muted);
        text-align: right;
      }

      .your-story__stage-progress {
        position: relative;
        height: 6px;
        background: linear-gradient(
          90deg,
          var(--color-border-subtle) 0%,
          var(--color-border-medium) 100%
        );
        border-radius: 3px;
        overflow: visible;
        clip-path: inset(-8px -8px -8px 0);
      }

      .your-story__stage-bar {
        height: 100%;
        background: linear-gradient(
          90deg,
          var(--color-accent) 0%,
          var(--color-accent-hover) 60%,
          var(--color-accent-hover) 100%
        );
        border-radius: 3px;
        transition: width var(--duration-celebration) var(--ease-out-expo);
        position: relative;
        overflow: visible;
        min-width: 6px;
      }

      .your-story__stage-bar::before {
        content: '';
        position: absolute;
        right: -3px;
        top: 50%;
        transform: translateY(-50%);
        width: 10px;
        height: 10px;
        background: var(--color-accent);
        border: 2px solid var(--color-bg-elevated);
        border-radius: 50%;
        box-shadow: var(--shadow-glow);
      }

      .your-story__stage-bar::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, var(--color-border-strong) 50%, transparent 100%);
        transform: translateX(-100%);
        animation: your-story-shimmer var(--duration-meditative) ease-in-out infinite;
        animation-delay: var(--duration-glacial);
        border-radius: 3px;
      }

      @keyframes your-story-shimmer {
        0% { transform: translateX(-100%); }
        100% { transform: translateX(100%); }
      }

      .your-story__milestones {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
        animation: your-story-fade-in var(--duration-moderate) var(--ease-standard) var(--duration-normal) both;
      }

      .your-story__milestone {
        display: inline-flex;
        align-items: center;
        gap: 0.375rem;
        padding: 0.375rem 0.75rem;
        background: var(--color-accent-subtle);
        color: var(--color-accent);
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-2xs);
        font-weight: 600;
        letter-spacing: 0.02em;
        border-radius: var(--radius-full, 9999px);
        transition:
          background var(--duration-fast),
          transform var(--duration-fast) var(--ease-spring);
      }

      .your-story__milestone:hover {
        background: var(--color-accent-subtle);
        transform: scale(1.04);
        box-shadow: var(--shadow-sm);
      }

      .your-story__milestone:hover svg { transform: scale(1.1); }
      .your-story__milestone svg {
        width: 0.75rem;
        height: 0.75rem;
        opacity: 0.85;
        transition: transform var(--duration-normal) var(--ease-spring);
      }
      .your-story__milestone:focus-visible {
        outline: 2px solid var(--color-accent);
        outline-offset: 2px;
      }
  `;
