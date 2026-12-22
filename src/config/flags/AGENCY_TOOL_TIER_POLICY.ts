import type { FlagSpec } from '../flag-spec.js';

// on: enforces hexagonal T0-T3 side-effect risk-tier policy (tools/domain/tool-grant-policy.ts)
// at ToolRegistry registeredCreate() via tools/registry/tool-tier-guard.ts, blocking T2/T3
// external comm or financial actions during active crisis, guest/unverified speaker, or minor turns.
// off: standard ToolRegistry tool creation with zero tier-guard wrapper.
export const AGENCY_TOOL_TIER_POLICY = {
  default: 'off',
  owner: 'tools',
  kind: 'experiment',
  expires: '2027-03-22',
  issue: '#6048',
} as const satisfies FlagSpec;
