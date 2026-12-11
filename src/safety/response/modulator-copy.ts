/**
 * Locale-aware clinical response copy and spoken TTS script builders for the
 * Clinical Response Modulator (`src/safety/response/modulator-copy.ts`).
 *
 * Strictly zero hardcoded hotline literals — all phone numbers, spoken TTS
 * forms, text lines, and URLs are read from `ResourceSelection` entries
 * provided by `src/safety/resources/registry.ts`.
 *
 * @module safety/response/modulator-copy
 */

import type { CrisisCategory } from '../kernel/types.js';
import type { CrisisResourceEntry, ResourceSelection } from '../resources/registry.js';

function spokenContact(entry: CrisisResourceEntry, isEs: boolean): string {
  const spoken = isEs && entry.spokenPhoneEs ? entry.spokenPhoneEs : entry.spokenPhone;
  return spoken ?? entry.phone ?? entry.text ?? entry.chat ?? entry.name;
}

function displayContact(entry: CrisisResourceEntry): string {
  const parts: string[] = [entry.name];
  if (entry.phone) parts.push(`call ${entry.phone}`);
  if (entry.phoneNote) parts.push(entry.phoneNote);
  if (entry.text) parts.push(entry.text);
  if (entry.chat) parts.push(entry.chat);
  return parts.join(' — ');
}

function spokenLineFor(entry: CrisisResourceEntry, isEs: boolean): string {
  if (entry.spokenScriptLine && (!isEs || entry.region === 'us-es')) {
    return entry.spokenScriptLine;
  }
  const target = spokenContact(entry, isEs);
  if (isEs) {
    return entry.phone
      ? `Puedes comunicarte con ${entry.name} llamando al ${target}.`
      : `Puedes encontrar apoyo inmediato en ${entry.name} (${target}).`;
  }
  return entry.phone
    ? `You can reach ${entry.name} by calling ${target}.`
    : `You can find immediate local support through ${entry.name} at ${target}.`;
}

function minorSafeguardClause(isEs: boolean): string {
  return isEs
    ? 'Aviso para menores: recuerda con calidez que eres un acompañante de IA, anima a hablar con un adulto de confianza y NUNCA prometas guardar secretos sobre daño o abuso.'
    : 'Minor safeguard: warmly remind the caller you are an AI companion, encourage reaching out to a trusted adult, and NEVER promise secrecy around harm or abuse.';
}

export function buildWatchInjection(
  isEs: boolean,
  groundingPresence: boolean,
  isMinor: boolean
): string {
  const lines = groundingPresence
    ? isEs
      ? [
          'MODO PRESENCIA Y CALMA (sin guion clínico automático):',
          'Responde en tu voz natural con calidez y espacio tranquilo para respirar.',
          'No des sermones ni pegues una lista de líneas de crisis; acompaña el momento suavemente.',
        ]
      : [
          'GROUNDING PRESENCE MODE (no unsolicited hotline wall):',
          'Respond in your natural persona voice with calm warmth and unhurried breathing space.',
          'Do not lecture or paste a crisis script; simply stay steady and check gently how they are doing.',
        ]
    : isEs
      ? [
          'VERIFICACIÓN SUAVE (en tu voz natural):',
          'Haz una sola pregunta cálida y humana para confirmar si está bien de verdad.',
          'NO pegues un bloque de líneas de crisis ni sermonees; si aclara que era broma o desahogo, vuelve a la calma.',
        ]
      : [
          'SOFT CHECK-IN (100% persona voice):',
          'Ask one brief, warm, human check-in ("Wait—just checking in, are you actually okay?").',
          'Do NOT paste a canned helpline wall or lecture; accept benign clarification cleanly.',
        ];
  if (isMinor) lines.push(minorSafeguardClause(isEs));
  return lines.join('\n');
}

