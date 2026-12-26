/**
 * Difficult Conversations Domain Tools
 *
 * Tools for preparing for, having, and recovering from hard conversations.
 * Composes focused sub-domain modules while injecting LiveKit's `llm.tool`
 * factory from this single entrypoint so submodules stay vendor-free.
 *
 * @module tools/domains/difficult-conversations
 */

import { llm } from '@livekit/agents';
import { createDomainExport } from '../../registry/loader.js';
import type { ToolDefinition } from '../../registry/types.js';
import { createBoundaryTools } from './boundary-tools.js';
import { createLifeAndWisdomTools } from './life-and-wisdom-tools.js';
import { createPracticeTools } from './practice-tools.js';
import { createPrepTools } from './prep-tools.js';
import { createRepairTools } from './repair-tools.js';

export type LivekitToolFactory = typeof llm.tool;

const difficultConversationTools: ToolDefinition[] = [
  ...createPrepTools(llm.tool),
  ...createPracticeTools(llm.tool),
  ...createBoundaryTools(llm.tool),
  ...createRepairTools(llm.tool),
  ...createLifeAndWisdomTools(llm.tool),
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'difficult-conversations',
  difficultConversationTools
);

export default getToolDefinitions;
