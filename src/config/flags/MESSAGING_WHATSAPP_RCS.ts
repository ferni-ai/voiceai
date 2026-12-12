import type { FlagSpec } from '../flag-spec.js';

// on: enables Wave 12 PR 12.1 unified WhatsApp Business and RCS rich messaging adapter with untrusted taint tagging and explicit approval gating. Read in services/messaging/unified-bus.ts; off = disabled.
export const MESSAGING_WHATSAPP_RCS = {
  default: 'off',
  owner: 'outreach',
  kind: 'experiment',
  expires: '2027-03-09',
  issue: '#4920',
  context: 'Wave 12 PR 12.1 unified WhatsApp Business and RCS messaging adapter.',
} as const satisfies FlagSpec;
