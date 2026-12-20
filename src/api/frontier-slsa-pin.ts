/**
 * Frontier SLSA Supply-Chain & Digest-Pinning Audit Route:
 * - POST /api/v1/admin/operations/slsa-digest-pin-audit
 *
 * Mounted inside `handleAdminOperationsRoutes` AFTER admin auth (`requireAdmin`)
 * and rate-limiting. Uses bounded `parseJsonBodySafe` (413/400 protection).
 *
 * @module api/frontier-slsa-pin
 */

import type { IncomingMessage, ServerResponse } from 'http';
import {
  auditSupplyChainDigestPinning,
  type DockerfileInput,
  type TerraformInput,
} from '../diagnostics/slsa-digest-pin-auditor.js';
import { parseJsonBodySafe } from '../utils/ddos-protection.js';

const ROUTE_PATH = '/api/v1/admin/operations/slsa-digest-pin-audit';
const MAX_FILES = 50;
const MAX_CONTENT_CHARS = 32_000;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function isFileEntry(raw: unknown): raw is { path: string; content: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  return (
    typeof rec.path === 'string' &&
    rec.path.length > 0 &&
    rec.path.length <= 256 &&
    typeof rec.content === 'string' &&
    rec.content.length <= MAX_CONTENT_CHARS
  );
}

function parseFileList(raw: unknown): DockerfileInput[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_FILES) return null;
  if (!raw.every(isFileEntry)) return null;
  return raw.map((item) => ({ path: item.path, content: item.content }));
}

function parseTerraformList(raw: unknown): TerraformInput[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_FILES) return null;
  if (!raw.every(isFileEntry)) return null;
  return raw.map((item) => {
    const rec = item as Record<string, unknown>;
    const env =
      rec.environment === 'prod' || rec.environment === 'dev' || rec.environment === 'staging'
        ? rec.environment
        : undefined;
    return { path: item.path, content: item.content, ...(env ? { environment: env } : {}) };
  });
}

function parseForbiddenProjects(raw: unknown): string[] | undefined {
  if (
    Array.isArray(raw) &&
    raw.length <= 20 &&
    raw.every((p) => typeof p === 'string' && p.trim().length > 0)
  ) {
    return raw as string[];
  }
  return undefined;
}

export async function handleFrontierSlsaPinRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (pathname !== ROUTE_PATH) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const parsed = await parseJsonBodySafe<unknown>(req, res);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    if (!res.headersSent) sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  const body = parsed as Record<string, unknown>;
  const dockerfiles = parseFileList(body.dockerfiles);
  const terraformFiles = parseTerraformList(body.terraformFiles);
  if (dockerfiles === null || terraformFiles === null) {
    sendJson(res, 400, {
      error:
        'Expected dockerfiles[] (and optional terraformFiles[]) with bounded { path, content } entries',
    });
    return true;
  }

  const forbiddenProjects = parseForbiddenProjects(body.forbiddenProjects);
  const report = auditSupplyChainDigestPinning({
    dockerfiles,
    terraformFiles,
    ...(forbiddenProjects ? { forbiddenProjects } : {}),
    ...(typeof body.requireNonRootUser === 'boolean'
      ? { requireNonRootUser: body.requireNonRootUser }
      : {}),
    ...(typeof body.requireGcsBackend === 'boolean'
      ? { requireGcsBackend: body.requireGcsBackend }
      : {}),
  });

  sendJson(res, 200, { success: true, report });
  return true;
}
