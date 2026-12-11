/**
 * Bounded System2InsightEnvelope (<= 120 tokens, provenance + confidence
 * tagged) for SALMONN-duo Loop-1 clause-boundary injection.
 *
 * @module agents/cognition/dual-process/insight-envelope
 */
import { createLogger } from '../../../utils/safe-logger.js';

const log = createLogger({ module: 'System2InsightEnvelope' });

const MAX_ENVELOPE_TOKENS = 120;
const MIN_ENVELOPE_CONFIDENCE = 0.6;

export type InsightEnvelopeKind =
  'insight' | 'question' | 'connection' | 'reframe' | 'lookup_synthesis';

export interface InsightProvenance {
  readonly source: string;
  readonly refId: string;
  readonly readOnly: true;
}

export interface System2InsightEnvelope {
  readonly id: string;
  readonly kind: InsightEnvelopeKind;
  readonly text: string;
  readonly confidence: number;
  readonly provenance: readonly InsightProvenance[];
  readonly createdAtTurn: number;
  readonly expiresAfterTurns: number;
  readonly doNotUseIf: string;
  readonly tokenCount: number;
}

export interface ClauseBoundaryInjection {
  readonly beforeBoundary: string;
  readonly injectedNote: string;
  readonly afterBoundary: string;
  readonly boundaryFound: boolean;
}

const estimateEnvelopeTokens = (text: string): number => Math.ceil(text.length / 4);

const JUST_SAID_FIRST = 'What they just said comes first.';
const CLAUSE_BOUNDARY = /([,;.?!—])(\s+|$)/;

/** Formats an envelope for Loop-1 injection, tagged with provenance and confidence. */
export function formatEnvelopeForClauseBoundary(
  envelope: Pick<System2InsightEnvelope, 'text' | 'confidence' | 'provenance' | 'doNotUseIf'>
): string {
  const sources = envelope.provenance
    .slice(0, 3)
    .map((p) => `${p.source}:${p.refId}`)
    .join(',');
  const conf = envelope.confidence.toFixed(2);
  const skip = envelope.doNotUseIf.trim()
    ? ` Not if ${envelope.doNotUseIf.replace(/[.\s]+$/, '').slice(0, 56)}.`
    : '';
  const body = (note: string, skipClause: string): string =>
    `[System2 src=${sources} conf=${conf}: ${note}${skipClause} ${JUST_SAID_FIRST} Own words; never mention background thinking.]`;

  const full = body(envelope.text, skip);
  if (estimateEnvelopeTokens(full) <= MAX_ENVELOPE_TOKENS) return full;
  const withoutSkip = body(envelope.text, '');
  if (estimateEnvelopeTokens(withoutSkip) <= MAX_ENVELOPE_TOKENS) return withoutSkip;

  const overhead = body('', '').length;
  const maxNoteChars = Math.max(24, MAX_ENVELOPE_TOKENS * 4 - overhead - 1);
  return body(`${envelope.text.slice(0, maxNoteChars).trimEnd()}…`, '');
}

/**
 * Builds a validated, <= 120-token System2InsightEnvelope, or null if
 * confidence/provenance/text constraints are not met.
 */
export function buildInsightEnvelope(input: {
  readonly id: string;
  readonly kind: InsightEnvelopeKind;
  readonly text: string;
  readonly confidence: number;
  readonly provenance: readonly InsightProvenance[];
  readonly createdAtTurn: number;
  readonly expiresAfterTurns?: number;
  readonly doNotUseIf?: string;
}): System2InsightEnvelope | null {
  const text = input.text.trim();
  if (!text) return null;
  if (input.confidence < MIN_ENVELOPE_CONFIDENCE || input.confidence > 1) return null;
  const validProvenance = input.provenance.filter(
    (p) => p.readOnly === true && p.source.trim().length > 0 && p.refId.trim().length > 0
  );
  if (validProvenance.length === 0) return null;

  const doNotUseIf = (input.doNotUseIf ?? '').trim().slice(0, 60);
  const formatted = formatEnvelopeForClauseBoundary({
    text,
    confidence: input.confidence,
    provenance: validProvenance,
    doNotUseIf,
  });
  const tokenCount = estimateEnvelopeTokens(formatted);
  if (tokenCount > MAX_ENVELOPE_TOKENS) return null;

  const envelope: System2InsightEnvelope = {
    id: input.id,
    kind: input.kind,
    text,
    confidence: Math.round(input.confidence * 100) / 100,
    provenance: validProvenance,
    createdAtTurn: input.createdAtTurn,
    expiresAfterTurns: input.expiresAfterTurns ?? 3,
    doNotUseIf,
    tokenCount,
  };
  log.info(
    {
      kind: envelope.kind,
      confidence: envelope.confidence,
      provenanceCount: envelope.provenance.length,
      tokenCount: envelope.tokenCount,
      createdAtTurn: envelope.createdAtTurn,
    },
    'SYSTEM2_ENVELOPE_BUILT'
  );
  return envelope;
}

/**
 * SALMONN-duo clause-boundary injection point: aligns Loop-1 delivery of a
 * System2InsightEnvelope to the earliest natural clause boundary so spoken
 * speech never breaks mid-word.
 */
export function injectAtClauseBoundary(
  spokenBuffer: string,
  envelope: System2InsightEnvelope
): ClauseBoundaryInjection {
  const injectedNote = formatEnvelopeForClauseBoundary(envelope);
  const match = CLAUSE_BOUNDARY.exec(spokenBuffer);
  if (!match || match.index === undefined) {
    return {
      beforeBoundary: spokenBuffer,
      injectedNote,
      afterBoundary: '',
      boundaryFound: false,
    };
  }
  const splitAt = match.index + match[0].length;
  return {
    beforeBoundary: spokenBuffer.slice(0, splitAt).trimEnd(),
    injectedNote,
    afterBoundary: spokenBuffer.slice(splitAt).trimStart(),
    boundaryFound: true,
  };
}
