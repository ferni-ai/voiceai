/**
 * Wire 2 (ONTOLOGY_COMPOUNDING_WIRES=on): ego_v2 / Causal / BDI / Curiosity
 * signals -> Deliberator prompt and ContextPacket turn-packet context injection.
 *
 * Off by default: returns empty string / empty array for byte-identical baseline
 * output. Logs counts and booleans only, never caller words or entity text.
 *
 * @module agents/personas/ontology-signals
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'OntologySignalsWire' });

interface OntologyCausalChain {
  id: string;
  cause: string;
  effect: string;
  hops: number;
  confidence: number;
}

interface OntologyBdiDrift {
  id: string;
  statedValue: string;
  observedPattern: string;
  driftScore: number;
}

interface OntologyCuriosityCandidate {
  id: string;
  question: string;
  priority: number;
  sensitivity?: 'normal' | 'delicate' | 'let_them_lead';
}

export interface OntologyTurnSignals {
  causalChains?: readonly OntologyCausalChain[];
  bdiDrifts?: readonly OntologyBdiDrift[];
  curiosityCandidates?: readonly OntologyCuriosityCandidate[];
}

const MAX_CAUSAL = 3;
const MAX_BDI = 2;
const MAX_CURIOSITY = 2;
const MIN_CONFIDENCE = 0.5;
const MIN_DRIFT_SCORE = 0.5;
const MAX_BLOCK_CHARS = 900;

function sanitizeLine(raw: string, maxChars: number): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, maxChars);
}

interface FilteredSignals {
  causal: OntologyCausalChain[];
  bdi: OntologyBdiDrift[];
  curiosity: OntologyCuriosityCandidate[];
  suppressedCuriosity: number;
}

function selectSignals(signals: OntologyTurnSignals): FilteredSignals {
  const causal = [...(signals.causalChains ?? [])]
    .filter((c) => Number.isFinite(c.confidence) && c.confidence >= MIN_CONFIDENCE)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, MAX_CAUSAL);

  const bdi = [...(signals.bdiDrifts ?? [])]
    .filter((d) => Number.isFinite(d.driftScore) && d.driftScore >= MIN_DRIFT_SCORE)
    .sort((a, b) => b.driftScore - a.driftScore)
    .slice(0, MAX_BDI);

  const rawCuriosity = signals.curiosityCandidates ?? [];
  const eligibleCuriosity = rawCuriosity.filter((q) => q.sensitivity !== 'let_them_lead');
  const suppressedCuriosity = rawCuriosity.length - eligibleCuriosity.length;
  const curiosity = [...eligibleCuriosity]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, MAX_CURIOSITY);

  return { causal, bdi, curiosity, suppressedCuriosity };
}

/**
 * Format ego_v2 / Causal / BDI / Curiosity signals for Deliberator's prompt.
 * Returns '' when ONTOLOGY_COMPOUNDING_WIRES is off or no qualifying signals exist.
 */
export function formatOntologyDeliberationBlock(
  signals: OntologyTurnSignals | undefined,
  env: Env = process.env
): string {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env) || !signals) return '';
  const { causal, bdi, curiosity, suppressedCuriosity } = selectSignals(signals);
  if (causal.length === 0 && bdi.length === 0 && curiosity.length === 0) return '';

  const lines: string[] = [];
  for (const c of causal) {
    lines.push(
      `- Causal (${c.hops}-hop): ${sanitizeLine(c.cause, 90)} -> ${sanitizeLine(c.effect, 90)}`
    );
  }
  for (const d of bdi) {
    lines.push(
      `- Value-action drift: stated "${sanitizeLine(d.statedValue, 70)}" vs observed "${sanitizeLine(d.observedPattern, 90)}"`
    );
  }
  for (const q of curiosity) {
    lines.push(`- Curiosity candidate: ${sanitizeLine(q.question, 120)}`);
  }

  log.info(
    {
      event: 'ONTOLOGY_DELIBERATION_INJECT',
      causalCount: causal.length,
      bdiDriftCount: bdi.length,
      curiosityCount: curiosity.length,
      suppressedCuriosity,
    },
    'Ontology signals injected into deliberation'
  );

  return `Ontology signals (causal, BDI drift, curiosity):\n${lines.join('\n').slice(0, MAX_BLOCK_CHARS)}\n\n`;
}

/**
 * Convert ontology turn signals into bounded ContextPacket lines (`your_life`).
 * Returns [] when ONTOLOGY_COMPOUNDING_WIRES is off or no qualifying signals exist.
 */
export function ontologyPacketLines(
  signals: OntologyTurnSignals | undefined,
  env: Env = process.env
): string[] {
  if (!flagOn('ONTOLOGY_COMPOUNDING_WIRES', env) || !signals) return [];
  const { causal, bdi, curiosity, suppressedCuriosity } = selectSignals(signals);
  if (causal.length === 0 && bdi.length === 0 && curiosity.length === 0) return [];

  const out: string[] = [];
  for (const c of causal) {
    out.push(
      `(causal ${c.hops}-hop) ${sanitizeLine(c.cause, 80)} -> ${sanitizeLine(c.effect, 80)}`
    );
  }
  for (const d of bdi) {
    out.push(
      `(value-action drift) ${sanitizeLine(d.statedValue, 60)} vs ${sanitizeLine(d.observedPattern, 80)}`
    );
  }
  for (const q of curiosity) {
    out.push(`(curiosity) ${sanitizeLine(q.question, 110)}`);
  }

  log.info(
    {
      event: 'ONTOLOGY_PACKET_INJECT',
      lineCount: out.length,
      suppressedCuriosity,
    },
    'Ontology signals injected into context packet'
  );

  return out;
}
