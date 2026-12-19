/**
 * Dynamic Tool Loader - Workplace topic keys that load the productivity domain
 * (searchWorkplaceContext, sendWorkplaceMessage, createWorkplaceIssue).
 *
 * @module tools/dynamic-loader/workplace-topics
 */

import type { ToolDomain } from '../registry/types.js';

const WORKPLACE: ToolDomain[] = ['productivity'];

export const WORKPLACE_TOPICS: Record<string, ToolDomain[]> = {
  slack: WORKPLACE,
  notion: WORKPLACE,
  'google drive': WORKPLACE,
  gdrive: WORKPLACE,
  linear: WORKPLACE,
  jira: WORKPLACE,
  github: WORKPLACE,
  'pull request': WORKPLACE,
  ticket: WORKPLACE,
  tickets: WORKPLACE,
  sprint: WORKPLACE,
  backlog: WORKPLACE,
  confluence: WORKPLACE,
  wiki: WORKPLACE,
  workspace: WORKPLACE,
};
