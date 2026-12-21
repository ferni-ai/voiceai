/**
 * Turn Processor - Context Injection & Celebration Events
 *
 * Injects turn processing results into the LLM context and
 * extracts celebration events for frontend visual feedback.
 */

import type { llm } from '@livekit/agents';
import { flagOn } from '../../../config/env-flag.js';
import { withRevivedIntelligence } from '../../../intelligence/revived/revived-intelligence.js';
import { createLogger } from '../../../utils/safe-logger.js';
import { MAX_PUSHED_CONTEXT_CHARS } from '../../multi-agent/turn-context-header.js';
import type { TurnProcessorResult } from '../types.js';
import { compileContextInjections } from './context-compiler.js';
import { memoryFreeExtra, withoutHeldMemory } from './crisis-memory-recall.js';
import { isSafetyCategory, safetyExtra } from './safety-note.js';

const log = createLogger({ module: 'ContextCompiler' });

/**
 * Inject turn processing results into the LLM context
 *
 * Call this after processTurn() to add all context injections to the chat.
 */
export function injectTurnContext(
  turnCtx: llm.ChatContext,
  result: TurnProcessorResult,
  turn?: { sessionId: string; turnNumber: number }
): void {
  // What Ferni knows from earlier calls (REVIVED_INTELLIGENCE), already loaded. A crisis turn
  // leaves recalled memory out (CRISIS_NO_MEMORY_RECALL, crisis-memory-recall.ts).
  const revived = withRevivedIntelligence(result.context.injections, {
    sessionId: turn?.sessionId,
    turn: turn?.turnNumber,
    crisis: result.crisis?.isCrisis,
    maxChars: MAX_PUSHED_CONTEXT_CHARS,
  });
  const injections = withoutHeldMemory(revived, {
    crisis: result.crisis,
    sessionId: turn?.sessionId,
  });

  if (injections.length === 0) return;

  // DEBUG: Log all injections being added
  const debugInjections = process.env.DEBUG_INJECTIONS === 'true';
  if (debugInjections) {
    const totalChars = injections.reduce((sum, inj) => sum + inj.content.length, 0);
    const categories = injections.map((inj) => `${inj.category}(${inj.content.length})`).join(', ');
    process.stderr.write(`\n${'='.repeat(80)}\n`);
    process.stderr.write(
      `[INJECTION DEBUG] ${injections.length} injections, ${totalChars} chars total\n`
    );
    process.stderr.write(`[INJECTION DEBUG] Categories: ${categories}\n`);
    process.stderr.write(`${'='.repeat(80)}\n`);

    // Log each injection content (truncated)
    for (const inj of injections) {
      const preview = inj.content.slice(0, 200).replace(/\n/g, ' ');
      process.stderr.write(`[${inj.category}] (priority ${inj.priority}): ${preview}...\n`);
    }
    process.stderr.write(`${'='.repeat(80)}\n\n`);
  }

  // Crisis or safety guidance is its own marked note, ahead of the rest: never
  // held for a later reply, and never cut from the pushed note (#2618, pushed-notes.ts).
  const join = (list: readonly (typeof injections)[number][]): string =>
    list.map((inj) => inj.content).join('\n\n');
  let safety: readonly (typeof injections)[number][];
  let rest: readonly (typeof injections)[number][];
  if (flagOn('CONTEXT_COMPILER_BUDGET')) {
    const compiled = compileContextInjections(injections);
    safety = compiled.safety;
    rest = compiled.kept;
    if (compiled.stats.prunedCount > 0 || compiled.stats.dedupedCount > 0) {
      log.debug(
        {
          sessionId: turn?.sessionId,
          turnNumber: turn?.turnNumber,
          keptCount: compiled.stats.keptCount,
          prunedCount: compiled.stats.prunedCount,
          dedupedCount: compiled.stats.dedupedCount,
          keptChars: compiled.stats.keptChars,
          savedChars: compiled.stats.savedChars,
          keptCategories: compiled.stats.keptCategories,
          prunedCategories: compiled.stats.prunedCategories,
        },
        'CONTEXT_COMPILER_BUDGETED'
      );
    }
  } else {
    safety = injections.filter((inj) => isSafetyCategory(inj.category));
    rest = injections.filter((inj) => !isSafetyCategory(inj.category));
  }
  const categories = safety.map((inj) => inj.category);
  if (safety.length > 0) {
    turnCtx.addMessage({ role: 'user', content: join(safety), extra: safetyExtra(categories) });
  }
  // The note keeps its text without recalled memory, for a crisis reply (CRISIS_NO_MEMORY_RECALL).
  const memoryFree = memoryFreeExtra([...rest], join);
  if (rest.length > 0) {
    turnCtx.addMessage({
      role: 'user',
      content: join(rest),
      ...(memoryFree && { extra: memoryFree }),
    });
  }
}

/**
 * Get celebration events from context injections
 * (For sending visual feedback to frontend)
 */
export function getCelebrationEvents(
  result: TurnProcessorResult
): Array<{ category: string; content: string }> {
  const celebrationCategories = ['milestone', 'achievement', 'aha_moment', 'good_news'];

  return result.context.injections
    .filter((inj) => celebrationCategories.includes(inj.category))
    .map((inj) => ({ category: inj.category, content: inj.content }));
}
