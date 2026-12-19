/**
 * Tool Chain Definitions
 *
 * Composes domain-grouped tool chain catalogs for common conversation patterns.
 *
 * @module tools/orchestrator/tool-chains
 */

import type { ToolChain } from './composer-types.js';
import { FOUNDATION_TOOL_CHAINS } from './chains/chains-foundation.js';
import { GROWTH_RECOVERY_TOOL_CHAINS } from './chains/chains-growth-recovery.js';
import { HABITS_BOUNDARIES_TOOL_CHAINS } from './chains/chains-habits-boundaries.js';
import { MINDSET_WELLBEING_TOOL_CHAINS } from './chains/chains-mindset-wellbeing.js';
import { RELATIONSHIPS_HEALTH_TOOL_CHAINS } from './chains/chains-relationships-health.js';

export const TOOL_CHAINS: Record<string, ToolChain> = {
  ...FOUNDATION_TOOL_CHAINS,
  ...HABITS_BOUNDARIES_TOOL_CHAINS,
  ...MINDSET_WELLBEING_TOOL_CHAINS,
  ...RELATIONSHIPS_HEALTH_TOOL_CHAINS,
  ...GROWTH_RECOVERY_TOOL_CHAINS,
};
