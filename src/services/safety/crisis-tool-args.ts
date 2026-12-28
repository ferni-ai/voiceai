/**
 * Crisis Tool Argument Normalization
 *
 * Canonical enum sets, aliases, and argument normalizers for routed crisis
 * domain tools (`provideCrisisResources`, `createSafetyPlan`,
 * `guideGroundingExercise`, `deEscalateAnxiety`, `findSafeResources`).
 * Lives in `src/services/safety/` so crisis vocabulary is centralized in the
 * safety kernel rather than duplicated in semantic-router bridges.
 *
 * @module services/safety/crisis-tool-args
 */

const enumSet = (csv: string): ReadonlySet<string> => new Set(csv.split(','));

const CRISIS_TYPES = enumSet(
  'suicide-self-harm,mental-health,domestic-violence,sexual-assault,substance-abuse,child-abuse,financial-crisis,general-distress,veteran-crisis,lgbtq-crisis'
);
const CRISIS_TYPE_ALIASES: Readonly<Record<string, string>> = {
  'suicidal-thoughts': 'suicide-self-harm',
  'self-harm': 'suicide-self-harm',
  'substance-crisis': 'substance-abuse',
  'general-crisis': 'general-distress',
};
const CRISIS_URGENCIES = enumSet('immediate,soon,ongoing');
const SAFETY_PLAN_CONTEXTS = enumSet('mental-health,domestic-safety,self-harm-prevention,general');
const SAFETY_PLAN_STEPS = enumSet(
  'overview,warning-signs,coping-strategies,support-people,professional-contacts,safe-environment'
);
const GROUNDING_TECHNIQUES = enumSet(
  '5-4-3-2-1,breathing-4-7-8,box-breathing,body-scan,safe-place'
);
const GROUNDING_INTENSITIES = enumSet('mild,moderate,severe');
const ANXIETY_SYMPTOMS = enumSet(
  'racing-heart,difficulty-breathing,feeling-unreal,fear-of-dying,cant-think,shaking,chest-tightness,feeling-trapped'
);
const ANXIETY_DURATIONS = enumSet('just-started,ongoing,recurring');
const SAFE_RESOURCE_NEEDS = enumSet(
  'shelter,food,domestic-violence-shelter,mental-health-services,addiction-treatment,general'
);
const SAFE_RESOURCE_URGENCIES = enumSet('immediate,soon,planning');

function normalizeCrisisType(raw: unknown): string {
  if (typeof raw !== 'string') return 'general-distress';
  const key = raw.trim().toLowerCase();
  return CRISIS_TYPES.has(key) ? key : (CRISIS_TYPE_ALIASES[key] ?? 'general-distress');
}

function normalizeCrisisUrgency(raw: unknown): string {
  if (typeof raw !== 'string') return 'immediate';
  const key = raw.trim().toLowerCase();
  if (CRISIS_URGENCIES.has(key)) return key;
  return key === 'moderate' ? 'soon' : 'immediate';
}

function normalizeSafeResourceNeed(raw: unknown): string {
  if (typeof raw !== 'string') return 'mental-health-services';
  const key = raw.trim().toLowerCase();
  if (SAFE_RESOURCE_NEEDS.has(key)) return key;
  if (key.includes('shelter') || key.includes('housing')) return 'shelter';
  if (key.includes('food')) return 'food';
  if (key.includes('domestic') || key.includes('dv') || key.includes('abuse')) {
    return 'domestic-violence-shelter';
  }
  if (key.includes('addict') || key.includes('substance') || key.includes('alcohol')) {
    return 'addiction-treatment';
  }
  return 'mental-health-services';
}

function pickEnum(raw: unknown, allowed: ReadonlySet<string>, fallback: string): string {
  return typeof raw === 'string' && allowed.has(raw) ? raw : fallback;
}

/** Normalize arguments for `provideCrisisResources`. */
export function normalizeCrisisResourceArgs(
  args: Record<string, unknown>
): Record<string, unknown> {
  return {
    crisisType: normalizeCrisisType(args.crisisType ?? args.type ?? args.situation),
    urgency: normalizeCrisisUrgency(args.urgency ?? args.urgencyLevel),
  };
}

/** Normalize arguments for `createSafetyPlan`. */
export function normalizeSafetyPlanArgs(args: Record<string, unknown>): Record<string, unknown> {
  return {
    context: pickEnum(args.context, SAFETY_PLAN_CONTEXTS, 'general'),
    step: pickEnum(args.step, SAFETY_PLAN_STEPS, 'overview'),
  };
}

/** Normalize arguments for `guideGroundingExercise`. */
export function normalizeGroundingArgs(args: Record<string, unknown>): Record<string, unknown> {
  return {
    technique: pickEnum(args.technique, GROUNDING_TECHNIQUES, '5-4-3-2-1'),
    intensity: pickEnum(args.intensity, GROUNDING_INTENSITIES, 'moderate'),
  };
}

/** Normalize arguments for `deEscalateAnxiety`. */
export function normalizeDeEscalateAnxietyArgs(
  args: Record<string, unknown>
): Record<string, unknown> {
  const symptoms = Array.isArray(args.symptoms)
    ? args.symptoms.filter((s): s is string => typeof s === 'string' && ANXIETY_SYMPTOMS.has(s))
    : undefined;
  const duration =
    typeof args.duration === 'string' && ANXIETY_DURATIONS.has(args.duration)
      ? args.duration
      : undefined;
  return {
    ...(symptoms && symptoms.length > 0 ? { symptoms } : {}),
    ...(duration ? { duration } : {}),
  };
}

/** Normalize arguments for `findSafeResources`. */
export function normalizeSafeResourceArgs(args: Record<string, unknown>): Record<string, unknown> {
  return {
    needType: normalizeSafeResourceNeed(args.needType ?? args.need),
    urgency: pickEnum(args.urgency, SAFE_RESOURCE_URGENCIES, 'soon'),
  };
}
