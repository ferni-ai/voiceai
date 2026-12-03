import type { FlagSpec } from '../flag-spec.js';

// on: every registered tool's result tells the model how it went: ok, ok_empty, partial, failed or timeout (tools/registry/tool-status.ts). An object result gains a toolStatus field and any other result a last "[toolStatus: …]" line. A claim that an action is done ("done", "booked", "sent", "it's on your calendar") then stands only when the latest result of that kind of write tool on the call is a plain ok; an empty, partial or timed-out write is said as not gone through (action-claims.ts resultState). A result with no status is judged by its shape. Read-only tools never block a claim. Crisis, human-transfer, presence and trauma-support tools and sendSupportCall are exempt. Off: as on main.
export const TOOL_STATUS_CONTRACT = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-03',
  issue: 'https://github.com/ferni-ai/voiceai/issues/4661',
  context:
    'Turn on in dev; promote after a dev night where an empty or timed-out write is never called done and no read-only reply changed.',
} as const satisfies FlagSpec;
