/**
 * Smart Injection Filter (Level 70 - Intelligence)
 *
 * The problem: 28+ injection categories fire on EVERY turn, overwhelming the LLM.
 * The solution: Be selective like a human would be.
 *
 * A human friend doesn't think about ALL possible response strategies every time.
 * They naturally focus on what matters in the moment:
 * - Is this person in crisis? → Safety first
 * - Are they sharing something emotional? → Focus on presence
 * - Are they asking a practical question? → Focus on being helpful
 * - Is this casual chat? → Keep it light, don't overthink
 *
 * This filter reduces injection noise by:
 * 1. Only allowing ESSENTIAL injections always (safety, identity)
 * 2. Selecting CONTEXTUAL injections based on conversation state
 * 3. Limiting total injection count and size
 *
 * Canonical implementation lives here so domain layers (context-routing) can
 * import without depending on the application layer (agents/).
 *
 * @module intelligence/utils/injection-filter
 */

import { flagOn } from '../../config/env-flag.js';
import type { ContextInjection } from '../../types/context-injection-types.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'InjectionFilter' });

// ============================================================================
// CONFIGURATION
// ============================================================================

/**
 * Categories that ALWAYS get through (non-negotiable)
 *
 * These are "Better than Human" capabilities that should NEVER be filtered:
 * - safety/crisis: Life-safety
 * - identity: Persona consistency
 * - boundaries: Respecting user's sensitive topics (trust system)
 * - unsaid: Detecting what user isn't saying (emotional mismatches, permission seeking)
 */
export const ESSENTIAL_CATEGORIES = new Set([
  'safety',
  'crisis_response',
  'identity',
  'boundaries', // Trust: Topics to avoid - critical for user safety/comfort
  'unsaid', // Trust: Emotional mismatches, permission seeking - "Better than Human" listening
  // The crisis guidance that rides beside safety on later turns: the casual budget (600 chars)
  // dropped crisis_follow_up by one character after a crisis turn ("okay sure" reads casual).
  'safety_soft_check',
  'crisis_transfer',
  'crisis_follow_up',
  'scientific_early_warning', // "provide crisis resources" (safety-coaching-builders.ts)
]);

/**
 * Injections that carry crisis or safety guidance for their reply, told apart by
 * category (agents/processors/turn-processor/safety-note.ts reads this set).
 */
export const SAFETY_CATEGORIES: ReadonlySet<string> = new Set([
  'safety', // escalation awareness (safety-coaching-builders.ts)
  'crisis_response', // [CRISIS SUPPORT], crisis guidance (turn-handler.ts)
  'safety_soft_check', // SOFT_CRISIS_CHECK (crisis-agreement.ts)
  'scientific_early_warning', // early-warning.ts through scientific coaching
  'crisis_transfer', // transfer awareness with crisis indicators (better-than-human-builders.ts)
  'crisis_follow_up', // a caller with a recent crisis (better-than-human-builders.ts)
]);

/**
 * Categories the dedup never drops (deduplicateInjections): the filter's
 * essentials, plus the crisis and listening guidance that rides beside them.
 * Derived from ESSENTIAL_CATEGORIES so the two cannot drift. At the emergency
 * level `safety` and `crisis_response` both say "crisis", and the keyword
 * clusters dropped crisis_response with its validation line and named resource.
 */
export const DEDUP_PROTECTED_CATEGORIES: ReadonlySet<string> = new Set([
  ...ESSENTIAL_CATEGORIES,
  ...SAFETY_CATEGORIES,
  'emotional_guidance',
]);

/**
 * CALL_REPORT_REACHES_YOU=on: the While You Were Away block, which carries the
 * report of a call Ferni made for the owner, is never dropped for the budget
 * (but in crisis mode) nor as a near-duplicate (call-report.ts). Beside any
 * safety guidance it is dropped: it waits for the next call.
 */
const keptCallReport = (category: string): boolean =>
  category === 'pending_background_results' && flagOn('CALL_REPORT_REACHES_YOU');

/**
 * Categories that are NICE-TO-HAVE but can be dropped
 */
export const OPTIONAL_CATEGORIES = new Set([
  'catchphrase',
  'response_prefix',
  'conversation_state',
  'wrap_up',
  'story_opportunity',
  'mode_transition',
  'situational_response',
  'pushback',
  'health_awareness',
  'ambient_awareness',
]);

/**
 * Maximum injections to allow per turn (default)
 * LATENCY OPTIMIZATION: Reduced from 8 to 6 - fewer injections = faster LLM TTFT
 */
export const MAX_INJECTIONS = 6;

/**
 * Maximum total characters for all injections (default)
 * LATENCY OPTIMIZATION: Reduced from 2000 to 1500 - smaller context = faster LLM TTFT
 */
export const MAX_TOTAL_CHARS = 1500;

/**
 * FAST MODE: For casual/simple exchanges - even more aggressive limits
 */
const FAST_MODE_MAX_INJECTIONS = 3;
const FAST_MODE_MAX_CHARS = 600;

/** CONTEXT_COMPILER_BUDGET=on: the character budget of a turn that is not casual. */
const BUDGETED_MAX_CHARS = 2400;

