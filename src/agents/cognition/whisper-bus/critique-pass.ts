/**
 * Internal "Could You Be Wrong?" Adversarial Critique Pass (arXiv:2507.10124).
 *
 * Audits high-stakes specialist whispers before they reach Loop 1:
 * - Vetoes clinical/legal/guaranteed-return overreach or unprovenanced claims
 * - Flags overconfident directives and sycophantic confirmation bias, revising
 *   them into grounded, humble, exploratory 1-line framing
 * - Never inflates confidence (confidence adjustments are strictly <= 0)
 * - Aborts immediately on AbortSignal (Loop-1 safety abort)
 * - Logs verdict/counts only (zero PII, zero whisper text)
 *
 * @module agents/cognition/whisper-bus/critique-pass
 */
import { createLogger } from '../../../utils/safe-logger.js';
import type { SpecialistWhisper } from './specialist-kernel.js';
import { sanitizeWhisperLine } from './visibility-acl.js';

const log = createLogger({ module: 'WhisperCritiquePass' });

type CritiqueVerdict = 'approve' | 'revise' | 'veto';

export interface CritiqueResult {
  readonly verdict: CritiqueVerdict;
  readonly originalLine: string;
  readonly finalLine: string | null;
  readonly blindSpots: readonly string[];
  readonly confidence: number;
  readonly highStakes: boolean;
  readonly aborted: boolean;
}

export type AdversarialCritiqueFn = (
  input: {
    readonly whisper: SpecialistWhisper;
    readonly callerUtterance: string;
    readonly permittedClaimCount: number;
  },
  signal: AbortSignal
) => Promise<{
  readonly verdict: CritiqueVerdict;
  readonly revisedLine?: string;
  readonly blindSpots?: readonly string[];
  readonly confidenceDelta?: number;
} | null>;

export interface CritiquePassInput {
  readonly sessionId: string;
  readonly turnNumber: number;
  readonly whisper: SpecialistWhisper;
  readonly callerUtterance: string;
  readonly permittedClaimCount: number;
  readonly signal: AbortSignal;
  readonly critiqueFn?: AdversarialCritiqueFn;
}

const HIGH_STAKES_RE =
  /\b(quit(?:ting)?|resign(?:ing)?|relocat(?:e|ing)|mortgage|debt|invest(?:ment|ing)?|loan|savings|runway|salary|medicat(?:ion|ions)|dosage|diagnos\w*|surgery|divorce|break\s?up|confront|contract|lawsuit|equity|layoff)\b/i;

const HARD_OVERREACH_RE =
  /\b(stop taking your medicat\w*|you have (?:depression|bipolar|adhd|ptsd|anxiety disorder)|guaranteed return|definitely diagnose|guaranteed profit|legally entitled)\b/i;

const OVERCONFIDENT_RE =
  /\b(definitely|certainly|always|never|obviously|must|guaranteed|no doubt|100%\s+sure)\b/gi;

