/**
 * Public barrel for Workplace & Knowledge Connectors (Slack, Notion, Google Drive,
 * Linear, Jira, GitHub).
 *
 * @module services/workplace
 */

export { createWorkplaceAction } from './actions.js';
export { searchWorkplace, type WorkplaceProvider } from './connectors.js';
