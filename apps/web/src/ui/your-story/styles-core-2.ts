export const YOUR_STORY_CORE_STYLES_2 = `
      .your-story__stage-name {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: 1rem;
        font-weight: 600;
        color: var(--color-accent, #3D5A45);
        letter-spacing: -0.01em;
      }

      .your-story__stage-tagline {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.75rem;
        font-weight: 500;
        font-style: italic;
        color: var(--color-text-muted, #8a8279);
        text-align: right;
      }

      .your-story__stage-progress {
        position: relative;
        height: 6px;
        background: linear-gradient(
          90deg,
          var(--color-border-subtle, #e5e2de) 0%,
          var(--color-border-medium, #d8d4ce) 100%
        );
        border-radius: 3px;
        overflow: visible;
        clip-path: inset(-8px -8px -8px 0);
      }

      .your-story__stage-bar {
        height: 100%;
        background: linear-gradient(
          90deg,
          var(--color-accent, #3D5A45) 0%,
          var(--color-accent-hover, #4a6b52) 60%,
          var(--color-accent-light, #5a7b5a) 100%
        );
        border-radius: 3px;
        transition: width 800ms cubic-bezier(0.16, 1, 0.3, 1);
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
        background: var(--color-accent, #3D5A45);
        border: 2px solid var(--color-bg-elevated, #fffdfb);
        border-radius: 50%;
        box-shadow: var(--shadow-glow-sm, 0 0 6px rgba(61, 90, 69, 0.4));
      }

      .your-story__stage-bar::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(90deg, transparent 0%, rgba(255, 255, 255, 0.4) 50%, transparent 100%);
        transform: translateX(-100%);
        animation: your-story-shimmer 3s ease-in-out infinite;
        animation-delay: 1.5s;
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
        animation: your-story-fade-in 400ms cubic-bezier(0.4, 0, 0.2, 1) 200ms both;
      }

      .your-story__milestone {
        display: inline-flex;
        align-items: center;
        gap: 0.375rem;
        padding: 0.375rem 0.75rem;
        background: var(--color-accent-subtle, rgba(61, 90, 69, 0.08));
        color: var(--color-accent, #3D5A45);
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.6875rem;
        font-weight: 600;
        letter-spacing: 0.02em;
        border-radius: var(--radius-full, 9999px);
        transition:
          background 150ms,
          transform 150ms cubic-bezier(0.34, 1.56, 0.64, 1);
      }

      .your-story__milestone:hover {
        background: var(--color-accent-subtle, rgba(61, 90, 69, 0.15));
        transform: scale(1.04);
        box-shadow: var(--shadow-sm, 0 2px 8px rgba(61, 90, 69, 0.15));
      }

      .your-story__milestone:hover svg { transform: scale(1.1); }
      .your-story__milestone svg {
        width: 0.75rem;
        height: 0.75rem;
        opacity: 0.85;
        transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);
      }
      .your-story__milestone:focus-visible {
        outline: 2px solid var(--color-accent, #3D5A45);
        outline-offset: 2px;
      }
  `;
