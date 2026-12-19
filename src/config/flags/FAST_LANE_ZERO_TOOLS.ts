import type { FlagSpec } from '../flag-spec.js';

// on: Strips tool schemas (0 tools) on verified tool-free fast-lane chit-chat turns, prewarms a dedicated 0-tool Vertex explicit cache for flash-lite, and skips the action-claim first-audio hold on pure banter. Read in agents/model-provider/fast-lane.ts, cache-warm.ts, and agents/personas/action-claim-guard.ts.
export const FAST_LANE_ZERO_TOOLS = {
  default: 'off',
  owner: 'voice',
  kind: 'kill-switch',
} as const satisfies FlagSpec;
