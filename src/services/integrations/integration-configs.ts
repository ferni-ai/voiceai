/**
 * Integration Configs
 *
 * The configuration of every supported integration, keyed by id. Kept apart from the hub so
 * the rate limiter can read it without importing the hub, which imports the rate limiter.
 *
 * @module services/integrations/integration-configs
 */

import type { IntegrationConfig } from './types.js';

/**
 * All supported integrations with their configurations
 */
export const INTEGRATIONS: Record<string, IntegrationConfig> = {
  // Already implemented
  gmail: {
    id: 'gmail',
    name: 'Gmail',
    authType: 'oauth2',
    // No scopes requested here: Gmail read is never granted (restricted scope, CASA), and
    // gmail.send is its own grant (services/identity/gmail-send-as-user.ts).
    baseUrl: 'https://gmail.googleapis.com/gmail/v1',
    rateLimits: { requests: 250, windowMs: 60000 },
    docsUrl: 'https://developers.google.com/gmail/api',
    enabled: true,
  },
  google_calendar: {
    id: 'google_calendar',
    name: 'Google Calendar',
    authType: 'oauth2',
    scopes: [
      'https://www.googleapis.com/auth/calendar',
      'https://www.googleapis.com/auth/calendar.events',
    ],
    baseUrl: 'https://www.googleapis.com/calendar/v3',
    rateLimits: { requests: 500, windowMs: 60000 },
    docsUrl: 'https://developers.google.com/calendar',
    enabled: true,
  },
  plaid: {
    id: 'plaid',
    name: 'Plaid Banking',
    authType: 'api_key',
    baseUrl: 'https://production.plaid.com',
    rateLimits: { requests: 100, windowMs: 60000 },
    docsUrl: 'https://plaid.com/docs/',
    enabled: true,
  },
  spotify: {
    id: 'spotify',
    name: 'Spotify',
    authType: 'oauth2',
    scopes: [
      'user-read-playback-state',
      'user-modify-playback-state',
      'user-read-currently-playing',
      'playlist-read-private',
      'playlist-modify-public',
      'playlist-modify-private',
      'user-library-read',
      'user-top-read',
    ],
    baseUrl: 'https://api.spotify.com/v1',
    rateLimits: { requests: 180, windowMs: 60000 },
    docsUrl: 'https://developer.spotify.com/documentation/web-api',
    enabled: true,
  },
  twilio: {
    id: 'twilio',
    name: 'Twilio SMS/Voice',
    authType: 'basic',
    baseUrl: 'https://api.twilio.com/2010-04-01',
    rateLimits: { requests: 100, windowMs: 1000 },
    webhookPath: '/webhooks/twilio',
    docsUrl: 'https://www.twilio.com/docs',
    enabled: true,
  },

  // New integrations for Life Automation
  uber: {
    id: 'uber',
    name: 'Uber',
    authType: 'oauth2',
    scopes: ['profile', 'request', 'request_receipt', 'places'],
    baseUrl: 'https://api.uber.com/v1.2',
    rateLimits: { requests: 2000, windowMs: 3600000 }, // 2000/hour
    webhookPath: '/webhooks/uber',
    docsUrl: 'https://developer.uber.com/docs/riders/introduction',
    enabled: true,
  },
  lyft: {
    id: 'lyft',
    name: 'Lyft',
    authType: 'oauth2',
    scopes: ['public', 'rides.read', 'rides.request', 'profile'],
    baseUrl: 'https://api.lyft.com/v1',
    rateLimits: { requests: 1000, windowMs: 3600000 },
    webhookPath: '/webhooks/lyft',
    docsUrl: 'https://developer.lyft.com/docs',
    enabled: true,
  },
  instacart: {
    id: 'instacart',
    name: 'Instacart',
    authType: 'oauth2',
    scopes: ['orders.create', 'orders.read', 'catalog.read'],
    baseUrl: 'https://connect.instacart.com/v2',
    rateLimits: { requests: 100, windowMs: 60000 },
    webhookPath: '/webhooks/instacart',
    requiresPartnership: true,
    docsUrl: 'https://docs.instacart.com/',
    enabled: false, // Requires partnership
  },
  doordash: {
    id: 'doordash',
    name: 'DoorDash',
    authType: 'api_key',
    baseUrl: 'https://openapi.doordash.com',
    rateLimits: { requests: 100, windowMs: 60000 },
    webhookPath: '/webhooks/doordash',
    requiresPartnership: true,
    docsUrl: 'https://developer.doordash.com/',
    enabled: false, // Requires partnership
  },
  google_maps: {
    id: 'google_maps',
    name: 'Google Maps',
    authType: 'api_key',
    // Filled in by integration-hub.ts, the file that calls Maps and reads its key; read the
    // Maps config through the hub (getIntegrationHub().get('google_maps')), not from here.
    baseUrl: '',
    rateLimits: { requests: 50, windowMs: 1000 }, // 50 QPS
    docsUrl: 'https://developers.google.com/maps/documentation',
    enabled: true,
  },
  google_cloud_storage: {
    id: 'google_cloud_storage',
    name: 'Google Cloud Storage',
    authType: 'oauth2',
    scopes: ['https://www.googleapis.com/auth/devstorage.read_write'],
    baseUrl: 'https://storage.googleapis.com/storage/v1',
    rateLimits: { requests: 1000, windowMs: 60000 },
    docsUrl: 'https://cloud.google.com/storage/docs',
    enabled: true,
  },
  google_vision: {
    id: 'google_vision',
    name: 'Google Cloud Vision (OCR)',
    authType: 'api_key',
    baseUrl: 'https://vision.googleapis.com/v1',
    rateLimits: { requests: 1800, windowMs: 60000 },
    docsUrl: 'https://cloud.google.com/vision/docs',
    enabled: true,
  },
};
