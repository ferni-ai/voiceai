/**
 * Injection creation helper (`L3:understanding`).
 * Extracted from context-builders/index.ts to break circular imports.
 */

import type { ContextInjection, ContextPriority } from './types.js';

let counter = 0;

export function createInjection(
  source: string,
  content: string,
  priority: ContextPriority,
  options?: { category?: string; confidence?: number }
): ContextInjection {
  return {
    id: `${source}_${++counter}`,
    source,
    content,
    priority,
    category: options?.category,
    confidence: options?.confidence ?? 1.0,
  };
}
