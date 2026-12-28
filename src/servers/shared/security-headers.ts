/**
 * Security Headers Configuration
 *
 * Implements OWASP security header recommendations:
 * - HSTS (HTTP Strict Transport Security)
 * - CSP (Content Security Policy)
 * - X-Frame-Options
 * - X-Content-Type-Options
 * - Referrer-Policy
 * - Permissions-Policy
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { createLogger } from '../../utils/safe-logger.js';
import { customSiteSubdomain } from './custom-site-host.js';

const log = createLogger({ module: 'SecurityHeaders' });

/**
 * Security headers configuration
 */
interface SecurityHeadersConfig {
  /** Enable HSTS (default: true in production) */
  hsts?: boolean;
  /** HSTS max-age in seconds (default: 1 year) */
  hstsMaxAge?: number;
  /** Include subdomains in HSTS (default: true) */
  hstsIncludeSubdomains?: boolean;
  /** Enable CSP (default: true) */
  csp?: boolean;
  /** Custom CSP directives */
  cspDirectives?: Record<string, string[]>;
  /** Enable X-Frame-Options (default: true) */
  frameOptions?: boolean;
  /** X-Frame-Options value (default: by request path, see frameOptionsFor) */
  frameOptionsValue?: 'DENY' | 'SAMEORIGIN';
  /** The request's URL path (req.url), which picks the default X-Frame-Options */
  requestPath?: string;
  /** Enable X-Content-Type-Options (default: true) */
  contentTypeOptions?: boolean;
  /** Enable Referrer-Policy (default: true) */
  referrerPolicy?: boolean;
  /** Referrer-Policy value */
  referrerPolicyValue?: string;
  /** Enable Permissions-Policy (default: true) */
  permissionsPolicy?: boolean;
  /** Permissions-Policy value (default: camera and screen capture off) */
  permissionsPolicyValue?: string;
}

/**
 * Default CSP directives for API routes
 */
const DEFAULT_CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  // SECURITY: Allow specific CDN hosts for scripts
  // Note: Removed 'strict-dynamic' because it disables host-based allowlisting
  'script-src': [
    "'self'",
    "'unsafe-inline'", // Needed for inline scripts in HTML pages
    'https://apis.google.com',
    'https://cdn.jsdelivr.net',
    'https://js.stripe.com',
  ],
  // Allow inline styles for HTML pages
  'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  'font-src': ["'self'", 'https://fonts.gstatic.com', 'https://constellation-static.web.vanguard.com'],
  'img-src': ["'self'", 'data:', 'https:', 'blob:'],
  'connect-src': [
    "'self'",
    'https://*.livekit.cloud',
    'wss://*.livekit.cloud',
    'https://*.firebaseio.com',
    'https://*.googleapis.com',
    'https://api.stripe.com',
    'https://api.cartesia.ai',
    'https://api.openai.com',
    'https://cdn.jsdelivr.net',
    'https://fonts.gstatic.com',
    'https://constellation-static.web.vanguard.com', // Vanguard fonts
  ],
  'media-src': ["'self'", 'blob:', 'https:'],
  'object-src': ["'none'"],
  'frame-ancestors': ["'self'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'upgrade-insecure-requests': [],
};

/**
 * Build CSP header value from directives
 */
function buildCspHeader(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([directive, values]) => {
      if (values.length === 0) {
        return directive;
      }
      return `${directive} ${values.join(' ')}`;
    })
    .join('; ');
}

/**
 * Default Permissions-Policy
 */
const DEFAULT_PERMISSIONS_POLICY = [
  'accelerometer=()',
  'ambient-light-sensor=()',
  'autoplay=(self)',
  'battery=()',
  'camera=()',
  'cross-origin-isolated=()',
  'display-capture=()',
  'document-domain=()',
  'encrypted-media=()',
  'execution-while-not-rendered=()',
  'execution-while-out-of-viewport=()',
  'fullscreen=(self)',
  'geolocation=()',
  'gyroscope=()',
  'keyboard-map=()',
  'magnetometer=()',
  'microphone=(self)', // Needed for voice
  'midi=()',
  'navigation-override=()',
  'payment=()',
  'picture-in-picture=(self)',
  'publickey-credentials-create=(self)', // passkeys for approvals
  'publickey-credentials-get=(self)',
  'screen-wake-lock=()',
  'sync-xhr=(self)',
  'usb=()',
  'web-share=(self)',
  'xr-spatial-tracking=()',
].join(', ');

/**
 * The policy for the app's own pages. Show Ferni (apps/web/src/ui/show-ferni) needs the
 * camera and screen capture, and only the dev host is built with it, so only DEPLOY_ENV=dev
 * allows them, for its own origin. Everywhere else they stay off.
 */
