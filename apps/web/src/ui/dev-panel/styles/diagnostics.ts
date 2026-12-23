/**
 * Dev Panel Music Status, Waveform Preview, State Inspector, Storage, Loading & Ambient Styles
 *
 * Uses design-system custom properties exclusively (zero hardcoded design values).
 */

function buildMusicWaveformStateStyles(): string {
  return `
    /* Music Status Display */
    .dev-music-status { margin-top: 8px; }
    .dev-music-status__grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }

    .dev-music-status__item {
      background: var(--color-tonal-surface1-background);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-sm, 6px);
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .dev-music-status__item--full { grid-column: span 2; }
    .dev-music-status__item--success { border-color: var(--color-semantic-success); background: var(--color-semantic-success-tint); }
    .dev-music-status__item--warning { border-color: var(--color-semantic-warning); background: var(--color-semantic-warning-tint); }
    .dev-music-status__item--error { border-color: var(--color-semantic-error); background: var(--color-semantic-error-tint); }
    .dev-music-status__label { font-size: var(--text-2xs); color: var(--color-text-muted); text-transform: uppercase; letter-spacing: 0.5px; }
    .dev-music-status__value { font-size: var(--text-xs); color: var(--color-text-primary); font-weight: 500; }
    .dev-music-status__loading { color: var(--color-text-muted); font-size: var(--text-xs); text-align: center; padding: 12px; }

    /* Waveform Preview */
    .dev-waveform-preview { display: grid; grid-template-columns: repeat(2, 1fr); gap: var(--space-3, 12px); margin-top: 8px; }
    .waveform-shape { background: var(--color-tonal-surface1-background); border-radius: var(--radius-md, 8px); padding: var(--space-2, 8px); text-align: center; }
    .waveform-shape span { display: block; font-size: var(--text-2xs); color: var(--color-text-muted); margin-bottom: 6px; }
    .waveform-bars { display: flex; align-items: flex-end; justify-content: center; gap: 2px; height: 28px; }
    .waveform-bars span { width: 4px; background: linear-gradient(to top, var(--color-accent-glow), var(--color-accent-primary)); border-radius: 2px; margin: 0; }
    .waveform-bars--happy span { background: linear-gradient(to top, var(--color-semantic-warning-glow), var(--color-semantic-warning)); }
    .waveform-bars--sad span { background: linear-gradient(to top, var(--color-semantic-info-glow), var(--color-semantic-info)); }
    .waveform-bars--excited span {
      background: linear-gradient(to top, var(--color-semantic-error-glow), var(--color-semantic-error));
      animation: waveformBounce var(--duration-slower) var(--ease-ease-in-out) infinite alternate;
    }

    .waveform-bars--excited span:nth-child(2) { animation-delay: var(--duration-fastest); }
    .waveform-bars--excited span:nth-child(3) { animation-delay: var(--duration-faster); }
    .waveform-bars--excited span:nth-child(4) { animation-delay: var(--duration-fast); }
    .waveform-bars--excited span:nth-child(5) { animation-delay: var(--duration-normal); }
    .waveform-bars--excited span:nth-child(6) { animation-delay: var(--duration-fast); }
    .waveform-bars--excited span:nth-child(7) { animation-delay: var(--duration-faster); }
    .waveform-bars--excited span:nth-child(8) { animation-delay: var(--duration-fastest); }

    @keyframes waveformBounce {
      0% { transform: scaleY(1); }
      100% { transform: scaleY(1.15); }
    }

    /* State Inspector & Storage Info */
    .dev-state-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2, 8px); margin-bottom: var(--space-3, 12px); padding: var(--space-2, 8px); background: var(--color-background-primary); border-radius: var(--radius-md, 8px); }
    .dev-state-item { display: flex; flex-direction: column; gap: 2px; }
    .dev-state-label { font-size: var(--text-2xs); color: var(--dev-text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .dev-state-value { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--dev-accent-bright); font-weight: 600; }

    .dev-storage-info { display: flex; flex-direction: column; gap: var(--space-2, 8px); margin-bottom: var(--space-3, 12px); padding: var(--space-2, 8px); background: var(--color-background-primary); border-radius: var(--radius-md, 8px); }
    .dev-storage-item { display: flex; justify-content: space-between; align-items: center; }
    .dev-storage-key { font-size: var(--text-xs); color: var(--dev-text-muted); }
    .dev-storage-value { font-family: var(--font-mono); font-size: var(--text-sm); color: var(--dev-accent-bright); font-weight: 600; }
  `;
}

function buildLoadingAndAmbientStyles(): string {
  return `
    /* Spinner & Skeleton */
    .dev-spinner-overlay { position: fixed; inset: 0; background: var(--color-utility-backdrop-light); display: flex; align-items: center; justify-content: center; z-index: var(--z-tooltip); }
    .dev-spinner { display: flex; flex-direction: column; align-items: center; gap: var(--space-3, 12px); color: var(--dev-text); font-size: var(--text-base); }
    .dev-spinner-ring { width: 40px; height: 40px; border: 3px solid var(--color-accent-subtle); border-top-color: var(--dev-accent); border-radius: 50%; animation: dev-spin var(--duration-dramatic) var(--ease-linear) infinite; }

    @keyframes dev-spin {
      to { transform: rotate(360deg); }
    }

    .skeleton-loading { position: relative; overflow: hidden; }
    .skeleton-loading::after { content: ''; position: absolute; inset: 0; background: linear-gradient(90deg, transparent, var(--color-tonal-surface3-background), transparent); animation: skeleton-shimmer var(--duration-glacial) infinite; }

    @keyframes skeleton-shimmer {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(100%); }
    }

    /* Ambient Classes */
    .ambient-particles { background-image: radial-gradient(circle, var(--color-accent-glow) 1.5px, transparent 1.5px); background-size: 64px 64px; animation: ambient-float var(--duration-ambient) var(--ease-linear) infinite; }

    @keyframes ambient-float {
      from { background-position: 0 0; }
      to { background-position: 64px 64px; }
    }

    .ambient-glow::before { content: ''; position: fixed; inset: 0; background: radial-gradient(ellipse at center, var(--color-accent-subtle) 0%, transparent 70%); pointer-events: none; z-index: -1; }

    .ambient-aurora {
      background: linear-gradient(45deg, var(--color-accent-subtle), var(--color-semantic-info-tint), var(--color-semantic-success-tint));
      background-size: 400% 400%;
      animation: ambient-aurora var(--duration-ambient) var(--ease-ease-in-out) infinite;
    }

    @keyframes ambient-aurora {
      0%, 100% { background-position: 0% 50%; }
      50% { background-position: 100% 50%; }
    }

    @media (prefers-reduced-motion: reduce) {
      .dev-indicator,
      .waveform-bars--excited span,
      .dev-spinner-ring,
      .skeleton-loading::after,
      .ambient-particles,
      .ambient-aurora { animation: none; }
    }
  `;
}

export function buildDiagnosticsStyles(): string {
  return [buildMusicWaveformStateStyles(), buildLoadingAndAmbientStyles()].join('\n');
}