/** The count and character budget filterInjections gives a mode (casual is fast mode). */
export function filterBudget(mode: ConversationMode): { maxInjections: number; maxChars: number } {
  if (mode === 'casual') {
    return { maxInjections: FAST_MODE_MAX_INJECTIONS, maxChars: FAST_MODE_MAX_CHARS };
  }
  const maxChars = flagOn('CONTEXT_COMPILER_BUDGET') ? BUDGETED_MAX_CHARS : MAX_TOTAL_CHARS;
  return { maxInjections: MAX_INJECTIONS, maxChars };
}

/** How many injections of each category a list holds (category names only, never content). */
function countByCategory(list: readonly ContextInjection[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const injection of list) counts[injection.category] = (counts[injection.category] ?? 0) + 1;
  return counts;
}

// ============================================================================
// CONVERSATION MODES
// ============================================================================

export type ConversationMode =
  | 'crisis' // User in distress - safety focus
  | 'emotional' // Sharing feelings - presence focus
  | 'practical' // Asking questions - helpful focus
  | 'casual' // Light chat - keep it simple
  | 'deep' // Exploring meaning - thoughtful focus
  | 'unknown'; // Default

/**
 * Detect conversation mode from user text and analysis
 */
export function detectConversationMode(
  userText: string,
  emotionalIntensity?: number,
  crisisDetected?: boolean
): ConversationMode {
  const text = userText.toLowerCase();

  // Crisis mode
  if (crisisDetected) return 'crisis';

  // Emotional mode - sharing feelings
  const emotionalIndicators = [
    'feel',
    'feeling',
    'felt',
    'sad',
    'happy',
    'angry',
    'scared',
    'worried',
    'anxious',
    'stressed',
    'overwhelmed',
    'hurt',
    'love',
    'hate',
    'miss',
    'lonely',
    'afraid',
  ];
  if (
    emotionalIndicators.some((w) => text.includes(w)) ||
    (emotionalIntensity && emotionalIntensity > 0.6)
  ) {
    return 'emotional';
  }

  // Practical mode - asking questions
  const practicalIndicators = [
    'how do i',
    'what should',
    'can you help',
    'i need to',
    'tell me about',
    'what is',
    'how does',
    '?',
  ];
  if (practicalIndicators.some((w) => text.includes(w))) {
    return 'practical';
  }

  // Deep mode - exploring meaning
  const deepIndicators = [
    'meaning',
    'purpose',
    'why do',
    'what if',
    'philosophy',
    'life',
    'death',
    'existence',
    'believe',
    'values',
  ];
  if (deepIndicators.some((w) => text.includes(w))) {
    return 'deep';
  }

  // Casual mode - short, simple exchanges
  if (text.length < 50 && !text.includes('?')) {
    return 'casual';
  }

  return 'unknown';
}

/**
 * Get priority categories for a conversation mode
 */
function getPriorityCategories(mode: ConversationMode): Set<string> {
  switch (mode) {
    case 'crisis':
      return new Set(['safety', 'crisis_response', 'identity', 'emotional_guidance']);

    case 'emotional':
      return new Set([
        'emotional_guidance',
        'emotional_transition',
        'humanizing',
        'response_length',
        'pacing',
        'proactive_outreach',
        'celebration',
        'growth',
        'callback',
      ]);

    case 'practical':
      return new Set(['context', 'tasks', 'response_length', 'coaching']);

    case 'deep':
      return new Set([
        'coaching',
        'context',
        'humanizing',
        'response_length',
        'proactive_outreach',
        'growth',
        'callback',
      ]);

    case 'casual':
      return new Set(['response_length']);

    default:
      return new Set(['response_length', 'context']);
  }
}

// ============================================================================
// MAIN FILTER
// ============================================================================

export interface FilterOptions {
  mode?: ConversationMode;
  userText?: string;
  emotionalIntensity?: number;
  crisisDetected?: boolean;
  maxInjections?: number;
  maxChars?: number;
  /** If true, bypasses filter (for debugging) */
  bypassFilter?: boolean;
}

/**
 * Filter injections to only what's relevant for this turn
 *
 * LATENCY OPTIMIZATION (Dec 2024):
 * - Uses "fast mode" for casual conversations with aggressive limits
 * - Reduces context size to minimize LLM time-to-first-token
 */
