import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E Test Configuration for Ferni AI (standalone web harness)
 *
 * Boots the Vite web app on http://localhost:5173 and runs the standalone
 * browser specs that do not require the Firebase emulators, Express API
 * server, or built marketing site.
 *
 * Specialized suites use their dedicated configs:
 * - Signed-in full-stack walk: `playwright.signed-in.config.ts` / `playwright.menu-e2e.config.ts`
 * - Marketing site (`ferni.ai`): `apps/website/ferni-website/playwright.config.ts`
 * - App-local web specs: `apps/web/playwright.config.ts`
 * - Design system: `design-system/playwright.config.ts`
 *
 * Run tests: pnpm exec playwright test
 */

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';

export default defineConfig({
  testDir: './e2e',
  testMatch: [
    'accessibility.spec.ts',
    'avatar-lab.spec.ts',
    'onboarding.spec.ts',
    'theme-toggle.spec.ts',
    'voice-journal.spec.ts',
  ],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'test-results/e2e-results.json' }],
  ],

  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],

  webServer: {
    command: 'pnpm --dir apps/web exec vite --port 5173',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
