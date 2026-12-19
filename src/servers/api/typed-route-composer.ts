/**
 * Typed Default-Deny HTTP Route Middleware Composer.
 *
 * Replaces ad-hoc `if (pathname.startsWith(...))` route boilerplate with a
 * declarative, zero-dependency HTTP composer enforcing:
 * - Allowlisted CORS & preflight handling
 * - Default-deny authentication (`user` | `admin` | explicit `public`)
 * - Optional distributed rate-limit hook (429 with `Retry-After`)
 * - Strict Zod JSON body parsing with payload byte cap
 * - W3C `traceparent` correlation echo header
 *
 * @module servers/api/typed-route-composer
 */

import type { IncomingMessage, ServerResponse } from 'http';
import type { z } from 'zod';
import { requireAdmin, requireAuth, type AuthContext } from '../../api/auth-middleware.js';
import { parseBody, sendError, sendJSON } from '../../api/helpers.js';

type RouteHttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';
type RouteAuthMode = 'user' | 'admin' | 'public';

interface RateLimitVerdict {
  readonly allowed: boolean;
  readonly retryAfterSeconds?: number;
}

interface TypedRouteContext<TBody> {
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly pathname: string;
  readonly auth: AuthContext | null;
  readonly body: TBody;
  readonly traceparent: string | null;
}

interface TypedRouteSpec<TSchema extends z.ZodTypeAny | undefined = undefined> {
  readonly method: RouteHttpMethod;
  readonly path: string;
  readonly auth: RouteAuthMode;
  readonly bodySchema?: TSchema;
  readonly rateLimitCheck?: (
    req: IncomingMessage,
    auth: AuthContext | null
  ) => Promise<RateLimitVerdict> | RateLimitVerdict;
  readonly handler: (
    ctx: TypedRouteContext<TSchema extends z.ZodTypeAny ? z.infer<TSchema> : undefined>
  ) => Promise<{ readonly status?: number; readonly data: unknown }>;
}

interface RouteComposerOptions {
  readonly allowedOrigins?: readonly string[];
  readonly authenticateUser?: (
    req: IncomingMessage,
    res: ServerResponse
  ) => Promise<AuthContext | null>;
  readonly authenticateAdmin?: (
    req: IncomingMessage,
    res: ServerResponse
  ) => Promise<AuthContext | null>;
}

const DEFAULT_ALLOWED_ORIGINS = new Set([
  'https://app.ferni.ai',
  'https://ferni.ai',
  'https://ferni-prod.web.app',
  'http://localhost:3000',
  'http://localhost:5173',
]);

function applyAllowlistedCors(
  req: IncomingMessage,
  res: ServerResponse,
  allowedOrigins: ReadonlySet<string>
): void {
  const originHeader = req.headers.origin;
  const origin = typeof originHeader === 'string' ? originHeader : '';
  if (origin !== '' && allowedOrigins.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Admin-Key, traceparent'
  );
}

function readTraceparent(req: IncomingMessage): string | null {
  const raw = req.headers.traceparent;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/.test(trimmed) ? trimmed : null;
}

async function resolveRouteAuth(
  mode: RouteAuthMode,
  req: IncomingMessage,
  res: ServerResponse,
  options: RouteComposerOptions
): Promise<{ readonly ok: boolean; readonly auth: AuthContext | null }> {
  if (mode === 'public') return { ok: true, auth: null };
  const authFn =
    mode === 'admin'
      ? (options.authenticateAdmin ?? requireAdmin)
      : (options.authenticateUser ?? requireAuth);
  const auth = await authFn(req, res);
  if (!auth) return { ok: false, auth: null };
  return { ok: true, auth };
}

/**
 * Define a single typed route preserving exact `z.infer<TSchema>` body inference.
 */
export function defineTypedRoute<TSchema extends z.ZodTypeAny | undefined = undefined>(
  spec: TypedRouteSpec<TSchema>
): TypedRouteSpec<z.ZodTypeAny | undefined> {
  return spec as TypedRouteSpec<z.ZodTypeAny | undefined>;
}

/**
 * Create a composed HTTP handler from declarative, default-deny route definitions.
 */
export function createTypedRouteComposer(
  routes: ReadonlyArray<TypedRouteSpec<z.ZodTypeAny | undefined>>,
  options: RouteComposerOptions = {}
): (req: IncomingMessage, res: ServerResponse, pathname: string) => Promise<boolean> {
  const allowedOrigins = options.allowedOrigins
    ? new Set(options.allowedOrigins)
    : DEFAULT_ALLOWED_ORIGINS;

  return async (req, res, pathname) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const matchingPathRoutes = routes.filter((r) => r.path === pathname);
    if (matchingPathRoutes.length === 0) return false;

    applyAllowlistedCors(req, res, allowedOrigins);
    const traceparent = readTraceparent(req);
    if (traceparent !== null) {
      res.setHeader('traceparent', traceparent);
    }

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return true;
    }

    const matched = matchingPathRoutes.find((r) => r.method === method);
    if (!matched) {
      sendError(res, `Method ${method} not allowed`, 405);
      return true;
    }

    const authResult = await resolveRouteAuth(matched.auth, req, res, options);
    if (!authResult.ok) return true;

    if (matched.rateLimitCheck) {
      const verdict = await matched.rateLimitCheck(req, authResult.auth);
      if (!verdict.allowed) {
        if (verdict.retryAfterSeconds !== undefined) {
          res.setHeader('Retry-After', String(verdict.retryAfterSeconds));
        }
        sendError(res, 'Rate limit exceeded', 429);
        return true;
      }
    }

    let validatedBody: unknown = undefined;
    if (matched.bodySchema) {
      let rawBody: unknown;
      try {
        rawBody = await parseBody<unknown>(req);
      } catch {
        sendError(res, 'Invalid JSON body', 400);
        return true;
      }
      const parsed = matched.bodySchema.safeParse(rawBody);
      if (!parsed.success) {
        sendError(res, 'Request payload failed schema validation', 400);
        return true;
      }
      validatedBody = parsed.data;
    }

    const outcome = await matched.handler({
      req,
      res,
      pathname,
      auth: authResult.auth,
      body: validatedBody as never,
      traceparent,
    });
    sendJSON(res, outcome.data, outcome.status ?? 200);
    return true;
  };
}
