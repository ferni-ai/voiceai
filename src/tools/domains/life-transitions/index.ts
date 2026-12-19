/**
 * Life Transitions Domain Tools
 *
 * Tools for navigating the emotional journey through major life changes.
 * Composes focused sub-domain modules while injecting LiveKit's `llm.tool`
 * factory from this single entrypoint so submodules stay vendor-free.
 *
 * @module tools/domains/life-transitions
 */

import { llm } from '@livekit/agents';
import { createDomainExport } from '../../registry/loader.js';
import type { ToolDefinition } from '../../registry/types.js';
import { createIdentityAndMeaningTools } from './identity-meaning-tools.js';
import { createIntegrationTools } from './integration-tools.js';
import { createProcessingTools } from './processing-tools.js';
import { createRecognitionTools } from './recognition-tools.js';

export type LivekitToolFactory = typeof llm.tool;

const lifeTransitionsTools: ToolDefinition[] = [
  ...createRecognitionTools(llm.tool),
  ...createProcessingTools(llm.tool),
  ...createIdentityAndMeaningTools(llm.tool),
  ...createIntegrationTools(llm.tool),
];

export const { getToolDefinitions, domain, definitions } = createDomainExport(
  'life-transitions',
  lifeTransitionsTools
);

export default getToolDefinitions;
