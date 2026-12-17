/**
 * Styles for the Home Return Cue pill (strictly design-system CSS tokens).
 * @module ui/home-return-cue.styles
 */

const STYLE_ID = 'home-return-cue-styles';

const HOME_RETURN_CUE_CSS = `
  .home-return-cue {
    display: inline-flex; align-items: center; gap: var(--space-1);
    max-width: min(100%, var(--space-96)); margin: var(--space-3) auto 0;
    padding: var(--space-0_5) var(--space-1) var(--space-0_5) var(--space-3_5);
    background: var(--color-background-elevated);
    border: var(--space-px) solid var(--color-border-medium);
    border-radius: var(--radius-full); box-shadow: var(--shadow-sm);
    font-family: var(--font-body); color: var(--color-text-secondary);
    transition: var(--transition-all-fast);
  }
  .home-return-cue:hover { border-color: var(--color-border-strong); box-shadow: var(--shadow-md); }
  .home-return-cue__action {
    display: inline-flex; align-items: center; gap: var(--space-2);
    min-height: var(--space-11); padding: var(--space-1) var(--space-1_5);
    background: transparent; border: none; border-radius: var(--radius-full);
    color: inherit; font-family: inherit; font-size: var(--text-xs);
    font-weight: var(--font-weight-medium); line-height: 1.3;
    cursor: pointer; min-width: 0; text-align: left;
  }
  .home-return-cue__action:hover { color: var(--color-text-primary); }
  .home-return-cue__action:focus-visible, .home-return-cue__dismiss:focus-visible {
    outline: var(--space-0_5) solid var(--color-utility-focus-ring); outline-offset: var(--space-0_5);
  }
  .home-return-cue__dot {
    width: var(--space-2); height: var(--space-2); border-radius: var(--radius-full);
    background: var(--color-accent-primary); flex-shrink: 0;
  }
  .home-return-cue__text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .home-return-cue__sep { color: var(--color-text-muted); flex-shrink: 0; }
  .home-return-cue__cta {
    color: var(--color-accent-text); font-weight: var(--font-weight-semibold);
    white-space: nowrap; flex-shrink: 0;
  }
  .home-return-cue__dismiss {
    display: inline-flex; align-items: center; justify-content: center;
    width: var(--space-11); height: var(--space-11); padding: 0;
    background: transparent; border: none; border-radius: var(--radius-full);
    color: var(--color-text-muted); cursor: pointer; flex-shrink: 0;
    transition: var(--transition-all-fast);
  }
  .home-return-cue__dismiss:hover { background: var(--color-background-hover); color: var(--color-text-primary); }
  .home-return-cue__dismiss svg { width: var(--space-3_5); height: var(--space-3_5); }
`;

export function injectHomeReturnCueStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = HOME_RETURN_CUE_CSS;
  document.head.appendChild(style);
}

export function removeHomeReturnCueStyles(): void {
  document.getElementById(STYLE_ID)?.remove();
}
