/**
 * The superhuman services that depend on Firestore, as /health/superhuman and
 * scripts/diagnose-user-data.ts report them. Moved here from the
 * services/superhuman/firestore-utils shim so the shim can go (#4901).
 *
 * @module @ferni/api/health/superhuman-services
 */

export const SUPERHUMAN_SERVICES = [
  'anticipatory-planning',
  'calendar-prep-coaching',
  'capacity-guardian',
  'celebration-balance',
  'commitment-keeper',
  'conflict-resolution-memory',
  'dream-keeper',
  'life-narrative',
  'milestone-tracker',
  'planning-coordination',
  'predictive-coaching',
  'relationship-network',
  'seasonal-awareness',
  'values-alignment',
  'relationship-milestones',
  'emotional-first-aid',
  'relationship-network-graph',
  'social-graph',
  'cross-persona-insights',
] as const;
