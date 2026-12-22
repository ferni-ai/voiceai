/**
 * Light and dark are picked in one place, Look & feel (Seth, 2026-12-22).
 * Make it yours also listed Zen Garden and Midnight, the same two themes under
 * other names, and Midnight was once sold for 300 seeds.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

await (await import('../../src/i18n/index.js')).initI18n();
const { listedCosmetics } = await import('../../src/services/cosmetics-listed.js');

describe('one theme picker', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    localStorage.clear();
  });

  it('Make it yours lists no light/dark theme', () => {
    const ids = listedCosmetics().map((c) => c.id);
    expect(ids).not.toContain('theme-midnight');
    expect(ids).not.toContain('theme-default');
    expect(listedCosmetics().some((c) => c.type === 'ui-theme')).toBe(false);
  });

  it("a Midnight picked before today doesn't override Look & feel on load", async () => {
    localStorage.setItem(
      'ferni_cosmetics',
      JSON.stringify({ ownedItems: ['theme-midnight'], equipped: { 'ui-theme': 'theme-midnight' } })
    );
    localStorage.setItem('voiceai-theme', 'zen'); // chosen in Look & feel afterwards
    document.documentElement.setAttribute('data-theme', 'zen');
    const cosmetics = await import('../../src/services/cosmetics.service.js');
    cosmetics.initCosmeticsService();
    expect(document.documentElement.getAttribute('data-theme')).toBe('zen');
    expect(localStorage.getItem('voiceai-theme')).toBe('zen');
  });

  it('with the extras on, equipping a theme leaves light/dark to Look & feel', async () => {
    vi.stubEnv('VITE_PERSONALIZE_EXTRAS', 'true');
    localStorage.setItem('voiceai-theme', 'zen');
    document.documentElement.setAttribute('data-theme', 'zen');
    const cosmetics = await import('../../src/services/cosmetics.service.js');
    cosmetics.initCosmeticsService();
    for (const id of ['theme-midnight', 'theme-cozy', 'theme-forest', 'theme-default']) {
      expect(cosmetics.equipCosmetic(id)).toBe(true);
      expect(document.documentElement.getAttribute('data-theme')).toBe('zen');
      expect(localStorage.getItem('voiceai-theme')).toBe('zen');
    }
  });
});
