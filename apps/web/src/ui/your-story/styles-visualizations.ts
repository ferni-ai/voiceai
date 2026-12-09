export const YOUR_STORY_VIZ_STYLES = `
      .your-story .viz-header {
        margin-bottom: 0.8125rem;
        padding-bottom: 0.5rem;
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.06));
      }

      .your-story .viz-header h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: 0.9375rem;
        font-weight: 600;
        line-height: 1.3;
        letter-spacing: -0.01em;
        color: var(--color-text-primary, #2C2520);
        margin: 0 0 0.25rem;
      }

      .your-story .viz-header p {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.6875rem;
        font-weight: 500;
        color: var(--color-text-muted, #8a8279);
        margin: 0;
        letter-spacing: 0.01em;
      }

      .your-story .mobile-card {
        background: var(--color-bg-elevated, #FFFDFB);
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.08));
        border-radius: var(--radius-lg, 1rem);
        padding: 0.8125rem 1rem;
        margin-top: 0.8125rem;
        box-shadow: var(--shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.06));
        transition:
          transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1),
          box-shadow 200ms cubic-bezier(0.4, 0, 0.2, 1);
      }

      .your-story .mobile-card:first-of-type { margin-top: 0; }
      .your-story .mobile-card:hover {
        transform: translateY(-1px);
        box-shadow: var(--shadow-md, 0 4px 16px rgba(0, 0, 0, 0.05));
        border-color: var(--color-accent-subtle, rgba(61, 90, 69, 0.15));
      }

      .your-story .mobile-card:focus-visible {
        outline: 2px solid var(--color-accent, #3D5A45);
        outline-offset: 2px;
      }

      .your-story .mobile-card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.8125rem;
        margin-bottom: 0.5rem;
      }

      .your-story .mobile-card-title {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.8125rem;
        font-weight: 600;
        color: var(--color-text-primary, #2C2520);
        letter-spacing: -0.005em;
      }

      .your-story .mobile-card-badge {
        display: inline-flex;
        align-items: center;
        padding: 0.25rem 0.625rem;
        background: var(--color-accent-subtle, rgba(61, 90, 69, 0.08));
        color: var(--color-accent, #3D5A45);
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.6875rem;
        font-weight: 600;
        letter-spacing: 0.02em;
        border-radius: var(--radius-full, 9999px);
      }

      .your-story .watch-metric {
        text-align: center;
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: 0.875rem;
        font-weight: 600;
        color: var(--color-text-primary, #2C2520);
        margin: 0.5rem 0;
      }

      .your-story .mobile-insight {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: 0.75rem;
        line-height: 1.5;
        color: var(--color-text-secondary, #5c544a);
        margin-top: 0.8125rem;
        padding: 0.625rem 0.8125rem;
        background: var(--tonal-surface1, rgba(44, 37, 32, 0.02));
        border-radius: var(--radius-md, 0.75rem);
        border-left: 2px solid var(--color-accent, rgba(61, 90, 69, 0.3));
      }

      .your-story__hero-viz *,
      .your-story__compact-viz * {
        font-family: var(--font-body, 'Inter', sans-serif);
      }

      .your-story__hero-viz h1,
      .your-story__hero-viz h2,
      .your-story__hero-viz h3,
      .your-story__compact-viz h1,
      .your-story__compact-viz h2,
      .your-story__compact-viz h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      }

      .your-story__compact-viz > div:first-child { background: transparent !important; }

      .your-story .mobile-card div[style*="border-radius: 50%"][style*="8px"] {
        box-shadow: var(--shadow-xs, 0 1px 3px rgba(0, 0, 0, 0.1));
      }

      .your-story [style*="display: flex"] { gap: 0.5rem; }
      .your-story svg text { font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif); }

      .your-story__hero-viz[data-viz="energy-rings"] {
        display: flex;
        justify-content: center;
        align-items: center;
        min-height: 280px;
        background: linear-gradient(180deg, var(--tonal-surface1, rgba(44, 37, 32, 0.02)) 0%, transparent 100%);
      }

      .your-story__hero-viz[data-viz="life-timeline"] {
        padding: 0.5rem;
        overflow-x: auto;
        -webkit-overflow-scrolling: touch;
      }

      .your-story__hero-viz[data-viz="relationship-network"] {
        display: flex;
        justify-content: center;
        padding: 1rem;
      }

      .your-story [style*="grid"][style*="7"] > div {
        border-radius: var(--radius-sm, 0.5rem);
        transition: transform 150ms cubic-bezier(0.34, 1.56, 0.64, 1);
      }

      .your-story [style*="grid"][style*="7"] > div:hover { transform: scale(1.1); }

      .your-story div[style*="height: 6px"],
      .your-story div[style*="height: 8px"] {
        border-radius: var(--radius-full, 9999px);
        overflow: hidden;
      }

      .your-story div[style*="border-radius"][style*="100%"] {
        box-shadow: var(--shadow-sm, 0 2px 6px rgba(0, 0, 0, 0.08));
      }

      .your-story__compact-viz[data-viz="open-loops"] div[style*="background: var(--color-background)"],
      .your-story__compact-viz[data-viz="open-loops"] div[style*="background"][style*="padding: 12px"] {
        background: var(--color-bg-elevated, #FFFDFB) !important;
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.08)) !important;
        box-shadow: var(--shadow-sm, 0 2px 8px rgba(0, 0, 0, 0.06)) !important;
      }

      .your-story__compact-viz div[style*="background: var(--color-bg-elevated)"],
      .your-story__compact-viz div[style*="padding: 16px"][style*="border-radius: 12px"] {
        background: var(--color-bg-elevated, #FFFDFB) !important;
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.08)) !important;
        box-shadow: var(--shadow-md, 0 4px 12px rgba(0, 0, 0, 0.08)) !important;
      }

      .your-story__compact-viz > div[style*="padding: 16px"] { padding: 0.5rem !important; }

      .your-story__compact-viz[data-viz="open-loops"] div[style*="padding: 8px 0"][style*="border-bottom"] {
        border-bottom-color: rgba(44, 37, 32, 0.04) !important;
        padding: 0.5rem 0 !important;
      }

      .your-story__compact-viz div[style*="width: 8px"][style*="border-radius: 50%"] {
        box-shadow: var(--shadow-xs, 0 1px 3px rgba(0, 0, 0, 0.15)) !important;
      }

      .your-story__compact-viz span[style*="font-size: 0.75rem"][style*="color: var(--color-text-muted)"] {
        font-weight: 500 !important;
        letter-spacing: 0.01em !important;
      }

      .your-story__compact-viz[data-viz="predictions"] div[style*="flex: 2"] {
        padding: 0.5rem !important;
        background: var(--tonal-surface1, rgba(44, 37, 32, 0.015)) !important;
        border-radius: var(--radius-lg, 1rem) !important;
      }

      .your-story__compact-viz svg {
        max-width: 100% !important;
        height: auto !important;
      }

      .your-story__compact-viz div[style*="text-transform: uppercase"][style*="letter-spacing"] {
        color: var(--color-text-muted, #8a8279) !important;
        font-size: 0.6875rem !important;
        font-weight: 600 !important;
      }

      .your-story__compact-viz span[style*="font-weight: 600"][style*="color: var(--color-accent)"] {
        color: var(--color-accent, #3D5A45) !important;
      }

      .your-story__compact-viz div[style*="color: var(--color-semantic-success)"],
      .your-story__compact-viz span[style*="color"][style*="27ae60"] {
        color: var(--color-semantic-success, #27ae60) !important;
        font-weight: 600 !important;
      }

      .your-story .mobile-card > div:not(.mobile-card-header):not([style*="flex"]) {
        padding: 0.5rem 0;
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.04));
      }

      .your-story .mobile-card > div:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .your-story span[style*="font-size: 0.85rem"] { color: var(--color-text-secondary, #5c544a); }
      .your-story div[style*="font-size: 0.7rem"] { font-weight: 500; letter-spacing: 0.02em; }
      .your-story div[style*="margin-top: 12px"] { margin-top: 0.8125rem !important; }

      .your-story__compact-viz[data-viz="predictions"] div[style*="margin-top"][style*="padding"] {
        margin-top: 0.8125rem !important;
        padding-top: 0.8125rem !important;
        border-top: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.06)) !important;
      }

      @media (max-width: 639px) {
        .your-story .viz-header h3 { font-size: 0.875rem; }
        .your-story .mobile-card { padding: 0.75rem 0.875rem; }
        .your-story .mobile-card-title { font-size: 0.75rem; }
        .your-story .mobile-card-badge { font-size: 0.625rem; padding: 0.1875rem 0.5rem; }
        .your-story__hero-viz { min-height: 200px; }
      }`;
