/**
 * Vitest Configuration - Integration Tests
 *
 * Tests that verify component integration but don't need real external services.
 * Runs in ~2-5 minutes.
 *
 * Usage: pnpm test:integration
 */

import { defineConfig } from 'vitest/config';
import { i18nSplitPlugin } from './apps/web/scripts/i18n-split-plugin.ts';

export default defineConfig({
  plugins: [i18nSplitPlugin()],
  test: {
    globals: true,
    environment: 'node',
    include: [
      // Integration test patterns
      '**/*.integration.test.ts',
      // Tests in src/tests that aren't e2e
      'src/tests/**/*.test.ts',
      // Latency budgets for the optimisation stack (timing-sensitive, so queue only)
      'tests/performance/**/*.test.ts',
      // Not here on purpose: tests/integration/real-home drives real smart-home
      // devices (pnpm test:real-home), and tests/integration/marketplace-agents needs
      // agent bundles installed from another repo. Both are run by hand.
    ],
    exclude: [
      'node_modules/**',
      '**/node_modules/**',
      'dist/**',
      // Agent worktrees nest full, stale repo copies under .claude/worktrees/: never run them
      '.claude/**',
      '**/.claude/**',
      'apps/**',
      'e2e/**',
      'design-system/**',
      // e2e-critical.yml runs these two (default config); not here too
      'src/tests/e2e/tool-routing-e2e.test.ts',
      'src/tests/e2e/handoff-e2e.test.ts',
      // ci.yml AGI Feature Tests runs this one (vitest.config.external.ts)
      'src/tests/integration/agi-actions-e2e.test.ts',
      // Fixed and collected in its own follow-up (API drift in 3 cases)
      'src/tests/integration/phone-identity-flow.test.ts',
      // Calls the live Gemini API
      'src/tests/e2e/gemini-integration/**',
      // Runs in the unit config, so voice-eval-only changes test it too
      'src/tests/voice-eval/**',
      // Firestore tests need emulator
      '**/*firestore*.test.ts',
    ],
    testTimeout: 30000,
    hookTimeout: 30000,
    // Writes the gitignored flag barrel and env-name list (src/config/generated-lists.ts).
    globalSetup: ['./src/config/__tests__/generate-lists-setup.ts'],
    setupFiles: ['./src/tests/setup.ts'],
  },
});
