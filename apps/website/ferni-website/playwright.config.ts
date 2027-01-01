import { defineConfig } from '@playwright/test';

/**
 * Checks the built ferni.ai site (apps/website/ferni-website/_site) before a
 * landing deploy. Run from the repo root:
 *   pnpm playwright test -c apps/website/ferni-website/playwright.config.ts
 * The specs serve _site themselves, so no web server is configured here.
 */
export default defineConfig({
  testDir: '../../../e2e',
  testMatch: ['night-ink-website.spec.ts', 'website-dark-contrast.spec.ts', 'website-dark-accent-text.spec.ts', 'website-painted-contrast.spec.ts', 'website-consent.spec.ts', 'website-what-ferni-is.spec.ts', 'website-motion.spec.ts', 'website-hero.spec.ts', 'website-visit-memory.spec.ts', 'website-published-pages.spec.ts', 'website-calm-band.spec.ts', 'website-mobile-menu.spec.ts', 'website-fonts.spec.ts', 'website-a11y.spec.ts', 'website-voice-orb.spec.ts', 'website-sota-studio.spec.ts'],
  forbidOnly: !!process.env.CI,
  workers: 2,
  reporter: 'line',
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
