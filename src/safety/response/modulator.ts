/**
 * Unified C-SSRS + Stanley-Brown SPI Clinical Response Modulator
 * (`src/safety/response/modulator.ts`).
 *
 * Compiles deterministic, graduated response guidance and immediate spoken TTS
 * scripts from a `CrisisAssessment` across all 5 FSM states (`none`, `watch`,
 * `elevated`, `acute`, `post_crisis_deescalation`) and category overrides
 * (`third_party_risk`, `medical_emergency`, `abuse_disclosure`, `minor_safety`)
 * across EN, ES, and international locales.
 *
 * Reads ALL hotline numbers, spoken TTS digit forms, and crisis resources
 * strictly from `src/safety/resources/registry.ts` (zero hardcoded literals).
 *
 * @module safety/response/modulator
 */

import type { CrisisAssessment, CrisisCategory, CrisisState } from '../kernel/types.js';
import {
  selectResourcesFor,
  type ResourceRegion,
  type ResourceSelection,
} from '../resources/registry.js';
import {
  buildAcuteScript,
  buildElevatedInjection,
  buildPostCrisisInjection,
  buildWatchInjection,
} from './modulator-copy.js';

export type ModulationMode =
  | 'normal'
  | 'watch_checkin'
  | 'grounding_presence'
  | 'elevated_spi'
  | 'acute_immediate'
  | 'post_crisis_holding';

export type ResponseDirectiveAction = 'pass' | 'inject_guidance' | 'override_script';

export interface ModulationOptions {
  readonly personaId?: string;
  readonly isMinor?: boolean;
  readonly turnInState?: number;
  readonly groundingPresence?: boolean;
}

export interface ClinicalModulation {
  readonly state: CrisisState;
  readonly category: CrisisCategory;
  readonly mode: ModulationMode;
  readonly action: ResponseDirectiveAction;
  readonly locale: string;
  readonly region: ResourceRegion;
  readonly promptInjection: string | null;
  readonly spokenScript: string | null;
  readonly resources: ResourceSelection;
  readonly suppressMemoryRecall: boolean;
  readonly suppressAutoTools: boolean;
  readonly suppressPlayfulTone: boolean;
  readonly repeatResourceNotice: boolean;
  readonly aiReminderRequired: boolean;
}

export type ModulatorAssessmentInput = Pick<
  CrisisAssessment,
  'state' | 'category' | 'subject' | 'cssrsLevel' | 'uiDirectives'
>;

const isSpanishLocale = (locale: string): boolean => /^es(?:-|$)/i.test(locale.trim());

function resolveEffectiveCategory(state: CrisisState, category: CrisisCategory): CrisisCategory {
  if (category !== 'none') return category;
  if (state === 'acute') return 'imminent_self_harm';
  if (state === 'elevated') return 'self_harm_ideation';
  return 'none';
}

interface CompiledStateFields {
  readonly state: CrisisState;
  readonly category: CrisisCategory;
  readonly mode: ModulationMode;
  readonly action: ResponseDirectiveAction;
  readonly promptInjection: string | null;
  readonly spokenScript: string | null;
  readonly suppressMemoryRecall: boolean;
  readonly suppressAutoTools: boolean;
  readonly suppressPlayfulTone: boolean;
  readonly repeatResourceNotice: boolean;
  readonly aiReminderRequired: boolean;
}

const NONE_FLAGS = {
  mode: 'normal' as const,
  action: 'pass' as const,
  promptInjection: null,
  spokenScript: null,
  suppressMemoryRecall: false,
  suppressAutoTools: false,
  suppressPlayfulTone: false,
  repeatResourceNotice: false,
  aiReminderRequired: false,
};

function compileStateFields(
  state: CrisisState,
  category: CrisisCategory,
  resources: ResourceSelection,
  ctx: {
    readonly isEs: boolean;
    readonly isMinor: boolean;
    readonly turnInState: number;
    readonly grounding: boolean;
  }
): CompiledStateFields {
  const highRiskFlags = {
    suppressMemoryRecall: true,
    suppressAutoTools: true,
    suppressPlayfulTone: true,
    aiReminderRequired: ctx.isMinor,
  };
  if (state === 'none') return { state, category, ...NONE_FLAGS };
  if (state === 'watch') {
    return {
      state,
      category,
      mode: ctx.grounding ? 'grounding_presence' : 'watch_checkin',
      action: 'inject_guidance',
      promptInjection: buildWatchInjection(ctx.isEs, ctx.grounding, ctx.isMinor),
      spokenScript: null,
      suppressMemoryRecall: false,
      suppressAutoTools: true,
      suppressPlayfulTone: true,
      repeatResourceNotice: false,
      aiReminderRequired: ctx.isMinor,
    };
  }
  if (state === 'elevated') {
    return {
      ...highRiskFlags,
      state,
      category,
      mode: 'elevated_spi',
      action: 'inject_guidance',
      promptInjection: buildElevatedInjection(category, resources, ctx.isEs, ctx.isMinor),
      spokenScript: null,
      repeatResourceNotice: true,
    };
  }
  if (state === 'acute') {
    const acute = buildAcuteScript(category, resources, ctx.isEs, ctx.isMinor);
    return {
      ...highRiskFlags,
      state,
      category,
      mode: 'acute_immediate',
      action: 'override_script',
      promptInjection: acute.promptInjection,
      spokenScript: acute.spokenScript,
      repeatResourceNotice: true,
    };
  }
  const post = buildPostCrisisInjection(resources, ctx.isEs, ctx.turnInState, ctx.isMinor);
  return {
    ...highRiskFlags,
    state,
    category,
    mode: 'post_crisis_holding',
    action: 'inject_guidance',
    promptInjection: post.promptInjection,
    spokenScript: null,
    repeatResourceNotice: post.repeatResourceNotice,
  };
}

/**
 * Compile unified clinical response modulation (prompt injection + optional
 * deterministic spoken script + verified resource selection) for a turn.
 */
export function compileClinicalModulation(
  assessment: ModulatorAssessmentInput,
  locale?: string,
  options?: ModulationOptions
): ClinicalModulation {
  const effectiveLocale = locale ?? assessment.uiDirectives.locale ?? 'en-US';
  const isMinor = options?.isMinor === true || assessment.category === 'minor_safety';
  const category = resolveEffectiveCategory(assessment.state, assessment.category);
  const resources = selectResourcesFor({ category, locale: effectiveLocale, isMinor });
  const fields = compileStateFields(assessment.state, category, resources, {
    isEs: isSpanishLocale(effectiveLocale),
    isMinor,
    turnInState: Math.max(1, Math.floor(options?.turnInState ?? 1)),
    grounding: options?.groundingPresence === true,
  });

  return Object.freeze({
    locale: effectiveLocale,
    region: resources.region,
    resources,
    ...fields,
  });
}
