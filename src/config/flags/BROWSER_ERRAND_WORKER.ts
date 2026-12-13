import type { FlagSpec } from '../flag-spec.js';

// on: enables the OSWorld-MCP/Playwright sandboxed browser errand worker prioritizing
// validated MCP/API routes first with isolated GUI fallback and ActionGate T2/T3
// checkpoints before form submits, bookings, or payments (src/execution/browser-worker/).
// Off: preserves existing errand execution paths byte-identically.
export const BROWSER_ERRAND_WORKER = {
  default: 'off',
  owner: 'platform',
  kind: 'experiment',
  expires: '2027-03-10',
  issue: 'https://github.com/ferni-ai/voiceai/issues/2778',
  context:
    'Wave 10 PR 10.4: MCP-first browser errand worker with Playwright sandbox and ActionGate T2/T3 checkpoint gates; promote or delete by expiry.',
} as const satisfies FlagSpec;
