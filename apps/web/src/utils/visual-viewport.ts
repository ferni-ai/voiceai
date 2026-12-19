/**
 * Publishes `--vvh` (visual viewport height) and `--keyboard-inset` (soft keyboard
 * overlap height) on `:root` so mobile sheets and form footers lift cleanly above
 * iOS Safari and Android Chrome virtual keyboards.
 * @module utils/visual-viewport
 */

export function installVisualViewportVars(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const vv = window.visualViewport;
  if (!vv) return () => {};

  const root = document.documentElement;
  const sync = (): void => {
    const height = Math.round(vv.height);
    const keyboard = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    root.style.setProperty('--vvh', `${height}px`);
    root.style.setProperty('--keyboard-inset', `${keyboard}px`);
  };

  sync();
  vv.addEventListener('resize', sync);
  vv.addEventListener('scroll', sync);

  return () => {
    vv.removeEventListener('resize', sync);
    vv.removeEventListener('scroll', sync);
    root.style.removeProperty('--vvh');
    root.style.removeProperty('--keyboard-inset');
  };
}
