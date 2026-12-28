/**
 * Structural helper for entity indexing policy definitions.
 *
 * Preserves literal `entityType` types so `entity-policies.ts` validates every
 * entry against `EntityIndexingPolicy` without domain policy tables depending
 * on L1 data-layer types.
 *
 * @module services/memory/persistence/policy-rule
 */

export interface EntityPolicyEntry<TEntityType extends string = string> {
  entityType: TEntityType;
  priority: 'always' | 'active_only' | 'important_only' | 'never';
  conditions?: {
    activeOnly?: boolean;
    importantOnly?: boolean;
    maxPerUser?: number;
    minValue?: number;
  };
  contentFields: string[];
  ttlDays: number;
}

export function definePolicies<const T extends string>(
  entries: Array<EntityPolicyEntry<T>>
): Array<EntityPolicyEntry<T>> {
  return entries;
}
