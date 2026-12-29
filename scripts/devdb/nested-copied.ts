/**
 * The subcollections copied from under a copied store other than bogle_users/{uid} and
 * users/{uid} (entity_store/{uid}, knowledge_graph/{uid}, a field-keyed store's documents,
 * and anything below them): an ALLOWLIST, like COPIED_SUBCOLLECTIONS, so a new name stays
 * in prod until someone classifies it. copy-user.test.ts reads the code's writers under the
 * copied stores and fails on a name in neither this list nor the exclusions.
 */
export const NESTED_COPIED_SUBCOLLECTIONS: ReadonlySet<string> = new Set(
  `
  archived_entities badges consolidation_log conversationFeedback conversation_sessions
  corrections entities entries facts gifts history insights mentions predictions
  predictiveInsightFeedback relationships ritual_streaks surfacing_history threads
`
    .trim()
    .split(/\s+/)
);
