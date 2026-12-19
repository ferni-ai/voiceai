/**
 * Frontier Admin Route: Feature-Flag Graduation & Combinatorial Sprawl Auditor.
 *
 * Mounted behind admin guard at `POST /api/feature-flags/audit-graduation`.
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { parseBody, sendError, sendJSON } from '../../../api/helpers.js';
// eslint-disable-next-line no-restricted-imports -- no tsconfig path alias for services
import {
  auditFeatureFlagSprawl,
  type FlagAuditEntry,
  type FlagAuditInput,
} from '../../../services/platform/flag-graduation-auditor.js';

interface FlagAuditBody {
  flags?: unknown;
  maxActiveFlagsBudget?: number;
  graduationDaysThreshold?: number;
  deadFlagDaysThreshold?: number;
}

function parseEntries(raw: unknown): FlagAuditEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const entries: FlagAuditEntry[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const c = item as Record<string, unknown>;
    if (
      typeof c.flagName !== 'string' ||
      typeof c.rolloutPct !== 'number' ||
      typeof c.daysSinceLastChange !== 'number' ||
      typeof c.isHotPath !== 'boolean'
    ) {
      return null;
    }
    entries.push({
      flagName: c.flagName,
      rolloutPct: c.rolloutPct,
      daysSinceLastChange: c.daysSinceLastChange,
      isHotPath: c.isHotPath,
      isPermanentKillSwitch:
        typeof c.isPermanentKillSwitch === 'boolean' ? c.isPermanentKillSwitch : undefined,
      owner: typeof c.owner === 'string' ? c.owner : undefined,
    });
  }
  return entries;
}

export async function handleFrontierFlagAuditRoute(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const body = await parseBody<FlagAuditBody>(req);
  if (body === null || typeof body !== 'object') {
    sendError(res, 'Request body must be valid JSON', 400);
    return true;
  }

  const flags = parseEntries(body.flags);
  if (flags === null) {
    sendError(res, 'flags must be an array of FlagAuditEntry records', 400);
    return true;
  }

  const input: FlagAuditInput = {
    flags,
    maxActiveFlagsBudget: body.maxActiveFlagsBudget,
    graduationDaysThreshold: body.graduationDaysThreshold,
    deadFlagDaysThreshold: body.deadFlagDaysThreshold,
  };

  sendJSON(res, { report: auditFeatureFlagSprawl(input) });
  return true;
}
