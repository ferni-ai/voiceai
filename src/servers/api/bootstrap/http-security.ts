/**
 * HTTP request security, CORS, subdomain routing, and DDoS protection helpers.
 *
 * @module servers/api/bootstrap/http-security
 */

import type http from 'http';
import { createLogger } from '../../../utils/safe-logger.js';
import { customSiteSubdomain } from '../../shared/custom-site-host.js';
import {
  handleHealthEndpoint,
  handleSecurityMonitoring,
  hardenServer,
  registerDDoSAlertCallback,
  startDDoSMonitoring,
} from '../../../utils/ddos-protection.js';
import { notifyDDoSAlert } from '../../../services/slack-notifications.js';

const log = createLogger({ module: 'APIServer' });

export interface RequestTarget {
  parsedUrl: URL;
  pathname: string;
}

/**
 * Parses the request URL and rewrites *.ferni.ai custom-agent subdomains to /sites/<subdomain>.
 */
export function resolveRequestTarget(req: http.IncomingMessage): RequestTarget {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  let { pathname } = parsedUrl;

  const host = req.headers.host || '';
  const subdomain = customSiteSubdomain(host);
  if (subdomain) {
    pathname = `/sites/${subdomain}${pathname === '/' ? '' : pathname}`;
    log.debug({ host, subdomain, rewrittenPath: pathname }, 'Subdomain routing');
  }

  return { parsedUrl, pathname };
}

/**
 * Handles built-in DDoS-protected health and admin security monitoring endpoints.
 */
export function handleDDoSAndSecurityEndpoints(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string
): boolean {
  if (handleHealthEndpoint(req, res, pathname, 'bogle-ui')) {
    return true;
  }
  if (handleSecurityMonitoring(req, res, pathname)) {
    return true;
  }
  return false;
}

/**
 * Hardens the HTTP server against slowloris/DDoS and registers Slack DDoS alerting.
 * Returns the cleanup callback to stop periodic monitoring.
 */
export function setupServerSecurityAndDDoS(server: http.Server): () => void {
  hardenServer(server);
  registerDDoSAlertCallback(async (details) => {
    await notifyDDoSAlert(details);
  });
  return startDDoSMonitoring('ui-server', 30_000);
}
