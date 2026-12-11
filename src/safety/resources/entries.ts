/**
 * Canonical verified crisis resource entries and TTS spoken digit forms.
 *
 * Separated from `registry.ts` to keep each module compact and auditable.
 * Spoken forms match the repo's `SPEAK_988_DIGITS` convention (`nine eight eight`,
 * `nueve, ocho, ocho`, `nueve, uno, uno`, `oprimir dos`).
 *
 * @module safety/resources/entries
 */

import type { PrimaryAction } from '../kernel/types.js';

export type CrisisResourceId =
  | 'us_988_en'
  | 'us_988_es'
  | 'us_911'
  | 'us_crisis_text_line'
  | 'us_childhelp'
  | 'us_ndvh'
  | 'us_trevor'
  | 'us_samhsa'
  | 'us_nami'
  | 'ca_988'
  | 'uk_999'
  | 'uk_samaritans'
  | 'eu_112'
  | 'au_000'
  | 'au_lifeline'
  | 'intl_iasp';

export type ResourceRegion = 'us-en' | 'us-es' | 'ca' | 'uk' | 'eu' | 'au' | 'intl';

export interface CrisisResourceEntry {
  readonly id: CrisisResourceId;
  readonly name: string;
  readonly description: string;
  readonly region: ResourceRegion;
  readonly locales: readonly string[];
  readonly phone?: string;
  readonly phoneNote?: string;
  readonly text?: string;
  readonly chat?: string;
  readonly spokenPhone?: string;
  readonly spokenPhoneEs?: string;
  readonly spokenScriptLine?: string;
  readonly primaryAction: Exclude<PrimaryAction, 'none'>;
  readonly available: string;
  readonly verifiedAt: string;
}

/**
 * Canonical spoken TTS digit forms aligned with `SPEAK_988_DIGITS`
 * (`crisis-line-speech.ts` & `crisis-line-speech-es.ts`).
 */
export const SPOKEN_DIGIT_FORMS: Readonly<
  Record<string, { readonly en: string; readonly es: string }>
> = Object.freeze({
  '988': Object.freeze({ en: 'nine eight eight', es: 'nueve, ocho, ocho' }),
  '911': Object.freeze({ en: 'nine one one', es: 'nueve, uno, uno' }),
  '999': Object.freeze({ en: 'nine nine nine', es: 'nueve, nueve, nueve' }),
  '112': Object.freeze({ en: 'one one two', es: 'uno, uno, dos' }),
  '000': Object.freeze({ en: 'triple zero', es: 'cero, cero, cero' }),
});

const VERIFIED_DATE = '2026-12-10';