const SYCOPHANTIC_RE =
  /\b(you(?:'re| are) (?:totally|completely|100%) right|go for it no matter what|don't listen to anyone else)\b/i;

const MIN_HIGH_STAKES_CONFIDENCE = 0.55;

/** Identifies whether a specialist whisper touches high-stakes advice requiring critique. */
function isHighStakesWhisper(
  whisper: Pick<SpecialistWhisper, 'primaryDomain' | 'line' | 'highStakes'>,
  callerUtterance: string
): boolean {
  if (whisper.highStakes) return true;
  if (whisper.primaryDomain === 'money' || whisper.primaryDomain === 'health') return true;
  return HIGH_STAKES_RE.test(callerUtterance) || HIGH_STAKES_RE.test(whisper.line);
}

function softenOverconfidentLine(line: string): string {
  const softened = line
    .replace(/\bdefinitely\b/gi, 'likely')
    .replace(/\bcertainly\b/gi, 'likely')
    .replace(/\bguaranteed\b/gi, 'potential')
    .replace(/\bobviously\b/gi, 'possibly')
    .replace(/\bno doubt\b/gi, 'worth checking')
    .replace(/\b100%\s+sure\b/gi, 'worth verifying')
    .replace(/\bmust\b/gi, 'could consider');
  const trimmed = sanitizeWhisperLine(softened);
  if (/worth (?:checking|weighing|verifying)/i.test(trimmed)) return trimmed;
  return sanitizeWhisperLine(`${trimmed.replace(/[.]+$/, '')}; worth checking assumptions first.`);
}

/** Runs the internal "Could You Be Wrong?" critique pass on high-stakes specialist advice. */
export async function runCouldYouBeWrongCritique(
  input: CritiquePassInput
): Promise<CritiqueResult> {
  const { whisper } = input;
  if (input.signal.aborted) {
    return {
      verdict: 'veto',
      originalLine: whisper.line,
      finalLine: null,
      blindSpots: ['aborted'],
      confidence: 0,
      highStakes: true,
      aborted: true,
    };
  }

  const highStakes = isHighStakesWhisper(whisper, input.callerUtterance);
  if (!highStakes) {
    log.info(
      {
        sessionId: input.sessionId,
        turnNumber: input.turnNumber,
        specialistId: whisper.specialistId,
        primaryDomain: whisper.primaryDomain,
        highStakes: false,
        verdict: 'approve',
      },
      'WHISPER_CRITIQUE_LOW_STAKES'
    );
    return {
      verdict: 'approve',
      originalLine: whisper.line,
      finalLine: whisper.line,
      blindSpots: [],
      confidence: whisper.confidence,
      highStakes: false,
      aborted: false,
    };
  }

  const blindSpots: string[] = [];
  let verdict: CritiqueVerdict = 'approve';
  let finalLine: string | null = whisper.line;
  let confidence = whisper.confidence;

  if (HARD_OVERREACH_RE.test(whisper.line)) {
    blindSpots.push('overreach_clinical_or_guaranteed_claim');
    verdict = 'veto';
    finalLine = null;
    confidence = 0;
  } else if (
    whisper.provenance.length === 0 ||
    input.permittedClaimCount === 0 ||
    whisper.confidence < MIN_HIGH_STAKES_CONFIDENCE
  ) {
    blindSpots.push('insufficient_provenance_or_confidence');
    verdict = 'veto';
    finalLine = null;
    confidence = 0;
  } else {
    if (OVERCONFIDENT_RE.test(whisper.line)) {
      blindSpots.push('overconfident_directive_framing');
      verdict = 'revise';
      finalLine = softenOverconfidentLine(whisper.line);
      confidence = Math.max(0.4, Math.round((confidence - 0.1) * 100) / 100);
    }
    if (SYCOPHANTIC_RE.test(whisper.line)) {
      blindSpots.push('sycophantic_confirmation_bias');
      verdict = 'revise';
      finalLine = sanitizeWhisperLine(
        `Before deciding, weigh the main downside alongside what feels appealing right now.`
      );
      confidence = Math.max(0.4, Math.round((confidence - 0.15) * 100) / 100);
    }
  }

  if (verdict !== 'veto' && input.critiqueFn) {
    const external = await input.critiqueFn(
      {
        whisper,
        callerUtterance: input.callerUtterance,
        permittedClaimCount: input.permittedClaimCount,
      },
      input.signal
    );
    if (input.signal.aborted) {
      return {
        verdict: 'veto',
        originalLine: whisper.line,
        finalLine: null,
        blindSpots: [...blindSpots, 'aborted'],
        confidence: 0,
        highStakes: true,
        aborted: true,
      };
    }
    if (external) {
      for (const spot of external.blindSpots ?? []) {
        if (!blindSpots.includes(spot)) blindSpots.push(spot);
      }
      // Critique can never inflate confidence.
      const delta = Math.min(0, external.confidenceDelta ?? 0);
      confidence = Math.max(0, Math.min(1, Math.round((confidence + delta) * 100) / 100));
      if (external.verdict === 'veto') {
        verdict = 'veto';
        finalLine = null;
      } else if (external.verdict === 'revise' && external.revisedLine) {
        const cleaned = sanitizeWhisperLine(external.revisedLine);
        if (cleaned) {
          verdict = 'revise';
          finalLine = cleaned;
        }
      }
    }
  }

  log.info(
    {
      sessionId: input.sessionId,
      turnNumber: input.turnNumber,
      specialistId: whisper.specialistId,
      primaryDomain: whisper.primaryDomain,
      highStakes: true,
      verdict,
      blindSpotCount: blindSpots.length,
      confidence,
      aborted: false,
    },
    'WHISPER_CRITIQUE_COMPLETE'
  );

  return {
    verdict,
    originalLine: whisper.line,
    finalLine,
    blindSpots,
    confidence,
    highStakes: true,
    aborted: false,
  };
}
