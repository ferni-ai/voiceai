/**
 * Publishes `--vvh` (visual viewport height) and `--keyboard-inset` (soft keyboard
 * overlap height) on `:root` so mobile sheets and form footers lift cleanly above
 * iOS Safari and Android Chrome virtual keyboards.
 *
 * Pinch-zoom (`scale > 1.05`) shrinks `visualViewport.height` without opening a
 * keyboard, so keyboard inset is forced to `0` while zoomed. Writes are cached so
 * unchanged values do not trigger redundant style invalidations during scroll/resize.
 * @module utils/visual-viewport
 */

const PINCH_ZOOM_THRESHOLD = 1.05;

export function installVisualViewportVars(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const vv = window.visualViewport;
  if (!vv) return () => {};

  const root = document.documentElement;
  let prevHeight = -1;
  let prevKeyboard = -1;

  const sync = (): void => {
    const height = Math.round(vv.height);
    const isPinchZoomed = (vv.scale ?? 1) > PINCH_ZOOM_THRESHOLD;
    const keyboard = isPinchZoomed
      ? 0
      : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    if (height !== prevHeight) {
      prevHeight = height;
      root.style.setProperty('--vvh', `${height}px`);
    }
    if (keyboard !== prevKeyboard) {
      prevKeyboard = keyboard;
      root.style.setProperty('--keyboard-inset', `${keyboard}px`);
    }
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
