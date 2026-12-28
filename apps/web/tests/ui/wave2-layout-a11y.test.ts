import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SETTINGS_CORE_STYLES } from '../../src/ui/settings-menu/styles-core.js';
import { getYourYearWithFerni } from '../../src/ui/your-year-with-ferni.ui.js';

const here = dirname(fileURLToPath(import.meta.url));
const inlineCss = readFileSync(join(here, '../../src/styles/inline-styles.css'), 'utf8');
const indexHtml = readFileSync(join(here, '../../index.html'), 'utf8');

describe('Wave 2 layout, stacking-context, safe-area & a11y guarantees', () => {
  beforeEach(() => {
    if (!Element.prototype.animate) {
      Element.prototype.animate = (() => ({})) as unknown as typeof Element.prototype.animate;
    }
  });

  afterEach(async () => {
    await getYourYearWithFerni().close();
    document.querySelectorAll('.your-year-overlay').forEach((el) => el.remove());
  });

  it('#app does not apply a non-none CSS filter (which traps position: fixed descendants)', () => {
    const blocks = [...inlineCss.matchAll(/(?:^|\n)#app\s*\{([^}]*)\}/g)].map((m) => m[1] ?? '');
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block).not.toMatch(/(?:^|[;\s])filter\s*:\s*(?!none\b)/);
    }
  });

  it('.settings-trigger respects iOS safe-area insets and defines :focus-visible', () => {
    expect(SETTINGS_CORE_STYLES).toContain('env(safe-area-inset-top');
    expect(SETTINGS_CORE_STYLES).toContain('env(safe-area-inset-right');
    expect(SETTINGS_CORE_STYLES).toContain('.settings-trigger:focus-visible');
  });

  it('index.html drops unused app-components.css, duplicate ambient warmth loop, and adds live region', () => {
    expect(indexHtml).not.toContain('/design-system/app-components.css');
    expect(indexHtml).not.toContain('updateAmbientWarmth');
    expect(indexHtml).toMatch(/id="statusIsland"[^>]*role="status"[^>]*aria-live="polite"/);
    expect(indexHtml).not.toMatch(/id="thinkingFloat"[^>]*role="status"[^>]*aria-hidden="true"/);
  });

  it('YourYearWithFerni closes on Escape key press', async () => {
    const modal = getYourYearWithFerni();
    await modal.open(null);
    expect(document.querySelector('.your-year-overlay')).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await new Promise((r) => setTimeout(r, 350));
    expect(document.querySelector('.your-year-overlay')).toBeNull();
  });
});