export function filterInjections(
  injections: ContextInjection[],
  options: FilterOptions = {}
): ContextInjection[] {
  // Bypass filter if requested
  if (options.bypassFilter) {
    return injections;
  }

  // Detect mode if not provided
  const mode =
    options.mode ??
    detectConversationMode(
      options.userText ?? '',
      options.emotionalIntensity,
      options.crisisDetected
    );

  // LATENCY OPTIMIZATION: Use aggressive limits for casual/simple exchanges
  const isFastMode = mode === 'casual';
  const budget = filterBudget(mode);
  const maxInjections = options.maxInjections ?? budget.maxInjections;
  const maxChars = options.maxChars ?? budget.maxChars;

  const priorityCategories = getPriorityCategories(mode);
  const filtered: ContextInjection[] = [];
  let totalChars = 0;

  const sorted = [...injections].sort((a, b) => b.priority - a.priority);
  const safetyTurn = injections.some((i) => SAFETY_CATEGORIES.has(i.category));

  for (const injection of sorted) {
    if (safetyTurn && keptCallReport(injection.category)) continue;
    if (ESSENTIAL_CATEGORIES.has(injection.category)) {
      filtered.push(injection);
      totalChars += injection.content.length;
      continue;
    }

    if (
      OPTIONAL_CATEGORIES.has(injection.category) &&
      !priorityCategories.has(injection.category)
    ) {
      continue;
    }

    const isPriority =
      priorityCategories.has(injection.category) ||
      (mode !== 'crisis' && keptCallReport(injection.category));

    if (filtered.length >= maxInjections && !isPriority) {
      continue;
    }

    if (totalChars + injection.content.length > maxChars && !isPriority) {
      continue;
    }

    filtered.push(injection);
    totalChars += injection.content.length;
  }

  if (flagOn('CONTEXT_COMPILER_BUDGET') && filtered.length < injections.length) {
    const kept = new Set(filtered);
    log.debug(
      {
        mode,
        maxChars,
        keptChars: totalChars,
        kept: countByCategory(filtered),
        dropped: countByCategory(injections.filter((injection) => !kept.has(injection))),
      },
      'INJECTION_FILTER_BUDGETED'
    );
  }

  if (process.env.DEBUG_INJECTIONS === 'true') {
    const removed = injections.length - filtered.length;
    const fastModeStr = isFastMode ? ' [FAST MODE]' : '';
    process.stderr.write(
      `[INJECTION FILTER] Mode: ${mode}${fastModeStr}, Kept: ${filtered.length}/${injections.length}, Removed: ${removed}, Chars: ${totalChars}/${maxChars}\n`
    );
  }

  return filtered;
}

// ============================================================================
// SEMANTIC DEDUPLICATION
// ============================================================================

const SEMANTIC_CLUSTERS: readonly string[][] = [
  ['empathy', 'empathetic', 'listen', 'understand', 'presence', 'supportive', 'validate'],
  ['crisis', 'safety', 'emergency', 'urgent', 'distress', 'harm'],
  ['brief', 'concise', 'short', 'succinct', 'keep it short'],
  ['acknowledge', 'recognize', 'notice', 'aware', 'see that'],
  ['pause', 'slow', 'space', 'breath', 'gentle'],
  ['celebrate', 'congratulate', 'proud', 'achievement', 'milestone', 'win'],
];

function extractKeywords(content: string): Set<string> {
  const words = content
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  return new Set(words);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  const intersection = new Set([...a].filter((x) => b.has(x)));
  const union = new Set([...a, ...b]);
  return intersection.size / union.size;
}

function areSemanticallySimilar(a: ContextInjection, b: ContextInjection): boolean {
  if (a.category === b.category) return true;
  const keywordsA = extractKeywords(a.content);
  const keywordsB = extractKeywords(b.content);
  const directSimilarity = jaccardSimilarity(keywordsA, keywordsB);
  if (directSimilarity > 0.4) return true;
  for (const cluster of SEMANTIC_CLUSTERS) {
    const clusterSet = new Set(cluster);
    const aHasCluster = [...keywordsA].some((w) => clusterSet.has(w));
    const bHasCluster = [...keywordsB].some((w) => clusterSet.has(w));
    if (aHasCluster && bHasCluster) return true;
  }
  return false;
}

/**
 * Deduplicate semantically similar injections. An injection in a protected
 * category (DEDUP_PROTECTED_CATEGORIES) is dropped only when its content is
 * identical to one already kept.
 */
export function deduplicateInjections(injections: ContextInjection[]): ContextInjection[] {
  if (injections.length <= 1) return injections;
  const sorted = [...injections].sort((a, b) => b.priority - a.priority);
  const kept: ContextInjection[] = [];
  const skipped = new Set<number>();

  for (let i = 0; i < sorted.length; i++) {
    if (skipped.has(i)) continue;
    const current = sorted[i];
    kept.push(current);
    for (let j = i + 1; j < sorted.length; j++) {
      if (skipped.has(j)) continue;
      const other = sorted[j];
      const duplicate =
        DEDUP_PROTECTED_CATEGORIES.has(other.category) || keptCallReport(other.category)
          ? other.content === current.content
          : areSemanticallySimilar(current, other);
      if (duplicate) skipped.add(j);
    }
  }

  if (process.env.DEBUG_INJECTIONS === 'true' && skipped.size > 0) {
    process.stderr.write(
      `[INJECTION DEDUP] Removed ${skipped.size} semantically similar injections\n`
    );
  }

  return kept;
}

export default {
  filterInjections,
  deduplicateInjections,
  detectConversationMode,
  ESSENTIAL_CATEGORIES,
  DEDUP_PROTECTED_CATEGORIES,
  OPTIONAL_CATEGORIES,
  MAX_INJECTIONS,
  MAX_TOTAL_CHARS,
};
