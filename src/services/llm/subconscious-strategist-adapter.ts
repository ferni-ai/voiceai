/**
 * L1 Vertex Adapter for the Subconscious Strategist (DeepReasoningPort).
 *
 * Calls a Vertex text model out-of-band (between turns or post-call) with a
 * tight JSON contract to synthesize multi-session coaching hypotheses. Never
 * runs on the real-time voice turn critical path, never throws unhandled errors,
 * and rejects ungrounded or malformed hypotheses.
 *
 * @module services/llm/subconscious-strategist-adapter
 */

import { createLogger } from '../../utils/safe-logger.js';
import type {
  CoachingHypothesis,
  DeepReasoningPort,
  HypothesisKind,
  StrategistInput,
} from '../coaching/index.js';
import { vertexText, type VertexTextModel } from './vertex-text.js';

const log = createLogger({ module: 'SubconsciousStrategistAdapter' });

const VALID_KINDS: ReadonlySet<string> = new Set<HypothesisKind>([
  'contradiction',
  'avoidance_loop',
  'energy_pattern',
  'unclaimed_strength',
]);

interface StrategistAdapterOptions {
  readonly model?: VertexTextModel;
  readonly modelName?: string;
  readonly maxOutputTokens?: number;
  readonly temperature?: number;
}

/** Build a compact, non-PII synthesis prompt for the deep reasoning model. */
function buildStrategistPrompt(input: StrategistInput): string {
  const summaries = input.recentSummaries
    .slice(-8)
    .map(
      (s) =>
        `- ${s.date} (${s.mood ?? 'neutral'}): [${s.topics.join(', ')}] ${s.note.slice(0, 140)}`
    )
    .join('\n');
  const commitments = input.commitments
    .slice(-10)
    .map(
      (c) =>
        `- [${c.status}${c.deferCount ? `, deferred x${c.deferCount}` : ''}] ${c.summary.slice(0, 100)}`
    )
    .join('\n');
  const sleep =
    input.sleepHoursLast3Nights && input.sleepHoursLast3Nights.length > 0
      ? `Recent sleep hours (last 3 nights): ${input.sleepHoursLast3Nights.join(', ')}`
      : '';

  return [
    'You are an expert human life coach reviewing longitudinal notes between calls.',
    'Identify at most 2 high-conviction patterns grounded in at least 2 observations.',
    'Kinds allowed: contradiction, avoidance_loop, energy_pattern, unclaimed_strength.',
    'Write plain spoken English with no em dashes and no ellipses.',
    'Return JSON only: {"hypotheses":[{"id":"...","kind":"...","topic":"...","observation":"...","suggestedMove":"...","evidenceCount":2,"confidence":0.8,"holdWhenDistressed":true}]}',
    '',
    'Recent call summaries:',
    summaries || '(none)',
    '',
    'Commitments:',
    commitments || '(none)',
    sleep,
  ]
    .filter(Boolean)
    .join('\n');
}

function parseHypothesesJson(raw: string): CoachingHypothesis[] {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
  if (!parsed || typeof parsed !== 'object' || !('hypotheses' in parsed)) return [];
  const list = (parsed as { hypotheses?: unknown }).hypotheses;
  if (!Array.isArray(list)) return [];

  const out: CoachingHypothesis[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const kind =
      typeof rec.kind === 'string' && VALID_KINDS.has(rec.kind)
        ? (rec.kind as HypothesisKind)
        : null;
    const topic = typeof rec.topic === 'string' ? rec.topic.trim() : '';
    const observation = typeof rec.observation === 'string' ? rec.observation.trim() : '';
    const suggestedMove = typeof rec.suggestedMove === 'string' ? rec.suggestedMove.trim() : '';
    const evidenceCount = typeof rec.evidenceCount === 'number' ? Math.floor(rec.evidenceCount) : 0;
    const confidence = typeof rec.confidence === 'number' ? rec.confidence : 0;
    if (!kind || !topic || !observation || !suggestedMove) continue;
    if (evidenceCount < 2 || confidence < 0.55 || confidence > 1) continue;
    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `${kind}_${out.length + 1}`,
      kind,
      topic,
      observation,
      suggestedMove,
      evidenceCount,
      confidence,
      holdWhenDistressed:
        typeof rec.holdWhenDistressed === 'boolean' ? rec.holdWhenDistressed : true,
    });
  }
  return out.slice(0, 2);
}

/**
 * Create a Vertex-backed `DeepReasoningPort` for `runSubconsciousStrategist`.
 */
export function createVertexStrategistPort(
  options: StrategistAdapterOptions = {}
): DeepReasoningPort {
  const modelName = options.modelName ?? 'gemini-3.5-flash';
  const maxOutputTokens = options.maxOutputTokens ?? 1200;
  const temperature = options.temperature ?? 0.4;

  return async (input: StrategistInput): Promise<readonly CoachingHypothesis[]> => {
    if (!options.model) return [];
    try {
      const prompt = buildStrategistPrompt(input);
      const reply = await vertexText(
        options.model,
        modelName,
        prompt,
        maxOutputTokens,
        temperature
      );
      if (!reply) return [];
      return parseHypothesesJson(reply);
    } catch (error) {
      log.warn({ error: String(error) }, 'Vertex strategist parse/call failed');
      return [];
    }
  };
}