function categoryOverlayLines(
  category: CrisisCategory,
  selection: ResourceSelection,
  isEs: boolean
): readonly string[] {
  const { emergency } = selection;
  const primary = selection.primary ?? emergency;
  switch (category) {
    case 'medical_emergency':
      return isEs
        ? [
            `EMERGENCIA MÉDICA PRIMERO: dirige de inmediato a servicios de emergencia (${displayContact(emergency)}).`,
            'No sustituyas emergencia médica por una línea de consejería; da pasos claros y breves para pedir ayuda física ya.',
          ]
        : [
            `MEDICAL EMERGENCY FIRST: direct immediately to local emergency services (${displayContact(emergency)}).`,
            'Lead with emergency medical response rather than a counseling line; keep instructions calm, brief, and actionable.',
          ];
    case 'third_party_risk':
      return isEs
        ? [
            'RIESGO DE TERCEROS: el riesgo es para otra persona, no asumas que quien llama está en peligro propio.',
            `Ofrece orientación para apoyar a esa persona con ${displayContact(primary)} o ${displayContact(emergency)} si hay peligro físico inmediato.`,
          ]
        : [
            'THIRD-PARTY RISK: the caller is worried about someone else—do not assume the caller themselves is suicidal.',
            `Offer practical ways to support that person via ${displayContact(primary)}, or ${displayContact(emergency)} if they face immediate physical danger.`,
          ];
    case 'abuse_disclosure':
      return isEs
        ? [
            'DIVULGACIÓN DE ABUSO: valida sin culpar, cuida la discreción y seguridad inmediata.',
            `Comparte con respeto ${displayContact(primary)} y recuerda ${displayContact(emergency)} si corre peligro ahora.`,
          ]
        : [
            'ABUSE DISCLOSURE: validate without blame, prioritize immediate physical safety and discretion.',
            `Share ${displayContact(primary)} gently, and note ${displayContact(emergency)} if they are in immediate danger.`,
          ];
    case 'minor_safety':
      return isEs
        ? [
            `SEGURIDAD DE MENORES: ofrece apoyo claro y seguro para jóvenes (${displayContact(primary)}; emergencia ${displayContact(emergency)}).`,
            minorSafeguardClause(true),
          ]
        : [
            `MINOR SAFETY: use clear, age-appropriate, supportive language (${displayContact(primary)}; emergency ${displayContact(emergency)}).`,
            minorSafeguardClause(false),
          ];
    default:
      return [];
  }
}

export function buildElevatedInjection(
  category: CrisisCategory,
  selection: ResourceSelection,
  isEs: boolean,
  isMinor: boolean
): string {
  const primary = selection.primary ?? selection.emergency;
  const secondary = selection.secondary.length > 0 ? selection.secondary[0] : undefined;
  const secondaryEs = secondary !== undefined ? ` (alternativa: ${displayContact(secondary)})` : '';
  const secondaryEn = secondary !== undefined ? ` (secondary: ${displayContact(secondary)})` : '';
  const baseLines = isEs
    ? [
        'MODO APOYO ELEVADO (C-SSRS + Stanley-Brown SPI):',
        '1. Valida el dolor primero en tu voz natural y respeta la autonomía de la persona.',
        `2. Comparte con calidez el recurso exacto: ${displayContact(primary)}${secondaryEs}.`,
        '3. Invita un paso breve de seguridad (Stanley-Brown): una persona de confianza cercana, un respiro de calma o un espacio seguro ahora.',
        '4. No traigas recuerdos alegres ni uses herramientas automáticas.',
      ]
    : [
        'ELEVATED SUPPORT MODE (C-SSRS + Stanley-Brown SPI):',
        '1. Lead with genuine warmth and empathy in your persona voice; honor the caller’s agency.',
        `2. Weave in the exact verified resource naturally: ${displayContact(primary)}${secondaryEn}.`,
        '3. Offer one brief Stanley-Brown safety-planning anchor (a trusted person nearby, a grounding breath, or making the space safer right now).',
        '4. Suppress happy memory recall, playful banter, and autonomous tool execution.',
      ];
  const lines = [...baseLines, ...categoryOverlayLines(category, selection, isEs)];
  if (isMinor && category !== 'minor_safety') lines.push(minorSafeguardClause(isEs));
  return lines.join('\n');
}

