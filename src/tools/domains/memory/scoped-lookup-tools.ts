/**
 * 5 Persona-Scoped On-Demand Lookup Tool Definitions (Wave 3, W5 / M7).
 *
 *   - `recallPeople`: people & relationship lookups (`people` domain)
 *   - `recallFacts`: bi-temporal fact/claim lookups respecting `validFrom`/`validTo` vs `asOf`
 *   - `recallEpisodes`: past call/event hyperedge lookups
 *   - `recallActivity`: structured activity/ledger lookups
 *   - `recallCausalPatterns`: causal edge/pattern lookups
 *
 * All 5 tools are gated on `PERSONA_VISIBILITY` via `availableWhen`, execute over an
 * injected in-memory `ScopedMemorySnapshot` or provider (0 Firestore reads), enforce
 * persona visibility + content-free owner hints + forget/crisis guards, and log counts
 * and status only (zero PII in logs).
 *
 * @module tools/domains/memory/scoped-lookup-tools
 */

import { z } from 'zod';
import { flagOn } from '../../../config/env-flag.js';
import {
  recallActivity,
  recallCausalPatterns,
  recallEpisodes,
  recallFacts,
  recallPeople,
  type OntologyDomain,
  type ScopedLookupContext,
  type ScopedLookupResult,
  type ScopedMemorySnapshot,
} from '../../../memory/index.js';
import { createLogger } from '../../../utils/safe-logger.js';
import type { ToolContext, ToolDefinition } from '../../registry/types.js';
import { createRecallTool } from '../../shared/persona-memory-factory.js';

const log = createLogger({ module: 'scoped-lookup-tools' });

const ONTOLOGY_DOMAIN_SCHEMA = z.enum([
  'general',
  'people',
  'dates',
  'health',
  'money',
  'practice',
  'work',
]);

type ScopedLookupProvider = (
  userId: string,
  personaId: string
) => Promise<ScopedMemorySnapshot> | ScopedMemorySnapshot;

function isVisibilityEnabled(): boolean {
  return flagOn('PERSONA_VISIBILITY');
}

async function resolveSnapshot(
  toolCtx: ToolContext,
  userId: string,
  personaId: string
): Promise<ScopedMemorySnapshot> {
  const cfg = toolCtx.domainConfig ?? {};
  const provider = cfg.scopedLookupProvider;
  if (typeof provider === 'function') {
    return (provider as ScopedLookupProvider)(userId, personaId);
  }
  const snapshot = cfg.scopedMemorySnapshot;
  if (snapshot && typeof snapshot === 'object') {
    return snapshot as ScopedMemorySnapshot;
  }
  return {};
}

function buildLookupContext(
  toolCtx: ToolContext,
  snapshot: ScopedMemorySnapshot
): ScopedLookupContext {
  const cfg = toolCtx.domainConfig ?? {};
  return {
    personaId: toolCtx.agentId ?? '',
    crisisActive: Boolean(snapshot.crisisActive || cfg.crisisActive),
    memoryHeld: Boolean(snapshot.memoryHeld || cfg.memoryHeld),
    forgottenTopics: snapshot.forgottenTopics,
    visibilityEnabled:
      typeof cfg.visibilityEnabled === 'boolean' ? cfg.visibilityEnabled : isVisibilityEnabled(),
  };
}

function serializeLookupResult<T>(
  toolId: string,
  personaId: string,
  result: ScopedLookupResult<T>
): string {
  log.debug(
    {
      toolId,
      personaId,
      status: result.status,
      returnedCount: result.items.length,
      withheldCount: result.withheldCount,
      hintCount: result.ownerHints.length,
    },
    'scopedLookupTool'
  );
  if (result.status === 'suppressed' || result.status === 'unknown_persona') {
    return JSON.stringify({ status: result.status, items: [], ownerHints: [] });
  }
  return JSON.stringify({
    status: result.status,
    items: result.items,
    ownerHints: result.ownerHints.map((h) => ({
      domain: h.domain,
      owner: h.ownerName,
      hint: h.hint,
    })),
  });
}

