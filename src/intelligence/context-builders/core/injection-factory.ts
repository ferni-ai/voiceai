/**
 * Context injection factory leaf module.
 * Extracted from intelligence/context-builders/index.ts to eliminate the
 * conversation-humanizing <-> context-builders/index static import cycle.
 *
 * @module intelligence/context-builders/core/injection-factory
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
