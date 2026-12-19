import { afterEach, describe, expect, it, vi } from 'vitest';
import { installDialogFocus } from '../../src/utils/dialog-focus.js';
import { installVisualViewportVars } from '../../src/utils/visual-viewport.js';
import { STYLES as MOBILE_BOTTOM_SHEET_STYLES } from '../../src/ui/mobile-bottom-sheet.styles.js';

const origRects = HTMLElement.prototype.getClientRects;
const origBox = HTMLElement.prototype.getBoundingClientRect;

describe('Wave 4 overlays, visualViewport keyboard lift, and dialog inert a11y', () => {
  afterEach(() => {
    HTMLElement.prototype.getClientRects = origRects;
    HTMLElement.prototype.getBoundingClientRect = origBox;
    document.body.innerHTML = '';
    document.documentElement.style.removeProperty('--vvh');
    document.documentElement.style.removeProperty('--keyboard-inset');
    vi.restoreAllMocks();
  });

  it('installVisualViewportVars sets --vvh and --keyboard-inset and cleans up on dispose', () => {
    const listeners = new Map<string, () => void>();
    const fakeVV = {
      height: 520,
      offsetTop: 0,
      scale: 1,
      addEventListener: (ev: string, fn: () => void) => listeners.set(ev, fn),
      removeEventListener: (ev: string) => listeners.delete(ev),
    };
    Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
    Object.defineProperty(window, 'visualViewport', { value: fakeVV, configurable: true });

    const dispose = installVisualViewportVars();
    expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('520px');
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('324px');

    // Pinch-zoom shrinks vv.height without opening a soft keyboard -> inset stays 0px
    fakeVV.scale = 2;
    fakeVV.height = 422;
    listeners.get('resize')?.();
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('0px');

    fakeVV.scale = 1;
    fakeVV.height = 844;
    listeners.get('resize')?.();
    expect(document.documentElement.style.getPropertyValue('--keyboard-inset')).toBe('0px');

    dispose();
    expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('');
  });

  it('installDialogFocus marks #app inert while a modal dialog is open and restores on close', async () => {
    HTMLElement.prototype.getClientRects = function (this: HTMLElement) {
      return (this.closest('[hidden]') ? [] : [{}]) as unknown as DOMRectList;
    };
    HTMLElement.prototype.getBoundingClientRect = function () {
      return {
        width: 320,
        height: 400,
        top: 0,
        left: 0,
        right: 320,
        bottom: 400,
        x: 0,
        y: 0,
      } as DOMRect;
    };
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);

    const uninstall = installDialogFocus();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = '<button>Close</button>';
    document.body.appendChild(dialog);

    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(app.hasAttribute('inert')).toBe(true);
    expect(app.getAttribute('aria-hidden')).toBe('true');

    dialog.remove();
    await new Promise((r) => setTimeout(r, 20));
    expect(app.hasAttribute('inert')).toBe(false);
    expect(app.getAttribute('aria-hidden')).toBeNull();

    // A modal rendered inside #app must NOT mark #app inert (which would freeze the modal itself)
    const innerDialog = document.createElement('div');
    innerDialog.setAttribute('role', 'dialog');
    innerDialog.setAttribute('aria-modal', 'true');
    innerDialog.innerHTML = '<button>Inner</button>';
    app.appendChild(innerDialog);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    expect(app.hasAttribute('inert')).toBe(false);
    expect(app.getAttribute('aria-hidden')).toBeNull();
    innerDialog.remove();
    uninstall();
  });

  it('mobile bottom sheet uses 70dvh + --vvh + --keyboard-inset', () => {
    expect(MOBILE_BOTTOM_SHEET_STYLES).toContain('70dvh');
    expect(MOBILE_BOTTOM_SHEET_STYLES).toContain('--vvh');
    expect(MOBILE_BOTTOM_SHEET_STYLES).toContain('--keyboard-inset');
  });
});