export const recallPeopleDef: ToolDefinition = {
  id: 'recallPeople',
  name: 'Recall People',
  description:
    'Look up people and relationships in the caller world, scoped to the active persona visibility rules.',
  domain: 'memory',
  category: 'core',
  tags: ['memory', 'scoped-lookup', 'persona-visibility'],
  availableWhen: isVisibilityEnabled,
  create: (toolCtx: ToolContext) =>
    createRecallTool({
      description:
        'Look up people and relationships in the caller world, respecting persona privacy boundaries.',
      parameters: z.object({
        query: z.string().optional().describe('Optional person name or relation keyword'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum people to return'),
      }),
      execute: async (params, userId) => {
        const personaId = toolCtx.agentId ?? '';
        const snap = await resolveSnapshot(toolCtx, userId, personaId);
        const result = recallPeople(buildLookupContext(toolCtx, snap), snap.people ?? [], params);
        return serializeLookupResult('recallPeople', personaId, result);
      },
    }),
};

export const recallFactsDef: ToolDefinition = {
  id: 'recallFacts',
  name: 'Recall Facts',
  description:
    'Bi-temporal fact and claim lookup respecting validFrom/validTo against an optional asOf timestamp.',
  domain: 'memory',
  category: 'core',
  tags: ['memory', 'scoped-lookup', 'persona-visibility'],
  availableWhen: isVisibilityEnabled,
  create: (toolCtx: ToolContext) =>
    createRecallTool({
      description:
        'Look up facts or claims, optionally as of a historical ISO timestamp, scoped to persona visibility.',
      parameters: z.object({
        subjectId: z.string().optional().describe('Optional subject entity ID'),
        attribute: z.string().optional().describe('Optional fact attribute name'),
        domain: ONTOLOGY_DOMAIN_SCHEMA.optional().describe('Optional ontology domain filter'),
        query: z.string().optional().describe('Optional keyword filter'),
        asOf: z
          .string()
          .optional()
          .describe('Optional ISO-8601 timestamp for point-in-time recall'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum facts to return'),
      }),
      execute: async (params, userId) => {
        const personaId = toolCtx.agentId ?? '';
        const snap = await resolveSnapshot(toolCtx, userId, personaId);
        const result = recallFacts(buildLookupContext(toolCtx, snap), snap.facts ?? [], {
          ...params,
          domain: params.domain as OntologyDomain | undefined,
        });
        return serializeLookupResult('recallFacts', personaId, result);
      },
    }),
};

export const recallEpisodesDef: ToolDefinition = {
  id: 'recallEpisodes',
  name: 'Recall Episodes',
  description:
    'Look up past call episodes and event hyperedges, scoped by persona domain visibility.',
  domain: 'memory',
  category: 'core',
  tags: ['memory', 'scoped-lookup', 'persona-visibility'],
  availableWhen: isVisibilityEnabled,
  create: (toolCtx: ToolContext) =>
    createRecallTool({
      description: 'Look up past calls or event episodes scoped to persona visibility.',
      parameters: z.object({
        query: z.string().optional().describe('Optional keyword filter'),
        domain: ONTOLOGY_DOMAIN_SCHEMA.optional().describe('Optional ontology domain filter'),
        from: z.string().optional().describe('Optional ISO start date filter'),
        to: z.string().optional().describe('Optional ISO end date filter'),
        includeCancelled: z.boolean().optional().describe('Include cancelled episodes'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum episodes to return'),
      }),
      execute: async (params, userId) => {
        const personaId = toolCtx.agentId ?? '';
        const snap = await resolveSnapshot(toolCtx, userId, personaId);
        const result = recallEpisodes(buildLookupContext(toolCtx, snap), snap.episodes ?? [], {
          ...params,
          domain: params.domain as OntologyDomain | undefined,
        });
        return serializeLookupResult('recallEpisodes', personaId, result);
      },
    }),
};

export const recallActivityDef: ToolDefinition = {
  id: 'recallActivity',
  name: 'Recall Activity',
  description:
    'Look up structured activity and task ledger entries scoped by persona domain visibility.',
  domain: 'memory',
  category: 'core',
  tags: ['memory', 'scoped-lookup', 'persona-visibility'],
  availableWhen: isVisibilityEnabled,
  create: (toolCtx: ToolContext) =>
    createRecallTool({
      description:
        'Look up structured activity and follow-up ledger entries scoped to persona visibility.',
      parameters: z.object({
        query: z.string().optional().describe('Optional keyword filter'),
        kind: z.string().optional().describe('Optional activity kind filter'),
        states: z.array(z.string()).optional().describe('Optional activity state filters'),
        domain: ONTOLOGY_DOMAIN_SCHEMA.optional().describe('Optional ontology domain filter'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum activities to return'),
      }),
      execute: async (params, userId) => {
        const personaId = toolCtx.agentId ?? '';
        const snap = await resolveSnapshot(toolCtx, userId, personaId);
        const result = recallActivity(buildLookupContext(toolCtx, snap), snap.activity ?? [], {
          ...params,
          domain: params.domain as OntologyDomain | undefined,
        });
        return serializeLookupResult('recallActivity', personaId, result);
      },
    }),
};

export const recallCausalPatternsDef: ToolDefinition = {
  id: 'recallCausalPatterns',
  name: 'Recall Causal Patterns',
  description:
    'Look up causal relationship edges and behavioral patterns scoped by persona domain visibility.',
  domain: 'memory',
  category: 'core',
  tags: ['memory', 'scoped-lookup', 'persona-visibility'],
  availableWhen: isVisibilityEnabled,
  create: (toolCtx: ToolContext) =>
    createRecallTool({
      description: 'Look up causal patterns and edges scoped to persona visibility.',
      parameters: z.object({
        query: z.string().optional().describe('Optional keyword filter'),
        entityId: z.string().optional().describe('Optional entity ID participating in the pattern'),
        domain: ONTOLOGY_DOMAIN_SCHEMA.optional().describe('Optional ontology domain filter'),
        modifiableOnly: z.boolean().optional().describe('Only patterns modifiable by caller'),
        limit: z.number().int().min(1).max(25).optional().describe('Maximum patterns to return'),
      }),
      execute: async (params, userId) => {
        const personaId = toolCtx.agentId ?? '';
        const snap = await resolveSnapshot(toolCtx, userId, personaId);
        const result = recallCausalPatterns(
          buildLookupContext(toolCtx, snap),
          snap.causalPatterns ?? [],
          { ...params, domain: params.domain as OntologyDomain | undefined }
        );
        return serializeLookupResult('recallCausalPatterns', personaId, result);
      },
    }),
};

export const SCOPED_LOOKUP_TOOL_DEFS: readonly ToolDefinition[] = [
  recallPeopleDef,
  recallFactsDef,
  recallEpisodesDef,
  recallActivityDef,
  recallCausalPatternsDef,
];
