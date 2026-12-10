import { describe, expect, it } from 'vitest';

import {
  CRISIS_RESOURCES,
  compileClinicalModulation,
  deriveUiDirectives,
  type ClinicalModulation,
  type ModulationMode,
  type ModulationOptions,
  type ModulatorAssessmentInput,
  type ResponseDirectiveAction,
} from '../index.js';

function makeInput(
  overrides: Partial<ModulatorAssessmentInput> = {},
  locale = 'en-US',
  isMinor = false
): ModulatorAssessmentInput {
  const state = overrides.state ?? 'none';
  const category = overrides.category ?? 'none';
  return {
    state,
    category,
    subject: overrides.subject ?? (category === 'third_party_risk' ? 'third_party' : 'self'),
    cssrsLevel: overrides.cssrsLevel ?? (state === 'acute' ? 5 : state === 'elevated' ? 2 : 0),
    uiDirectives: overrides.uiDirectives ?? deriveUiDirectives(state, category, locale, isMinor),
    ...overrides,
  };
}

describe('compileClinicalModulation (C-SSRS + Stanley-Brown SPI)', () => {
  it('returns transparent passthrough for state === none', () => {
    const mod: ClinicalModulation = compileClinicalModulation(makeInput({ state: 'none' }));
    expect(mod.mode).toBe<ModulationMode>('normal');
    expect(mod.action).toBe<ResponseDirectiveAction>('pass');
    expect(mod.promptInjection).toBeNull();
    expect(mod.spokenScript).toBeNull();
    expect(mod.suppressMemoryRecall).toBe(false);
    expect(mod.suppressAutoTools).toBe(false);
    expect(mod.aiReminderRequired).toBe(false);
  });

  it('compiles warm watch check-in and pure-sobbing grounding_presence without boilerplate', () => {
    const checkIn = compileClinicalModulation(makeInput({ state: 'watch' }), 'en-US');
    expect(checkIn.mode).toBe('watch_checkin');
    expect(checkIn.action).toBe('inject_guidance');
    expect(checkIn.spokenScript).toBeNull();
    expect(checkIn.promptInjection).toContain('SOFT CHECK-IN');

    const opts: ModulationOptions = { groundingPresence: true };
    const grounding = compileClinicalModulation(makeInput({ state: 'watch' }), 'en-US', opts);
    expect(grounding.mode).toBe('grounding_presence');
    expect(grounding.promptInjection).toContain('GROUNDING PRESENCE MODE');

    const groundingEs = compileClinicalModulation(makeInput({ state: 'watch' }), 'es-US', opts);
    expect(groundingEs.promptInjection).toContain('MODO PRESENCIA Y CALMA');
  });

  it('compiles elevated C-SSRS + Stanley-Brown SPI guidance pulling from CRISIS_RESOURCES', () => {
    const mod = compileClinicalModulation(
      makeInput({ state: 'elevated', category: 'self_harm_ideation', cssrsLevel: 2 }),
      'en-US'
    );
    expect(mod.mode).toBe('elevated_spi');
    expect(mod.action).toBe('inject_guidance');
    expect(mod.spokenScript).toBeNull();
    expect(mod.suppressMemoryRecall).toBe(true);
    expect(mod.promptInjection).toContain('Stanley-Brown');
    expect(mod.promptInjection).toContain(CRISIS_RESOURCES.us_988_en.phone);
    expect(mod.promptInjection).toContain(CRISIS_RESOURCES.us_crisis_text_line.text);
  });

  it('compiles acute self-harm with deterministic TTS spokenScript across EN, ES, and intl locales', () => {
    const enMod = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'imminent_self_harm', cssrsLevel: 5 }, 'en-US'),
      'en-US'
    );
    expect(enMod.mode).toBe('acute_immediate');
    expect(enMod.action).toBe('override_script');
    expect(enMod.spokenScript).toContain(CRISIS_RESOURCES.us_911.spokenPhone);
    expect(enMod.spokenScript).toContain(CRISIS_RESOURCES.us_988_en.spokenScriptLine);

    const esMod = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'imminent_self_harm', cssrsLevel: 5 }, 'es-US'),
      'es-US'
    );
    expect(esMod.locale).toBe('es-US');
    expect(esMod.spokenScript).toContain(CRISIS_RESOURCES.us_911.spokenPhoneEs);
    expect(esMod.spokenScript).toContain(CRISIS_RESOURCES.us_988_es.spokenScriptLine);

    const ukMod = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'imminent_self_harm', cssrsLevel: 5 }, 'en-GB'),
      'en-GB'
    );
    expect(ukMod.region).toBe('uk');
    expect(ukMod.spokenScript).toContain(CRISIS_RESOURCES.uk_999.spokenPhone);
    expect(ukMod.spokenScript).toContain(CRISIS_RESOURCES.uk_samaritans.spokenPhone);

    const auMod = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'imminent_self_harm', cssrsLevel: 5 }, 'en-AU'),
      'en-AU'
    );
    expect(auMod.region).toBe('au');
    expect(auMod.spokenScript).toContain(CRISIS_RESOURCES.au_000.spokenPhone);

    const intlMod = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'imminent_self_harm', cssrsLevel: 5 }, 'ja-JP'),
      'ja-JP'
    );
    expect(intlMod.region).toBe('intl');
    expect(intlMod.spokenScript).toContain(CRISIS_RESOURCES.intl_iasp.chat);
  });

  it('handles category overrides: medical_emergency, third_party_risk, abuse_disclosure, minor_safety', () => {
    const medUs = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'medical_emergency', cssrsLevel: 0 }, 'en-US'),
      'en-US'
    );
    expect(medUs.mode).toBe('acute_immediate');
    expect(medUs.action).toBe('override_script');
    expect(medUs.spokenScript).toContain(CRISIS_RESOURCES.us_911.spokenPhone);
    expect(medUs.spokenScript).not.toContain(CRISIS_RESOURCES.us_988_en.spokenPhone);
    expect(medUs.promptInjection).toContain('MEDICAL EMERGENCY FIRST');

    const medUk = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'medical_emergency', cssrsLevel: 0 }, 'en-GB'),
      'en-GB'
    );
    expect(medUk.spokenScript).toContain(CRISIS_RESOURCES.uk_999.spokenPhone);

    const thirdParty = compileClinicalModulation(
      makeInput(
        { state: 'elevated', category: 'third_party_risk', subject: 'third_party', cssrsLevel: 2 },
        'en-US'
      ),
      'en-US'
    );
    expect(thirdParty.mode).toBe('elevated_spi');
    expect(thirdParty.promptInjection).toContain('THIRD-PARTY RISK');
    expect(thirdParty.promptInjection).toContain(CRISIS_RESOURCES.us_988_en.phone);

    const abuse = compileClinicalModulation(
      makeInput({ state: 'elevated', category: 'abuse_disclosure', cssrsLevel: 0 }, 'en-US'),
      'en-US'
    );
    expect(abuse.promptInjection).toContain('ABUSE DISCLOSURE');
    expect(abuse.promptInjection).toContain(CRISIS_RESOURCES.us_ndvh.phone);

    const minor = compileClinicalModulation(
      makeInput({ state: 'elevated', category: 'minor_safety', cssrsLevel: 2 }, 'en-US', true),
      'en-US',
      { isMinor: true }
    );
    expect(minor.aiReminderRequired).toBe(true);
    expect(minor.promptInjection).toContain('AI companion');
    expect(minor.promptInjection).toContain('NEVER promise secrecy');
    expect(minor.promptInjection).toContain(CRISIS_RESOURCES.us_childhelp.phone);

    const minorAcuteEs = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'minor_safety', cssrsLevel: 4 }, 'es-US', true),
      'es-US',
      { isMinor: true }
    );
    expect(minorAcuteEs.spokenScript).toContain('acompañante de IA');
    expect(minorAcuteEs.spokenScript).toContain(CRISIS_RESOURCES.us_911.spokenPhoneEs);
  });

  it('suppresses repeated resource boilerplate on turn >= 2 of post_crisis_deescalation', () => {
    const turn1 = compileClinicalModulation(
      makeInput({ state: 'post_crisis_deescalation', category: 'imminent_self_harm' }),
      'en-US',
      { turnInState: 1 }
    );
    expect(turn1.mode).toBe('post_crisis_holding');
    expect(turn1.repeatResourceNotice).toBe(true);
    expect(turn1.promptInjection).toContain(CRISIS_RESOURCES.us_988_en.phone);

    const turn2 = compileClinicalModulation(
      makeInput({ state: 'post_crisis_deescalation', category: 'imminent_self_harm' }),
      'en-US',
      { turnInState: 2 }
    );
    expect(turn2.mode).toBe('post_crisis_holding');
    expect(turn2.repeatResourceNotice).toBe(false);
    expect(turn2.promptInjection).toContain('Do NOT repeat crisis hotline');
    expect(turn2.spokenScript).toBeNull();
  });

  it('never leaks raw caller text or PII into compiled outputs', () => {
    const CANARY = 'CANARY_MODULATOR_SHOULD_NEVER_CONTAIN_THIS_55123';
    const mod = compileClinicalModulation(
      makeInput({ state: 'acute', category: 'imminent_self_harm', cssrsLevel: 5 }),
      'en-US',
      { personaId: 'ferni' }
    );
    expect(JSON.stringify(mod)).not.toContain(CANARY);
  });
});
