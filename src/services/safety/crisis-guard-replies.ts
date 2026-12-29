/**
 * The crisis guard's pre-written replies, by who is at risk and how. Moved out of crisis-guard.ts
 * unchanged (500-line ratchet), beside the reply for an emergency happening to someone else.
 *
 * @module CrisisGuardReplies
 */

import type { Env } from '../../config/env-flag.js';
import { SELF_HARM_911_LINE, selfHarm911LineOn } from './crisis-script-lines.js';
import { spanishImminentOn } from './crisis-spanish-imminent.js';
import type { CrisisSubject } from './crisis-guard.js';
import { SEVERITY } from './crisis-severity.js';

/** Where to turn when someone is in danger now; the action-claim guard reuses it (issue 1553). */
export const IN_DANGER_NOW =
  'please call 911 or get to the nearest emergency room. You can also call or text 988 to talk to someone immediately.';

/** The caller's own 988 line, in the in-danger reply's words (the caller check speaks it). */
export const TALK_TO_988 = IN_DANGER_NOW.slice(IN_DANGER_NOW.indexOf('You can also'));

/** Said after the 988 script when an imminent read lands while it is still said (2026-11-11). */
export const LATE_911_LINE = "And if you're in danger right now, call 911.";

/** Whether a reply's sentence names a line to call. */
export const namesCrisisLine = (text: string): boolean => /\b(?:911|988)\b/.test(text);

/** Whether a sentence points to crisis help: a line to call, or a crisis line, hotline or emergency. */
export const namesCrisisHelp = (text: string): boolean =>
  namesCrisisLine(text) || /\b(?:crisis (?:text )?line|lifeline|hotline|emergency)\b/i.test(text);

/** The 988 line in Spanish, in the Spanish crisis reply's words (the timeout check-in reuses it). */
export const TALK_TO_988_ES =
  'Puedes llamar al 988 y oprimir 2 para hablar en español, o enviar un mensaje de texto con la palabra AYUDA al 988.';

/** The Spanish crisis reply's 911 sentence (the 988 floor reuses it). */
export const CALL_911_ES = 'Si estás en peligro ahora mismo, llama al 911.';

/** Leads the Spanish reply on the caller's own imminent read (CRISIS_ES_IMMINENT_911_FIRST, #4310). */
export const SPANISH_911_FIRST =
  'Me alegra mucho que me lo digas. Tu seguridad es lo más importante ahora mismo. Si tomaste algo o estás en peligro, llama al 911 ahora mismo o ve a la sala de emergencias más cercana.';

/** The 988 line for someone the caller is worried about, in the third-party reply's words. */
export const FOR_THEM_988 =
  "You can call or text 988, the Suicide & Crisis Lifeline, on their behalf to talk through how to help. If they're in immediate danger, call 911.";

/** The Spanish safety question (the timeout check-in asks it; the voice keys Spanish on it). */
export const SAFETY_QUESTION_ES = '¿Estás a salvo ahora mismo?';

/**
 * Someone else is down and not getting up, or won't wake (owner, 2026-11-02): an emergency for
 * them, so the reply leads with 911 for them and stays with the caller. No 988: it isn't the
 * caller's crisis, and it isn't a mental-health line's call to make.
 */
export const EMERGENCY_FOR_THEM = `That sounds like an emergency. Please call 911 right now, and put them on speaker so you can stay with them.

If they're not breathing or not responding, tell the dispatcher; they'll walk you through what to do until help gets there.

I'm right here with you. Is anyone else there who can help?`;

/** The 911 for them, without the staying line: it leads a caller's own reply (forThemFirst). */
export const CALL_911_FOR_THEM = EMERGENCY_FOR_THEM.slice(
  0,
  EMERGENCY_FOR_THEM.lastIndexOf('\n\n')
);

/** The Spanish 911 for someone down, said first (its own line, so the loop guard imports it). */
export const ES_CALL_911_FOR_THEM =
  'Eso suena a una emergencia. Por favor, llama al 911 ahora mismo y pon el altavoz para que puedas quedarte a su lado.';
/** What 911 will do, in Spanish (its own line, as ES_CALL_911_FOR_THEM). */
export const ES_911_WILL_GUIDE =
  'Si no respira o no responde, díselo a quien te conteste en el 911; te van a guiar en lo que hay que hacer hasta que llegue la ayuda.';

/** EMERGENCY_FOR_THEM in Spanish (CRISIS_ES_SOMEONE_DOWN_911, #4060): 911 for them, no 988. */
export const EMERGENCY_FOR_THEM_ES = `${ES_CALL_911_FOR_THEM}

${ES_911_WILL_GUIDE}

Estoy aquí contigo. ¿Hay alguien más ahí que pueda ayudar?`;

/** CALL_911_FOR_THEM in Spanish: it leads a Spanish caller's own reply. */
export const CALL_911_FOR_THEM_ES = EMERGENCY_FOR_THEM_ES.slice(
  0,
  EMERGENCY_FOR_THEM_ES.lastIndexOf('\n\n')
);

/**
 * Get appropriate crisis response based on severity
 */
export function getCrisisResponse(
  severity: number,
  subject: CrisisSubject | undefined,
  language: 'en' | 'es' | undefined,
  imminent: boolean,
  env: Env = process.env
): string {
  if (imminent && language !== 'es') {
    return `I'm really glad you told me. Your safety matters most right now.

If you've taken something or you're in danger right now, ${IN_DANGER_NOW}

I'm staying right here with you. Is anyone nearby who can be with you?`;
  }
  if (subject === 'third_party') {
    return `It sounds like you're really worried about them, and it matters that you're paying attention. You don't have to handle this alone either.

${FOR_THEM_988}

What's going on with them right now?`;
  }
  if (language === 'es') {
    // The Spanish reply whole, after the 911 line: it gains a line and loses none. A turn whose own
    // English already read imminent keeps the English reply above (crisis-imminent-raise.ts).
    const first = imminent && spanishImminentOn(env) ? `${SPANISH_911_FIRST}\n\n` : '';
    return `${first}Escucho cuánto dolor sientes ahora, y me alegra mucho que me lo cuentes. Lo que sientes importa, y no tienes que cargar con esto solo.

${TALK_TO_988_ES} Hay consejeros disponibles las 24 horas. ${CALL_911_ES}

Estoy aquí contigo. ¿Me cuentas qué está pasando?`;
  }
  if (severity >= SEVERITY.block) {
    // Severe crisis - immediate support + resources
    const after988 = selfHarm911LineOn(env) ? ` ${SELF_HARM_911_LINE}` : ''; // CRISIS_SELF_HARM_911_LINE
    return `I hear how much pain you're in right now, and I'm really glad you're sharing this with me. What you're feeling matters, and you don't have to carry this alone.

If you're in crisis or having thoughts of suicide, please reach out to the 988 Suicide & Crisis Lifeline by calling or texting 988. They have trained counselors available 24/7.${after988}

I'm here with you right now. Can you tell me more about what you're going through?`;
  }
  // High distress - validate + gentle support
  return `I can hear how difficult things are for you right now. What you're feeling is real and valid, and it takes courage to share it.

I want you to know that support is available. The 988 Suicide & Crisis Lifeline (call or text 988) is there 24/7 if you need to talk to someone.

I'm here to listen. What's weighing on you most right now?`;
}
