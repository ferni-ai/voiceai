/**
 * Async System-2 Deliberator v2 helper.
 *
 * Equips Deliberator with read-only ontology/context lookup hooks (enforced by
 * executeReadOnlyGuarded), removes the legacy 80-token / SPACING_TURNS=3
 * bottleneck when DELIBERATOR_V2_ASYNC=on, emits bounded <=120-token
 * System2InsightEnvelopes, and subscribes read-only to Loop-1 abort signals.
 *
 * @module agents/cognition/dual-process/deliberator-v2
 */
import { flagOn, type Env } from '../../../config/env-flag.js';
import { createLogger } from '../../../utils/safe-logger.js';
import {
  buildInsightEnvelope,
  type InsightEnvelopeKind,
  type InsightProvenance,
  type System2InsightEnvelope,
} from './insight-envelope.js';
import { executeReadOnlyGuarded, type ReadOnlyToolSpec } from './read-only-guard.js';

const log = createLogger({ module: 'DeliberatorV2' });

export const LOOP1_SAFETY_ABORT_EVENT = 'crisis_gate_decision';

export function deliberatorV2AsyncEnabled(env: Env = process.env): boolean {
  return flagOn('DELIBERATOR_V2_ASYNC', env);
}

export interface ReadOnlyContextLookup {
  readonly spec: ReadOnlyToolSpec;
  readonly run: (
    ctx: { readonly sessionId: string; readonly turnText: string },
    signal: AbortSignal
  ) => Promise<{ readonly refId: string; readonly summary: string } | null>;
}

interface DeliberatorV2Usage {
  readonly promptTokenCount?: number;
  readonly candidatesTokenCount?: number;
  readonly thoughtsTokenCount?: number;
}

interface DeliberatorV2ParsedThought {
  readonly kind: InsightEnvelopeKind;
  readonly note: string;
  readonly confidence: number;
  readonly doNotUseIf: string;
}

export interface DeliberatorV2PassParams {
  readonly sessionId: string;
  readonly turn: number;
  readonly turnText: string;
  readonly system: string;
  readonly prompt: string;
  readonly lookups: readonly ReadOnlyContextLookup[];
  readonly think: (
    system: string,
    prompt: string,
    signal: AbortSignal
  ) => Promise<{ text: string; usage?: DeliberatorV2Usage }>;
  readonly parse: (text: string) => DeliberatorV2ParsedThought | null;
  readonly signal: AbortSignal;
}

export interface DeliberatorV2PassResult {
  readonly envelope: System2InsightEnvelope | null;
  readonly usage?: DeliberatorV2Usage;
  readonly lookupCount: number;
  readonly succeededLookups: number;
  readonly aborted: boolean;
}

const MAX_LOOKUP_CONTEXT_CHARS = 800;

/**
 * Executes read-only ontology/context lookup hooks (all hard-guarded), runs
 * System-2 deliberation, and returns a bounded <=120-token System2InsightEnvelope.
 */
export async function runDeliberatorV2Pass(
  params: DeliberatorV2PassParams
): Promise<DeliberatorV2PassResult> {
  const started = Date.now();
  if (params.signal.aborted) {
    return {
      envelope: null,
      lookupCount: params.lookups.length,
      succeededLookups: 0,
      aborted: true,
    };
  }

  const provenance: InsightProvenance[] = [
    { source: 'deliberator_v2', refId: `turn-${params.turn}`, readOnly: true },
  ];
  const snippets: string[] = [];

  const lookupResults = await Promise.all(
    params.lookups.map(async (lookup) => {
      const result = await executeReadOnlyGuarded(
        lookup.spec,
        (sig) => lookup.run({ sessionId: params.sessionId, turnText: params.turnText }, sig),
        params.signal
      );
      return result ? { source: lookup.spec.name, ...result } : null;
    })
  );

  let succeededLookups = 0;
  for (const item of lookupResults) {
    if (!item) continue;
    succeededLookups++;
    provenance.push({ source: item.source, refId: item.refId, readOnly: true });
    snippets.push(`- [${item.source}] ${item.summary.trim()}`);
  }

  if (params.signal.aborted) {
    log.info(
      {
        sessionId: params.sessionId,
        turn: params.turn,
        lookupCount: params.lookups.length,
        succeededLookups,
        aborted: true,
        ms: Date.now() - started,
      },
      'DELIBERATOR_V2_ABORTED'
    );
    return { envelope: null, lookupCount: params.lookups.length, succeededLookups, aborted: true };
  }

  const contextBlock =
    snippets.length > 0
      ? `Read-only ontology/context lookups:\n${snippets.join('\n').slice(0, MAX_LOOKUP_CONTEXT_CHARS)}\n\n`
      : '';
  const enrichedPrompt = `${contextBlock}${params.prompt}`;
  const { text, usage } = await params.think(params.system, enrichedPrompt, params.signal);

  if (params.signal.aborted) {
    log.info(
      {
        sessionId: params.sessionId,
        turn: params.turn,
        lookupCount: params.lookups.length,
        succeededLookups,
        aborted: true,
        ms: Date.now() - started,
      },
      'DELIBERATOR_V2_ABORTED'
    );
    return {
      envelope: null,
      usage,
      lookupCount: params.lookups.length,
      succeededLookups,
      aborted: true,
    };
  }

  const parsed = params.parse(text);
  const envelope = parsed
    ? buildInsightEnvelope({
        id: `s2_${params.sessionId}_${params.turn}`,
        kind: parsed.kind,
        text: parsed.note,
        confidence: parsed.confidence,
        provenance,
        createdAtTurn: params.turn,
        expiresAfterTurns: 3,
        doNotUseIf: parsed.doNotUseIf,
      })
    : null;

  log.info(
    {
      sessionId: params.sessionId,
      turn: params.turn,
      lookupCount: params.lookups.length,
      succeededLookups,
      envelopeTokens: envelope?.tokenCount ?? 0,
      aborted: false,
      ms: Date.now() - started,
    },
    'DELIBERATOR_V2_COMPLETE'
  );
  return {
    envelope,
    usage,
    lookupCount: params.lookups.length,
    succeededLookups,
    aborted: false,
  };
}

interface EventSubscribable {
  on?: (event: string, fn: (ev: unknown) => void) => unknown;
  off?: (event: string, fn: (ev: unknown) => void) => unknown;
}

/** Subscribes read-only to Loop-1 safety abort events and immediately halts Deliberator v2. */
export function attachDeliberatorAbort(
  session: object,
  onHold: () => void,
  cleanupFunctions: Array<() => void>
): void {
  const emitter = session as EventSubscribable;
  const onAbortEvent = (ev: unknown): void => {
    const action = (ev as { action?: string } | undefined)?.action;
    if (action && action !== 'pass') onHold();
  };
  emitter.on?.(LOOP1_SAFETY_ABORT_EVENT, onAbortEvent);
  cleanupFunctions.push(() => {
    emitter.off?.(LOOP1_SAFETY_ABORT_EVENT, onAbortEvent);
  });
}
