/**
 * Unified Outreach Voice Compiler — compiles outbound outreach across SMS, Push,
 * Email, In-App, and Voicemail with persona voice loading, brand hygiene,
 * channel length caps, and recent-5 opener variation.
 *
 * @module services/outreach/outreach-voice-compiler
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { getCanonicalPersonaId } from '../../personas/index.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  loadOutreachVoiceConfig,
  type OutreachVoiceConfig,
  type RelationshipStage,
} from './persona-outreach-formatter.js';
import {
  enforceChannelLength,
  sanitizeForbiddenPhrases,
  stripEmojis,
  type OutreachCompileChannel,
  type OutreachSurface,
} from './outreach-voice-rules.js';
import { getPersonaVoiceProfile } from './persona-voice-profiles.js';

const log = createLogger({ module: 'OutreachVoiceCompiler' });
const RECENT_WINDOW_SIZE = 5;

interface CompileOutreachInput {
  readonly personaId?: string;
  readonly channel: OutreachCompileChannel;
  readonly surface: OutreachSurface;
  readonly draft: string;
  readonly userName?: string;
  readonly relationshipStage?: RelationshipStage;
  readonly recentSentTexts?: readonly string[];
  readonly maxChars?: number;
}

interface CompiledOutreach {
  readonly text: string;
  readonly personaId: string;
  readonly channel: OutreachCompileChannel;
  readonly surface: OutreachSurface;
  readonly varied: boolean;
  readonly truncated: boolean;
  readonly strippedCount: number;
  readonly voiceLoaded: boolean;
}

export function isOutreachVoiceCompilerOn(env: Env = process.env): boolean {
  return flagOn('OUTREACH_VOICE_COMPILER', env);
}

function normalizeForKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function openerSignature(text: string): { clause: string; lead: string; full: string } {
  const full = normalizeForKey(text);
  const clauseWords = normalizeForKey(text.split(/[.!?,:\-\u2013\u2014]/)[0] ?? text)
    .split(' ')
    .filter(Boolean);
  const allWords = full.split(' ').filter(Boolean);
  return {
    clause: clauseWords.slice(0, 4).join(' '),
    lead: allWords.slice(0, Math.min(2, allWords.length)).join(' '),
    full,
  };
}

type OpenerSignature = ReturnType<typeof openerSignature>;

function matchesRecent(candidate: string, recentSigs: readonly OpenerSignature[]): boolean {
  const sig = openerSignature(candidate);
  return recentSigs.some(
    (recent) =>
      (sig.full.length > 0 && sig.full === recent.full) ||
      (sig.clause.length > 0 && sig.clause === recent.clause) ||
      (sig.lead.length > 0 && sig.lead.includes(' ') && sig.lead === recent.lead)
  );
}

function buildCleanCandidates(
  personaId: string,
  config: OutreachVoiceConfig | null,
  userName?: string
): string[] {
  const raw = [
    ...getPersonaVoiceProfile(personaId).alternateOpeners,
    ...(config?.signature_phrases.greeting ?? []),
    ...(config?.signature_phrases.thinking_of_you ?? []),
    ...(config?.signature_phrases.check_in ?? []),
  ];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const item of raw) {
    const sub = item
      .replace(/\{name\}/g, userName?.trim() || 'friend')
      .replace(/\{[^}]+\}/g, '')
      .trim();
    const { text } = sanitizeForbiddenPhrases(stripEmojis(sub));
    const key = normalizeForKey(text);
    if (!text || !key || seen.has(key)) continue;
    seen.add(key);
    clean.push(text.replace(/[.!?]+$/, ''));
  }
  return clean;
}

function varyAgainstRecent(
  text: string,
  personaId: string,
  config: OutreachVoiceConfig | null,
  recentSentTexts: readonly string[],
  userName?: string
): { text: string; varied: boolean } {
  const window = recentSentTexts.slice(-RECENT_WINDOW_SIZE).filter((e) => e.trim().length > 0);
  if (window.length === 0) return { text, varied: false };
  const recentSigs = window.map(openerSignature);
  if (!matchesRecent(text, recentSigs)) return { text, varied: false };

  const candidates = buildCleanCandidates(personaId, config, userName);
  const currentSig = openerSignature(text);
  const split = /^([^.!?,:\-\u2013\u2014]{1,44})([.!?,:\-\u2013\u2014]+)\s+(.+)$/.exec(text);
  const body = split?.[3]?.trim() || text;
  const { fallbackLine } = getPersonaVoiceProfile(personaId);
  const startOffset = window.length % Math.max(1, candidates.length);

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[(startOffset + i) % candidates.length];
    if (candidate === undefined) continue;
    const candSig = openerSignature(candidate);
    if (candSig.clause === currentSig.clause || candSig.lead === currentSig.lead) continue;
    const capitalizedBody = body.charAt(0).toUpperCase() + body.slice(1);
    const composed =
      split === null && recentSigs.some((r) => r.full === currentSig.full)
        ? `${candidate}. ${fallbackLine}`
        : `${candidate}. ${capitalizedBody}`;
    if (!matchesRecent(composed, recentSigs)) return { text: composed, varied: true };
  }
  return { text: fallbackLine, varied: fallbackLine !== text };
}

/** Compile any outbound outreach draft into brand-compliant, persona-voiced copy. */
export function compileOutreachMessage(input: CompileOutreachInput): CompiledOutreach {
  const personaId = getCanonicalPersonaId(input.personaId ?? 'ferni');
  const config = loadOutreachVoiceConfig(personaId);
  const emojiFree = stripEmojis(input.draft);
  const sanitized = sanitizeForbiddenPhrases(emojiFree);
  const strippedCount = sanitized.strippedCount + (emojiFree !== input.draft.trim() ? 1 : 0);
  const nonEmpty = sanitized.text || getPersonaVoiceProfile(personaId).fallbackLine;
  const variedResult = varyAgainstRecent(
    nonEmpty,
    personaId,
    config,
    input.recentSentTexts ?? [],
    input.userName
  );
  const bounded = enforceChannelLength(variedResult.text, input.channel, input.maxChars);

  // Zero-PII structured log: metadata and counts only, never message text or names.
  log.debug(
    {
      personaId,
      channel: input.channel,
      surface: input.surface,
      charCount: bounded.text.length,
      varied: variedResult.varied,
      truncated: bounded.truncated,
      strippedCount,
      voiceLoaded: config !== null,
    },
    'Compiled outreach message'
  );

  return {
    text: bounded.text,
    personaId,
    channel: input.channel,
    surface: input.surface,
    varied: variedResult.varied,
    truncated: bounded.truncated,
    strippedCount,
    voiceLoaded: config !== null,
  };
}
