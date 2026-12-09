/**
 * GET /api/capabilities: public boolean feature flags that gate web-to-server
 * API routes, so the web app can negotiate server support instead of calling a
 * flag-disabled route and triggering HTTP 404 console errors.
 *
 * @module api/routes/capabilities
 */
import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../config/env-flag.js';
import { sendJSON } from '../helpers.js';

export const CAPABILITIES_PATH = '/api/capabilities';

export interface ServerCapabilities {
  promisesPanel: boolean;
  memoryView: boolean;
}

/** Current server-side capabilities derived from env on/off flags. */
export function serverCapabilities(): ServerCapabilities {
  return {
    promisesPanel: flagOn('PROMISES_PANEL'),
    memoryView: flagOn('MEMORY_VIEW'),
  };
}

/** Answers GET /api/capabilities with 200 OK; returns false for any other path/method. */
export function handleCapabilitiesRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): boolean {
  if (pathname !== CAPABILITIES_PATH || req.method !== 'GET') return false;
  sendJSON(res, { success: true, ...serverCapabilities() });
  return true;
}