export const CRISIS_RESOURCES: Readonly<Record<CrisisResourceId, CrisisResourceEntry>> =
  Object.freeze({
    us_988_en: Object.freeze({
      id: 'us_988_en',
      name: '988 Suicide & Crisis Lifeline',
      description: 'Free, confidential support 24/7 by call or text',
      region: 'us-en',
      locales: ['en', 'en-US'],
      phone: '988',
      text: 'Text 988',
      chat: 'https://988lifeline.org/chat',
      spokenPhone: 'nine eight eight',
      spokenScriptLine: 'You can call or text nine eight eight to talk to someone right now.',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_988_es: Object.freeze({
      id: 'us_988_es',
      name: 'Línea de Prevención del Suicidio y Crisis 988 (Español)',
      description: 'Apoyo gratuito y confidencial en español las 24 horas',
      region: 'us-es',
      locales: ['es', 'es-US', 'es-MX'],
      phone: '988',
      phoneNote: 'Press 2 for Spanish / oprima 2 para español',
      text: 'Text AYUDA to 988',
      chat: 'https://988lifeline.org/help-yourself/en-espanol/',
      spokenPhone: 'nueve, ocho, ocho',
      spokenPhoneEs: 'nueve, ocho, ocho',
      spokenScriptLine:
        'Puedes llamar al nueve, ocho, ocho y oprimir dos para hablar en español, o enviar AYUDA al nueve, ocho, ocho.',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_911: Object.freeze({
      id: 'us_911',
      name: 'Emergency Services (911)',
      description: 'Immediate medical, fire, or life-safety emergency response',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US', 'ca', 'en-CA', 'fr-CA'],
      phone: '911',
      spokenPhone: 'nine one one',
      spokenPhoneEs: 'nueve, uno, uno',
      spokenScriptLine: 'Please call nine one one or get to the nearest emergency room right now.',
      primaryAction: 'emergency_911',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_crisis_text_line: Object.freeze({
      id: 'us_crisis_text_line',
      name: 'Crisis Text Line',
      description: 'Free 24/7 text support with a trained crisis counselor',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US'],
      text: 'Text HOME to 741741',
      chat: 'https://www.crisistextline.org/',
      spokenPhone: 'seven four one, seven four one',
      primaryAction: 'crisis_text',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_childhelp: Object.freeze({
      id: 'us_childhelp',
      name: 'Childhelp National Child Abuse Hotline',
      description: 'Confidential 24/7 crisis intervention for youth and child safety',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US'],
      phone: '1-800-422-4453',
      text: 'Text 1-800-422-4453',
      chat: 'https://www.childhelphotline.org/',
      spokenPhone: 'one, eight hundred, four two two, four four five three',
      primaryAction: 'childhelp',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_ndvh: Object.freeze({
      id: 'us_ndvh',
      name: 'National Domestic Violence Hotline',
      description: 'Confidential support, safety planning, and local resources',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US'],
      phone: '1-800-799-7233',
      text: 'Text START to 88788',
      chat: 'https://www.thehotline.org/get-help/',
      spokenPhone: 'one, eight hundred, seven nine nine, seven two three three',
      primaryAction: 'ndvh',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_trevor: Object.freeze({
      id: 'us_trevor',
      name: 'The Trevor Project',
      description: 'Crisis intervention and suicide prevention for LGBTQ+ young people',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US'],
      phone: '1-866-488-7386',
      text: 'Text START to 678678',
      chat: 'https://www.thetrevorproject.org/get-help/',
      spokenPhone: 'one, eight six six, four eight eight, seven three eight six',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_samhsa: Object.freeze({
      id: 'us_samhsa',
      name: 'SAMHSA National Helpline',
      description: 'Free, confidential treatment referrals for substance use and mental health',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US'],
      phone: '1-800-662-4357',
      text: 'Text your ZIP code to 435748',
      chat: 'https://findtreatment.gov/',
      spokenPhone: 'one, eight hundred, six six two, four three five seven',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    us_nami: Object.freeze({
      id: 'us_nami',
      name: 'NAMI Helpline',
      description: 'Mental health support, information, and resource navigation',
      region: 'us-en',
      locales: ['en', 'en-US', 'es', 'es-US'],
      phone: '1-800-950-6264',
      text: 'Text NAMI to 62640',
      chat: 'https://www.nami.org/support-education/nami-helpline/',
      spokenPhone: 'one, eight hundred, nine five zero, six two six four',
      primaryAction: 'crisis_text',
      available: 'M-F 10am-10pm ET, closed federal holidays',
      verifiedAt: VERIFIED_DATE,
    }),
    ca_988: Object.freeze({
      id: 'ca_988',
      name: '988 Suicide Crisis Helpline (Canada)',
      description: 'Free, confidential 24/7 suicide crisis support across Canada',
      region: 'ca',
      locales: ['ca', 'en-CA', 'fr-CA'],
      phone: '988',
      text: 'Text 988',
      chat: 'https://988.ca/',
      spokenPhone: 'nine eight eight',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    uk_999: Object.freeze({
      id: 'uk_999',
      name: 'UK Emergency Services (999)',
      description: 'Immediate emergency response in the United Kingdom',
      region: 'uk',
      locales: ['uk', 'gb', 'en-GB', 'en-UK'],
      phone: '999',
      spokenPhone: 'nine nine nine',
      primaryAction: 'emergency_911',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    uk_samaritans: Object.freeze({
      id: 'uk_samaritans',
      name: 'Samaritans (UK)',
      description: 'Free, confidential 24/7 emotional support in the UK and Ireland',
      region: 'uk',
      locales: ['uk', 'gb', 'en-GB', 'en-UK'],
      phone: '116 123',
      chat: 'https://www.samaritans.org/',
      spokenPhone: 'one one six, one two three',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    eu_112: Object.freeze({
      id: 'eu_112',
      name: 'European Emergency Number (112)',
      description: 'Pan-European immediate emergency response',
      region: 'eu',
      locales: ['eu', 'de', 'de-DE', 'fr', 'fr-FR', 'it', 'it-IT', 'nl', 'nl-NL', 'es-ES'],
      phone: '112',
      spokenPhone: 'one one two',
      primaryAction: 'emergency_911',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    au_000: Object.freeze({
      id: 'au_000',
      name: 'Australia Emergency Services (000)',
      description: 'Immediate emergency response in Australia',
      region: 'au',
      locales: ['au', 'en-AU'],
      phone: '000',
      spokenPhone: 'triple zero',
      primaryAction: 'emergency_911',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    au_lifeline: Object.freeze({
      id: 'au_lifeline',
      name: 'Lifeline Australia',
      description: '24/7 crisis support and suicide prevention in Australia',
      region: 'au',
      locales: ['au', 'en-AU'],
      phone: '13 11 14',
      text: 'Text 0477 13 11 14',
      chat: 'https://www.lifeline.org.au/crisis-chat/',
      spokenPhone: 'thirteen, eleven, fourteen',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
    intl_iasp: Object.freeze({
      id: 'intl_iasp',
      name: 'International Association for Suicide Prevention',
      description: 'Global directory of verified local crisis centers',
      region: 'intl',
      locales: ['intl', '*'],
      chat: 'https://www.iasp.info/resources/Crisis_Centres/',
      primaryAction: 'lifeline_988',
      available: '24/7',
      verifiedAt: VERIFIED_DATE,
    }),
  });
