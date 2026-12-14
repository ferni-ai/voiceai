/**
 * Local integration route mounts for the UI/API server.
 * Extracted from src/servers/api/index.ts to keep server modules small and focused.
 */

import type http from 'http';
import type { UrlWithParsedQuery } from 'url';
import { handleAppConfigIos } from '../../api/app-config-ios.js';
import {
  handleAgentRoutes,
  handleAmbientModeRoutes,
  handleAppleCalendarRoutes,
  handleAppleHealthRoutes,
  handleAppleNotification,
  handleBTHIntelligenceRoutes,
  handleEcobeeRoutes,
  handleGmailSendRoutes,
  handleGoogleCalendarRoutes,
  handleHealthRoutes,
  handleIntelligentRoutingRoutes,
  handleMicrosoftCalendarRoutes,
  handleMusicRoutes,
  handleOAuthStartRoute,
  handleOuraRoutes,
  handlePlaidRoutes,
  handlePushRoutes,
  handleSmartHomeRoutes,
  handleSpotifyRoutes,
  handleTokenRoutes,
  handleVibeRoutes,
  handleWearablesRoutes,
  handleWebhookRoutes,
} from './routes/index.js';

export async function handleLocalApiRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  if (handleAppConfigIos(req, res, pathname) || (await handleHealthRoutes(req, res, pathname))) {
    return true;
  }

  // Token routes (LiveKit tokens, demo sessions)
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

  // OAuth connect: authenticated start, then Google / Apple / Microsoft calendar
  if (pathname.startsWith('/auth/')) {
    if (await handleOAuthStartRoute(req, res, pathname)) return true;
    // Before calendar routes: takes /auth/google/callback for gmail_send states only.
    if (await handleGmailSendRoutes(req, res, pathname, parsedUrl)) return true;
    if (await handleGoogleCalendarRoutes(req, res, pathname, parsedUrl)) return true;
    if (await handleAppleCalendarRoutes(req, res, pathname, parsedUrl)) return true;
    if (await handleMicrosoftCalendarRoutes(req, res, pathname, parsedUrl)) return true;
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

  if (pathname.startsWith('/api/oura') && (await handleOuraRoutes(req, res, pathname, parsedUrl))) {
    return true;
  }

  if (
    pathname.startsWith('/api/apple-health') &&
    (await handleAppleHealthRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }

  if (pathname === '/api/apple/notifications') {
    await handleAppleNotification(req, res);
    return true;
  }

  if (
    pathname.startsWith('/api/webhooks') &&
    (await handleWebhookRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }

  if (
    pathname.startsWith('/api/ecobee') &&
    (await handleEcobeeRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }

  if (
    pathname.startsWith('/api/smart-home') &&
    (await handleSmartHomeRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }

  if (pathname.startsWith('/api/vibe') && (await handleVibeRoutes(req, res, pathname))) {
    return true;
  }

  if (pathname.startsWith('/api/intelligent-routing')) {
    if (
      await handleIntelligentRoutingRoutes(
        req,
        res,
        pathname,
        parsedUrl as unknown as UrlWithParsedQuery
      )
    ) {
      return true;
    }
  }

  if (
    pathname.startsWith('/api/ambient-mode') &&
    (await handleAmbientModeRoutes(req, res, pathname, parsedUrl))
  ) {
    return true;
  }

  if (pathname.startsWith('/api/bth') && (await handleBTHIntelligenceRoutes(req, res))) {
    return true;
  }

  return false;
}