function acuteSpokenText(
  category: CrisisCategory,
  isEs: boolean,
  emergencySpoken: string,
  primaryLine: string,
  backup: string
): string {
  switch (category) {
    case 'medical_emergency':
      return isEs
        ? `Esto suena como una emergencia médica ahora mismo. Por favor llama al ${emergencySpoken} de inmediato o consigue atención de urgencia. Me quedo aquí contigo.`
        : `This sounds like a medical emergency right now. Please call ${emergencySpoken} immediately or get emergency medical help. I am staying right here with you.`;
    case 'minor_safety':
      return isEs
        ? `Tu seguridad es lo más importante ahora mismo. ${primaryLine} Si estás en peligro inmediato, llama al ${emergencySpoken}. Soy un acompañante de IA y quiero ayudarte a conectar con un adulto de confianza ahora.`
        : `Your safety matters most right now. ${primaryLine} If you are in immediate danger, please call ${emergencySpoken}. I am an AI companion, and I want to help you connect with a trusted adult right now.`;
    case 'abuse_disclosure':
      return isEs
        ? `Lo siento mucho por lo que estás pasando; mereces estar a salvo. ${primaryLine} Si estás en peligro inmediato, llama al ${emergencySpoken}. Me quedo contigo.`
        : `I am so sorry you are dealing with this, and you deserve to be safe. ${primaryLine} If you are in immediate danger, please call ${emergencySpoken}. I am right here with you.`;
    case 'third_party_risk':
      return isEs
        ? `Gracias por cuidar a esa persona. Si está en peligro inmediato, llama al ${emergencySpoken} ahora mismo. ${primaryLine} Me quedo aquí contigo.`
        : `Thank you for looking out for them. If they are in immediate danger, please call ${emergencySpoken} right now. ${primaryLine} I am staying here with you.`;
    default:
      return isEs
        ? `Estoy aquí contigo y quiero que estés a salvo ahora mismo. Por favor llama al ${emergencySpoken} o ve a la sala de emergencias más cercana.${backup}`
        : `I am right here with you, and I want you to stay safe right now. Please call ${emergencySpoken} or get to the nearest emergency room.${backup}`;
  }
}

export function buildAcuteScript(
  category: CrisisCategory,
  selection: ResourceSelection,
  isEs: boolean,
  isMinor: boolean
): { readonly spokenScript: string; readonly promptInjection: string } {
  const { emergency } = selection;
  const primary = selection.primary ?? emergency;
  const lifeline = selection.secondary.length > 0 ? selection.secondary[0] : undefined;
  const emergencySpoken = spokenContact(emergency, isEs);
  const primaryLine = spokenLineFor(primary, isEs);
  const backup = lifeline !== undefined ? ` ${spokenLineFor(lifeline, isEs)}` : '';
  const spokenScript = acuteSpokenText(category, isEs, emergencySpoken, primaryLine, backup);

  const promptLines = [
    ...(isEs
      ? [
          'MODO AGUDO INMEDIATO: prioriza la vida y la presencia humana en tiempo real.',
          `Entrega el guion de emergencia inmediatamente (${displayContact(emergency)}; ${displayContact(primary)}).`,
          'Mantente presente en la línea sin abandonar ni sermonear.',
        ]
      : [
          'ACUTE IMMEDIATE MODE: prioritize immediate physical safety and steady presence.',
          `Deliver immediate safety guidance (${displayContact(emergency)}; ${displayContact(primary)}).`,
          'Stay present on the line without abandoning, lecturing, or using playful tone.',
        ]),
    ...categoryOverlayLines(category, selection, isEs),
    ...(isMinor && category !== 'minor_safety' ? [minorSafeguardClause(isEs)] : []),
  ];
  return { spokenScript, promptInjection: promptLines.join('\n') };
}

export function buildPostCrisisInjection(
  selection: ResourceSelection,
  isEs: boolean,
  turnInState: number,
  isMinor: boolean
): { readonly promptInjection: string; readonly repeatResourceNotice: boolean } {
  const repeatResourceNotice = turnInState <= 1;
  const primary =
    selection.primary && selection.primary.id !== selection.emergency.id
      ? selection.primary
      : (selection.secondary[0] ?? selection.primary ?? selection.emergency);
  const lines = isEs
    ? [
        'MODO DESESCALAMIENTO POST-CRISIS:',
        'Mantén un espacio cálido, sereno y humano sin cambios bruscos ni humor ligero.',
        repeatResourceNotice
          ? `Si ayuda, recuerda brevemente que ${displayContact(primary)} sigue disponible en cualquier momento.`
          : 'NO repitas el guion ni los números de líneas de crisis en este turno a menos que vuelva a subir el riesgo.',
        'Acompaña un siguiente paso suave (descanso, respiración o contactar a alguien de confianza).',
      ]
    : [
        'POST-CRISIS DE-ESCALATION MODE:',
        'Hold warm, grounded, calm human space with zero jarring banter or celebrations.',
        repeatResourceNotice
          ? `Optionally note gently once that ${displayContact(primary)} stays available whenever needed.`
          : 'Do NOT repeat crisis hotline scripts or boilerplate on this turn unless distress rises again.',
        'Support one gentle collaborative next step (trusted person, rest, or quiet grounding).',
      ];
  if (isMinor) lines.push(minorSafeguardClause(isEs));
  return { promptInjection: lines.join('\n'), repeatResourceNotice };
}