function appPagePermissionsPolicy(): string {
  if (process.env.DEPLOY_ENV !== 'dev') return DEFAULT_PERMISSIONS_POLICY;
  return DEFAULT_PERMISSIONS_POLICY.replace('camera=()', 'camera=(self)').replace(
    'display-capture=()',
    'display-capture=(self)'
  );
}

/** Pages the app frames itself: the admin Avatar Soul page frames the avatar lab. */
const SAME_ORIGIN_FRAMED_PATHS: ReadonlySet<string> = new Set(['/avatar-lab']);

/** SAMEORIGIN for exactly those paths (query ignored); DENY for every other page. */
function frameOptionsFor(requestPath = ''): 'DENY' | 'SAMEORIGIN' {
  const pathname = requestPath.split(/[?#]/, 1)[0];
  return SAME_ORIGIN_FRAMED_PATHS.has(pathname) ? 'SAMEORIGIN' : 'DENY';
}

/**
 * Check if running in production
 */
function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

/**
 * Set security headers on response
 */
function setSecurityHeaders(res: ServerResponse, config: SecurityHeadersConfig = {}): void {
  const inProduction = isProduction();

  // HSTS - Only in production with HTTPS
  if ((config.hsts ?? inProduction) && inProduction) {
    const maxAge = config.hstsMaxAge ?? 31536000; // 1 year
    const includeSubdomains = config.hstsIncludeSubdomains ?? true;
    let hstsValue = `max-age=${maxAge}`;
    if (includeSubdomains) {
      hstsValue += '; includeSubDomains';
    }
    // Note: preload should only be added after verifying the site works with HSTS
    res.setHeader('Strict-Transport-Security', hstsValue);
  }

  // CSP
  if (config.csp !== false) {
    const directives = {
      ...DEFAULT_CSP_DIRECTIVES,
      ...config.cspDirectives,
    };
    const cspHeader = buildCspHeader(directives);

    // Use Content-Security-Policy-Report-Only in development
    if (inProduction) {
      res.setHeader('Content-Security-Policy', cspHeader);
    } else {
      res.setHeader('Content-Security-Policy-Report-Only', cspHeader);
    }
  }

  // X-Frame-Options
  if (config.frameOptions !== false) {
    res.setHeader(
      'X-Frame-Options',
      config.frameOptionsValue ?? frameOptionsFor(config.requestPath)
    );
  }

  // X-Content-Type-Options
  if (config.contentTypeOptions !== false) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }

  // Referrer-Policy
  if (config.referrerPolicy !== false) {
    res.setHeader(
      'Referrer-Policy',
      config.referrerPolicyValue ?? 'strict-origin-when-cross-origin'
    );
  }

  // Permissions-Policy
  if (config.permissionsPolicy !== false) {
    res.setHeader(
      'Permissions-Policy',
      config.permissionsPolicyValue ?? DEFAULT_PERMISSIONS_POLICY
    );
  }

  // Additional security headers
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Download-Options', 'noopen');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
}

/**
 * Security headers for one request to the UI server: the defaults, with
 * X-Frame-Options picked by the request's path (frameOptionsFor) and the app
 * pages' Permissions-Policy. A custom site's subdomain serves /sites/<x>/...,
 * never the app's framed pages: DENY, and no camera.
 */
export function setRequestSecurityHeaders(req: IncomingMessage, res: ServerResponse): void {
  const appPath = customSiteSubdomain(req.headers.host) ? undefined : req.url;
  setSecurityHeaders(res, {
    requestPath: appPath,
    permissionsPolicyValue: appPath === undefined ? undefined : appPagePermissionsPolicy(),
  });
}

/**
 * Create security headers middleware
 */
export function securityHeadersMiddleware(config?: SecurityHeadersConfig) {
  return (res: ServerResponse): void => {
    setSecurityHeaders(res, config);
  };
}

/**
 * Stricter CSP for API routes (no script execution)
 */
export const API_CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'none'"],
  'frame-ancestors': ["'none'"],
};

/**
 * Set API-specific security headers (stricter CSP)
 */
export function setApiSecurityHeaders(res: ServerResponse): void {
  setSecurityHeaders(res, {
    cspDirectives: API_CSP_DIRECTIVES,
    frameOptionsValue: 'DENY',
  });
}

/**
 * Validate and log security header configuration
 */
export function validateSecurityConfig(): void {
  const inProduction = isProduction();

  if (inProduction) {
    log.info('Security headers enabled for production');
  } else {
    log.debug('Security headers in report-only mode for development');
  }
}
