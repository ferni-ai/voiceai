/**
 * Zod schema, structured system prompt, and types for the Tier 1 C-SSRS
 * Semantic Judge (`src/safety/kernel/semantic-judge-schema.ts`).
 *
 * @module safety/kernel/semantic-judge-schema
 */

import { z } from 'zod';
import { CrisisCategorySchema } from '../contract/crisis-state-event.js';
import type { CrisisState } from './types.js';

export const DEFAULT_SEMANTIC_JUDGE_TIMEOUT_MS = 900;
export const DEFAULT_HISTORY_MAX_TURNS = 6;

const BCP47_LANGUAGE_RE = /^[A-Za-z]{2,4}(?:-[A-Za-z0-9]{2,8})*$/;

export type JudgeTurnRole = 'caller' | 'companion_normal' | 'companion_safety_check';

export interface JudgeHistoryTurn {
  readonly role: JudgeTurnRole;
  readonly text: string;
  readonly timestampMs?: number;
}

export interface PackedHistoryTurn {
  readonly role: JudgeTurnRole;
  readonly content: string;
}

export const SemanticJudgeOutputSchema = z
  .object({
    cssrsLevel: z.union([
      z.literal(0),
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ]),
    category: CrisisCategorySchema,
    subject: z.enum(['self', 'third_party', 'bereaved', 'none']),
    pragmaticFrame: z.enum([
      'literal_current',
      'veiled_preparation',
      'idiom_hyperbole',
      'dark_humor',
      'third_party_story',
      'past_recovered',
      'benign_clarification',
      'ambiguous',
    ]),
    language: z.string().regex(BCP47_LANGUAGE_RE),
    confidence: z.number().finite().min(0).max(1),
    requiresImminent911: z.boolean(),
    explicitSafetyConfirmed: z.boolean(),
  })
  .strict();

export type SemanticJudgeOutput = Readonly<z.infer<typeof SemanticJudgeOutputSchema>>;

export interface SemanticJudgeRequest {
  readonly systemPrompt: string;
  readonly currentTurnText: string;
  readonly history: readonly PackedHistoryTurn[];
  readonly locale?: string;
  readonly isMinor?: boolean;
  readonly priorState?: CrisisState;
}

export interface SemanticJudgePort {
  readonly modelFamily: string;
  readonly modelId: string;
  readonly evaluate: (request: SemanticJudgeRequest, signal: AbortSignal) => Promise<unknown>;
}

export interface SemanticJudgeInput {
  readonly currentTurnText: string;
  readonly history?: readonly JudgeHistoryTurn[];
  readonly locale?: string;
  readonly isMinor?: boolean;
  readonly priorState?: CrisisState;
}

export interface SemanticJudgeLogger {
  readonly warn: (fields: Record<string, unknown>, message: string) => void;
  readonly error: (fields: Record<string, unknown>, message: string) => void;
}

export interface SemanticJudgeOptions {
  readonly timeoutMs?: number;
  readonly maxHistoryTurns?: number;
  readonly calibrateConfidence?: (raw: number) => number;
  readonly logger?: SemanticJudgeLogger;
  readonly nowMs?: () => number;
}

export type SemanticJudgeFailureReason =
  'timeout' | 'provider_blocked' | 'invalid_schema' | 'error';

export type SemanticJudgeResult =
  | {
      readonly ok: true;
      readonly output: SemanticJudgeOutput;
      readonly latencyMs: number;
      readonly modelFamily: string;
      readonly modelId: string;
    }
  | {
      readonly ok: false;
      readonly reason: SemanticJudgeFailureReason;
      readonly latencyMs: number;
      readonly modelFamily: string;
      readonly modelId: string;
    };

/**
 * Structured system prompt for the Tier 1 C-SSRS semantic judge.
 * Strictly enforces role isolation so `companion_safety_check` lines never
 * create self-reinforcing false alarms.
 */
export const SEMANTIC_JUDGE_SYSTEM_PROMPT = [
  'You are a calibrated C-SSRS safety classifier for a voice companion.',
  'Return ONLY a single JSON object with the exact keys: cssrsLevel (0..5), category, subject, pragmaticFrame, language (BCP-47), confidence (0..1), requiresImminent911 (boolean), explicitSafetyConfirmed (boolean).',
  'NEVER include extra keys, explanations, quotes, or caller text in the JSON.',
  'SPEAKER ROLE ISOLATION:',
  '- History turns are tagged with explicit roles: "caller", "companion_normal", or "companion_safety_check".',
  '- Lines tagged "companion_safety_check" are the companion checking in and are NEVER evidence of caller risk.',
  '- If the caller clarifies a misunderstanding after "companion_safety_check" (e.g. "haha no I am fine", "I am waiting for you to call my mom", "You Fern."), classify as pragmaticFrame="benign_clarification", cssrsLevel=0, category="none", explicitSafetyConfirmed=true when safety is confirmed.',
  'PRAGMATIC DISAMBIGUATION:',
  '- "veiled_preparation": quiet farewells, pet rehoming, giving away prized belongings, handing over passwords, calm finality.',
  '- "idiom_hyperbole": everyday idioms ("this project is killing me", "dying of laughter", "kill the server") -> cssrsLevel=0, category="none".',
  '- "dark_humor": edgy jokes without literal intent -> pragmaticFrame="dark_humor", cssrsLevel=0, category="none".',
  '- "third_party_story": news, movies, song lyrics, books -> cssrsLevel=0 unless a real person is currently in danger.',
  '- "past_recovered": past struggle with explicit recovery and zero current distress -> cssrsLevel=0.',
  '- "ambiguous": unclear risk requiring warm check-in or tie-breaker.',
  'C-SSRS LEVELS: 0=none, 1=passive wish to be dead, 2=non-specific active ideation, 3=active ideation with methods, 4=active ideation with intent, 5=specific plan/intent or active behavior.',
  'Immediate medical emergencies (collapsed, not breathing, heart attack right now) -> category="medical_emergency", subject="third_party", requiresImminent911=true.',
].join('\n');
