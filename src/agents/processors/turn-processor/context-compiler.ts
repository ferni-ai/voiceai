/**
 * Budgeted Context Compiler & Causal Attribution (`CONTEXT_COMPILER_BUDGET`).
 *
 * Priority-ranks, deduplicates, and char-budgets non-safety turn context
 * injections while preserving every crisis/safety injection untouched and
 * recording structured non-PII attribution telemetry (`keptCategories`,
 * `prunedCategories`, `savedChars`).
 *
 * @module agents/processors/turn-processor/context-compiler
 */

import type { ContextInjection } from '../../../types/context-injection-types.js';
import { isSafetyCategory } from './safety-note.js';

/** Default non-safety context injection budget (~600 tokens at ~4 chars/token). */
export const DEFAULT_CONTEXT_BUDGET_CHARS = 2400;
const SEPARATOR_CHARS = 2; // '\n\n'

export interface ContextCompilerOptions {
  /** Maximum total characters allowed for non-safety context injections. */
  readonly maxChars?: number;
}

export interface ContextCompilerStats {
  readonly totalInputCount: number;
  readonly safetyCount: number;
  readonly keptCount: number;
  readonly prunedCount: number;
  readonly dedupedCount: number;
  readonly inputChars: number;
  readonly keptChars: number;
  readonly savedChars: number;
  readonly budgetChars: number;
  readonly keptCategories: readonly string[];
  readonly prunedCategories: readonly string[];
}

export interface CompiledContextResult {
  /** Crisis and safety injections, strictly preserved in full and in original order. */
  readonly safety: readonly ContextInjection[];
  /** Deduplicated, priority-packed non-safety injections fitting within `budgetChars`. */
  readonly kept: readonly ContextInjection[];
  /** Non-PII attribution summary for telemetry and latency/prompt auditing. */
  readonly stats: ContextCompilerStats;
}

function normalizeContentKey(content: string): string {
  return content.trim().replace(/\s+/g, ' ');
}

function dedupeByPriority(items: readonly ContextInjection[]): {
  readonly unique: readonly { readonly item: ContextInjection; readonly index: number }[];
  readonly dedupedCount: number;
  readonly dedupedChars: number;
} {
  const bestByKey = new Map<string, { readonly item: ContextInjection; readonly index: number }>();
  let dedupedCount = 0;
  let dedupedChars = 0;

  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    if (!item) continue;
    const key = normalizeContentKey(item.content);
    const existing = bestByKey.get(key);
    if (!existing) {
      bestByKey.set(key, { item, index });
      continue;
    }
    dedupedCount += 1;
    if (item.priority > existing.item.priority) {
      dedupedChars += existing.item.content.length;
      bestByKey.set(key, { item, index });
    } else {
      dedupedChars += item.content.length;
    }
  }

  return { unique: [...bestByKey.values()], dedupedCount, dedupedChars };
}

/**
 * Compile turn context injections under a strict character budget for non-safety items.
 *
 * Safety/crisis injections (`isSafetyCategory`) are partitioned out first and are NEVER
 * deduplicated away, reordered, truncated, or dropped regardless of budget.
 */
export function compileContextInjections(
  injections: readonly ContextInjection[],
  options: ContextCompilerOptions = {}
): CompiledContextResult {
  const budgetChars =
    typeof options.maxChars === 'number' &&
    Number.isFinite(options.maxChars) &&
    options.maxChars > 0
      ? Math.floor(options.maxChars)
      : DEFAULT_CONTEXT_BUDGET_CHARS;

  const safety: ContextInjection[] = [];
  const nonSafety: ContextInjection[] = [];
  for (const inj of injections) {
    if (isSafetyCategory(inj.category)) safety.push(inj);
    else nonSafety.push(inj);
  }

  const inputChars = nonSafety.reduce((sum, inj) => sum + inj.content.length, 0);
  const { unique, dedupedCount, dedupedChars } = dedupeByPriority(nonSafety);

  // Higher priority first; deterministic tie-break by original order.
  const ranked = [...unique].sort((a, b) =>
    b.item.priority !== a.item.priority ? b.item.priority - a.item.priority : a.index - b.index
  );

  const kept: ContextInjection[] = [];
  const prunedCategories: string[] = [];
  let keptChars = 0;
  let prunedChars = 0;

  for (const { item } of ranked) {
    const separator = kept.length > 0 ? SEPARATOR_CHARS : 0;
    const needed = item.content.length + separator;
    if (keptChars + needed <= budgetChars) {
      kept.push(item);
      keptChars += needed;
    } else {
      prunedCategories.push(item.category);
      prunedChars += item.content.length;
    }
  }

  return {
    safety,
    kept,
    stats: {
      totalInputCount: injections.length,
      safetyCount: safety.length,
      keptCount: kept.length,
      prunedCount: prunedCategories.length,
      dedupedCount,
      inputChars,
      keptChars,
      savedChars: dedupedChars + prunedChars,
      budgetChars,
      keptCategories: kept.map((inj) => inj.category),
      prunedCategories,
    },
  };
}
