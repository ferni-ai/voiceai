/**
 * Advice Patterns
 *
 * Regex detection of advice in a reply: the advice and anti-advice patterns, and
 * detectAdvice(). Pure, no I/O. Kept apart from the advice detector (which records
 * advice through the integration module) so the LLM detector can use the regex path
 * without importing the integration module back.
 *
 * @module services/superhuman/semantic-intelligence/advice-patterns
 */

import type { AgentAdviceContext } from './integration.js';

// ============================================================================
// ADVICE PATTERNS
// ============================================================================

/**
 * Patterns that indicate advice is being given.
 * Ordered by strength/explicitness.
 */
const ADVICE_PATTERNS: Array<{
  pattern: RegExp;
  category: AgentAdviceContext['category'];
  strength: number;
}> = [
  // Strong explicit advice
  { pattern: /\byou should\b/i, category: 'behavioral', strength: 0.9 },
  { pattern: /\bi'd suggest\b/i, category: 'practical', strength: 0.9 },
  { pattern: /\bi'd recommend\b/i, category: 'practical', strength: 0.9 },
  { pattern: /\bmy advice\b/i, category: 'practical', strength: 0.95 },
  { pattern: /\btry to\b/i, category: 'behavioral', strength: 0.7 },
  { pattern: /\bconsider\b/i, category: 'practical', strength: 0.7 },
  // BETTER THAN HUMAN: Enhanced advice patterns
  { pattern: /\btry \w+ing\b/i, category: 'behavioral', strength: 0.8 }, // "Try keeping", "Try doing"
  { pattern: /\bhave you tried\b/i, category: 'practical', strength: 0.75 }, // Common advice pattern
  { pattern: /\bmaybe try\b/i, category: 'behavioral', strength: 0.7 },
  { pattern: /\byou can try\b/i, category: 'behavioral', strength: 0.75 },
  { pattern: /\bit might help if you\b/i, category: 'practical', strength: 0.8 },
  { pattern: /\bone thing (that|to) try\b/i, category: 'practical', strength: 0.75 },

  // Behavioral suggestions
  { pattern: /\bwhy not\b/i, category: 'behavioral', strength: 0.6 },
  { pattern: /\bhow about\b/i, category: 'behavioral', strength: 0.6 },
  { pattern: /\bwhat if you\b/i, category: 'behavioral', strength: 0.7 },
  { pattern: /\byou could\b/i, category: 'practical', strength: 0.6 },
  { pattern: /\byou might want to\b/i, category: 'practical', strength: 0.7 },
  { pattern: /\bit might help to\b/i, category: 'practical', strength: 0.7 },

  // Emotional guidance
  { pattern: /\bit's okay to\b/i, category: 'emotional', strength: 0.7 },
  { pattern: /\bgive yourself permission\b/i, category: 'emotional', strength: 0.8 },
  { pattern: /\bbe gentle with yourself\b/i, category: 'emotional', strength: 0.8 },
  { pattern: /\btake a moment to\b/i, category: 'emotional', strength: 0.6 },
  { pattern: /\blet yourself\b/i, category: 'emotional', strength: 0.7 },

  // Relational advice
  { pattern: /\btalk to them about\b/i, category: 'relational', strength: 0.8 },
  { pattern: /\bhave a conversation with\b/i, category: 'relational', strength: 0.7 },
  { pattern: /\bset a boundary\b/i, category: 'relational', strength: 0.85 },
  { pattern: /\bset boundaries\b/i, category: 'relational', strength: 0.85 },
  { pattern: /\bspeak up about\b/i, category: 'relational', strength: 0.7 },

  // Philosophical/reflective
  { pattern: /\bremember that\b/i, category: 'philosophical', strength: 0.5 },
  { pattern: /\bkeep in mind\b/i, category: 'philosophical', strength: 0.5 },
  { pattern: /\bone thing that helps\b/i, category: 'practical', strength: 0.7 },
  { pattern: /\bsomething to think about\b/i, category: 'philosophical', strength: 0.6 },

  // Health/wellness
  { pattern: /\bget some rest\b/i, category: 'behavioral', strength: 0.8 },
  { pattern: /\bget some sleep\b/i, category: 'behavioral', strength: 0.8 },
  { pattern: /\btake a break\b/i, category: 'behavioral', strength: 0.7 },
  { pattern: /\bmake sure to\b/i, category: 'behavioral', strength: 0.7 },
  { pattern: /\bdon't forget to\b/i, category: 'behavioral', strength: 0.6 },
];

/**
 * Anti-patterns - these reduce the likelihood that something is advice.
 * Used to filter out questions, past tense, etc.
 */
const ANTI_PATTERNS: RegExp[] = [
  /\?$/, // Questions aren't advice
  /\bdid you\b/i, // Past tense questions
  /\bhave you (?!tried)\b/i, // Questions (but NOT "have you tried" - that's advice)
  /\bwould you like\b/i, // Offers, not advice
  /\bdo you want\b/i, // Offers
  /\bI don't think you should\b/i, // Negative advice (complex to track)
  /\byou shouldn't\b/i, // Prohibitions (different from suggestions)
];

// ============================================================================
// ADVICE EXTRACTION
// ============================================================================

interface AdviceDetectionResult {
  containsAdvice: boolean;
  adviceText: string | null;
  category: AgentAdviceContext['category'] | null;
  confidence: number;
  matchedPattern: string | null;
}

/**
 * Detect if a response contains advice.
 */
export function detectAdvice(responseText: string): AdviceDetectionResult {
  // Check anti-patterns first
  for (const antiPattern of ANTI_PATTERNS) {
    if (antiPattern.test(responseText)) {
      return {
        containsAdvice: false,
        adviceText: null,
        category: null,
        confidence: 0,
        matchedPattern: null,
      };
    }
  }

  // Check for advice patterns
  for (const { pattern, category, strength } of ADVICE_PATTERNS) {
    const match = responseText.match(pattern);
    if (match) {
      // Extract the sentence containing the advice
      const adviceText = extractAdviceSentence(responseText, match.index || 0);

      return {
        containsAdvice: true,
        adviceText,
        category,
        confidence: strength,
        matchedPattern: pattern.source,
      };
    }
  }

  return {
    containsAdvice: false,
    adviceText: null,
    category: null,
    confidence: 0,
    matchedPattern: null,
  };
}

/**
 * Extract the sentence containing the advice.
 */
function extractAdviceSentence(text: string, matchIndex: number): string {
  // Find sentence boundaries
  const beforeMatch = text.slice(0, matchIndex);
  const afterMatch = text.slice(matchIndex);

  // Find start of sentence
  const lastSentenceEnd = Math.max(
    beforeMatch.lastIndexOf('.'),
    beforeMatch.lastIndexOf('!'),
    beforeMatch.lastIndexOf('?'),
    beforeMatch.lastIndexOf('\n')
  );
  const sentenceStart = lastSentenceEnd >= 0 ? lastSentenceEnd + 1 : 0;

  // Find end of sentence
  const nextSentenceEnd = afterMatch.search(/[.!?\n]/);
  const sentenceEnd = nextSentenceEnd >= 0 ? matchIndex + nextSentenceEnd + 1 : text.length;

  return text.slice(sentenceStart, sentenceEnd).trim();
}

// ============================================================================
// EXPORTS
// ============================================================================

export type { AdviceDetectionResult };
