/**
 * Unified CLI command registry assembled from domain groups.
 */

import type { CliCommand } from './shared.js';
import { CORE_COMMANDS } from './registry-core.js';
import { DEV_COMMANDS } from './registry-dev.js';
import { OPS_COMMANDS } from './registry-ops.js';
import { AI_COMMANDS } from './registry-ai.js';
import { PLATFORM_COMMANDS } from './registry-platform.js';

export const COMMANDS: Record<string, CliCommand> = {
  ...CORE_COMMANDS,
  ...DEV_COMMANDS,
  ...OPS_COMMANDS,
  ...AI_COMMANDS,
  ...PLATFORM_COMMANDS,
};
