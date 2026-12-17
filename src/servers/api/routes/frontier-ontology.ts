/**
 * Frontier 2027 Ontology Routes:
 * - POST /api/bth/:userId/sheaf-coherence — cellular sheaf contradiction detection
 * - POST /api/bth/:userId/hyperbolic-zoom — Poincaré ball concept hierarchy zooming
 *
 * Mounted inside `handleBTHIntelligenceRoutes` AFTER Firebase auth & subject
 * ownership verification (`auth.userId === userId || auth.isAdmin`).
 * Flag-gated behind `FRONTIER_SHEAF_COHERENCE` (byte-identical off behavior).
 *
 * @module servers/api/routes/frontier-ontology
 */

import type { IncomingMessage, ServerResponse } from 'http';
import { flagOn } from '../../../config/env-flag.js';
import {
  embedConceptHierarchy,
  evaluateSheafCoherence,
  mobiusAdd,
  poincareDistance,
  zoomHyperbolicConcepts,
  type AbstractionBand,
  type ConceptHierarchyNode,
  type DomainStalk,
  type SheafConstraintEdge,
} from '../../../services/frontier-ontology/index.js';

const MAX_ITEMS = 64;

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readJsonObject(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(
          typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null
        );
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function isFiniteNumberArray(val: unknown): val is number[] {
  return Array.isArray(val) && val.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function isFiniteMatrix(val: unknown): val is number[][] {
  return Array.isArray(val) && val.every((row) => isFiniteNumberArray(row));
}

function parseStalks(raw: unknown): DomainStalk[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return null;
  const out: DomainStalk[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const rec = item as Record<string, unknown>;
    if (typeof rec.domain !== 'string' || !rec.domain.trim() || !isFiniteNumberArray(rec.state)) {
      return null;
    }
    const flex = rec.flexibility !== undefined ? rec.flexibility : undefined;
    if (flex !== undefined && !isFiniteNumberArray(flex)) return null;
    out.push({
      domain: rec.domain.trim(),
      state: rec.state,
      ...(flex ? { flexibility: flex } : {}),
    });
  }
  return out;
}

function parseEdges(raw: unknown): SheafConstraintEdge[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return null;
  const out: SheafConstraintEdge[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.id !== 'string' ||
      typeof rec.label !== 'string' ||
      typeof rec.sourceDomain !== 'string' ||
      typeof rec.targetDomain !== 'string' ||
      !isFiniteMatrix(rec.sourceMap) ||
      !isFiniteMatrix(rec.targetMap)
    ) {
      return null;
    }
    if (rec.offset !== undefined && !isFiniteNumberArray(rec.offset)) return null;
    const mode = rec.mode === 'upper_bound' ? 'upper_bound' : 'equality';
    const weight = typeof rec.weight === 'number' && Number.isFinite(rec.weight) ? rec.weight : 1;
    out.push({
      id: rec.id,
      label: rec.label,
      sourceDomain: rec.sourceDomain,
      targetDomain: rec.targetDomain,
      sourceMap: rec.sourceMap,
      targetMap: rec.targetMap,
      ...(rec.offset ? { offset: rec.offset } : {}),
      mode,
      weight,
    });
  }
  return out;
}

function parseConcepts(raw: unknown): ConceptHierarchyNode[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return null;
  const out: ConceptHierarchyNode[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) return null;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.label !== 'string') return null;
    out.push({
      id: rec.id,
      label: rec.label,
      parentId: typeof rec.parentId === 'string' ? rec.parentId : null,
      ...(typeof rec.domain === 'string' ? { domain: rec.domain } : {}),
    });
  }
  return out;
}

export async function handleFrontierOntologyRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  subPath: string
): Promise<boolean> {
  if (subPath !== 'sheaf-coherence' && subPath !== 'hyperbolic-zoom') return false;
  if (!flagOn('FRONTIER_SHEAF_COHERENCE')) return false;
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return true;
  }

  const body = await readJsonObject(req);
  if (!body) {
    sendJson(res, 400, { error: 'Invalid JSON body' });
    return true;
  }

  if (subPath === 'sheaf-coherence') {
    const stalks = parseStalks(body.stalks);
    const edges = parseEdges(body.edges);
    if (!stalks || !edges) {
      sendJson(res, 400, { error: 'Invalid stalks or edges payload' });
      return true;
    }
    const report = evaluateSheafCoherence(stalks, edges);
    sendJson(res, 200, { success: true, report });
    return true;
  }

  const concepts = parseConcepts(body.concepts);
  const focalConceptId = typeof body.focalConceptId === 'string' ? body.focalConceptId : '';
  if (!concepts || !focalConceptId) {
    sendJson(res, 400, { error: 'Invalid concepts or focalConceptId' });
    return true;
  }
  const band =
    body.band === 'core' || body.band === 'mid' || body.band === 'surface'
      ? (body.band as AbstractionBand)
      : undefined;
  const limit = typeof body.limit === 'number' && Number.isFinite(body.limit) ? body.limit : 8;
  const embedded = embedConceptHierarchy(concepts);
  const matches = zoomHyperbolicConcepts(embedded, focalConceptId, { band, limit });
  const shift = isFiniteNumberArray(body.mobiusShift) ? body.mobiusShift : undefined;
  const focal = embedded.find((c) => c.id === focalConceptId);
  const shiftedFocal = focal && shift ? mobiusAdd(focal.coords, shift) : undefined;
  const shiftDistance =
    focal && shiftedFocal
      ? Number(poincareDistance(focal.coords, shiftedFocal).toFixed(6))
      : undefined;
  sendJson(res, 200, {
    success: true,
    embeddedCount: embedded.length,
    matches,
    ...(shiftedFocal ? { shiftedFocal, shiftDistance } : {}),
  });
  return true;
}
