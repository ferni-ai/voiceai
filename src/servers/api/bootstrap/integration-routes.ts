/**
 * Local API server routes and external integration dispatchers
 * (health, tokens, OAuth, calendar, smart home, wearables, music, ambient/BTH).
 *
 * @module servers/api/bootstrap/integration-routes
 */

import type http from 'http';
import { handleAppConfigIos } from '../../../api/app-config-ios.js';
import {
  handlePlaidRoutes,
  handleSpotifyRoutes,
  handleHealthRoutes,
  handleTokenRoutes,
  handleGoogleCalendarRoutes,
  handleGmailSendRoutes,
  handleAppleCalendarRoutes,
  handleMicrosoftCalendarRoutes,
  handleOAuthStartRoute,
  handleMusicRoutes,
  handleAgentRoutes,
  handlePushRoutes,
  handleWebhookRoutes,
  handleEcobeeRoutes,
  handleSmartHomeRoutes,
  handleVibeRoutes,
  handleOuraRoutes,
  handleAppleHealthRoutes,
  handleAppleNotification,
  handleIntelligentRoutingRoutes,
  handleAmbientModeRoutes,
  handleBTHIntelligenceRoutes,
  handleWearablesRoutes,
} from '../routes/index.js';
import { toParsedQueryUrl } from './route-helpers.js';
import { handleFrontierCoachingRoutes } from '../routes/frontier-coaching.js';
import { handleFrontierKvCacheStabilityRoute } from '../routes/frontier-kv-cache-stability.js';

async function dispatchOAuthRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (await handleOAuthStartRoute(req, res, pathname)) return true;
  // Before the calendar routes: it takes /auth/google/callback for gmail_send states only.
  if (await handleGmailSendRoutes(req, res, pathname, parsedUrl)) return true;
  if (await handleGoogleCalendarRoutes(req, res, pathname, parsedUrl)) return true;
  if (await handleAppleCalendarRoutes(req, res, pathname, parsedUrl)) return true;
  if (await handleMicrosoftCalendarRoutes(req, res, pathname, parsedUrl)) return true;
  return false;
}

async function dispatchDeviceAndSmartHomeRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (pathname.startsWith('/api/oura')) {
    if (await handleOuraRoutes(req, res, pathname, parsedUrl)) return true;
  }
  if (pathname.startsWith('/api/apple-health')) {
    if (await handleAppleHealthRoutes(req, res, pathname, parsedUrl)) return true;
  }
  if (pathname === '/api/apple/notifications') {
    await handleAppleNotification(req, res);
    return true;
  }
  if (pathname.startsWith('/api/webhooks')) {
    if (await handleWebhookRoutes(req, res, pathname, parsedUrl)) return true;
  }
  if (pathname.startsWith('/api/ecobee')) {
    if (await handleEcobeeRoutes(req, res, pathname, parsedUrl)) return true;
  }
  if (pathname.startsWith('/api/smart-home')) {
    if (await handleSmartHomeRoutes(req, res, pathname, parsedUrl)) return true;
  }
  if (pathname.startsWith('/api/vibe')) {
    if (await handleVibeRoutes(req, res, pathname)) return true;
  }
  if (pathname.startsWith('/api/intelligent-routing')) {
    if (await handleIntelligentRoutingRoutes(req, res, pathname, toParsedQueryUrl(parsedUrl))) {
      return true;
    }
  }
  if (pathname.startsWith('/api/ambient-mode')) {
    if (await handleAmbientModeRoutes(req, res, pathname, parsedUrl)) return true;
  }
  if (pathname.startsWith('/api/bth')) {
    if (await handleBTHIntelligenceRoutes(req, res)) return true;
  }
  if (pathname.startsWith('/api/frontier/coaching')) {
    if (await handleFrontierCoachingRoutes(req, res, pathname)) return true;
  }
  if (pathname === '/api/frontier/kv-cache-stability') {
    if (await handleFrontierKvCacheStabilityRoute(req, res, pathname)) return true;
  }
  return false;
}

/**
 * Dispatches local server routes (health, tokens, OAuth, integrations, smart home).
 * Rejections propagate to the server's top-level respondOnRejection handler.
 */
export async function dispatchIntegrationRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (handleAppConfigIos(req, res, pathname) || (await handleHealthRoutes(req, res, pathname))) {
    return true;
  }
  if (await handleTokenRoutes(req, res, pathname, parsedUrl)) return true;

  if (pathname.startsWith('/plaid') && (await handlePlaidRoutes(req, res, pathname, parsedUrl))) {
    return true;
  }
  if (
    pathname.startsWith('/spotify') &&
    (await handleSpotifyRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (
    pathname.startsWith('/wearables') &&
    (await handleWearablesRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }
  if (pathname.startsWith('/auth/') && (await dispatchOAuthRoutes(req, res, pathname, parsedUrl))) {
    return true;
  }
  if (pathname.startsWith('/api/music') && (await handleMusicRoutes(req, res, pathname))) {
    return true;
  }
  if (
    (pathname.startsWith('/api/agents') || pathname === '/api/team/order') &&
    (await handleAgentRoutes(req, res, pathname))
  ) {
    return true;
  }
  if (pathname.startsWith('/api/push') && (await handlePushRoutes(req, res, pathname))) {
    return true;
  }

  return dispatchDeviceAndSmartHomeRoutes(req, res, pathname, parsedUrl);
}
