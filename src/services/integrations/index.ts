/**
 * Integration Hub
 *
 * Central module for managing all external API integrations.
 * Provides unified OAuth, rate limiting, and webhook handling.
 *
 * @module services/integrations
 */

// Types
export type {
  AuthType,
  RateLimitConfig,
  IntegrationConfig,
  OAuthConfig,
  OAuthTokens,
  OAuthState,
  ConnectionStatus,
  IntegrationConnection,
  RateLimitState,
  RateLimitResult,
  ApiRequestConfig,
  ApiResponse,
  IntegrationRegistry,
} from './types.js';

// Integration Hub
export {
  IntegrationHub,
  getIntegrationHub,
  resetIntegrationHub,
  INTEGRATIONS,
} from './integration-hub.js';

// OAuth Manager
export { OAuthManager, getOAuthManager } from './oauth-manager.js';

// OAuth Token Store
export {
  saveOAuthTokens,
  getOAuthTokens,
  updateOAuthTokens,
  deleteOAuthTokens,
  getConnectionStatus,
  getConnectedIntegrations,
  markConnectionError,
  needsRefresh,
  type StoredOAuthToken,
  type TokenStoreResult,
} from './oauth-token-store.js';

// Rate Limiter
export {
  RateLimiter,
  hasGlobalRateLimit,
  getRateLimitConfig,
  formatRateLimit,
} from './rate-limiter.js';

// API Clients
export {
  InstacartClient,
  getInstacartClient,
  resetInstacartClient,
} from './instacart/instacart-client.js';
export { UberClient, getUberClient, resetUberClient } from './uber/uber-client.js';
export { LyftClient, getLyftClient, resetLyftClient } from './lyft/lyft-client.js';

// ActionGate-Verified Provider Write Adapters (Wave 10 PR 10.3)
export { GoogleCalendarWriteAdapter } from './google-calendar-write.js';
export { GmailWriteAdapter } from './gmail-adapter.js';
export { OutlookWriteAdapter } from './outlook-adapter.js';
export { ReminderDeliveryAdapter } from './reminder-delivery-adapter.js';
export {
  ChiefOfStaffTaskAdapter,
  type ChiefOfStaffTaskStorePort,
  type ManagedTaskPriority,
  type ManagedTaskRecord,
} from './chief-of-staff-task-adapter.js';
