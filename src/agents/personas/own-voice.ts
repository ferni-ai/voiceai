/**
 * PERSONA_OWN_VOICE (off by default): each teammate talks in a voice of their own.
 *
 * Every character sheet's "How you talk" section was written from one template: across the
 * eight teammates about two thirds of its words were the same (persona audit, 2026-12-28),
 * so they spoke alike however different their lives were. Each bundle now has
 * identity/voice.md, a "How you talk" section written for that persona from their canon and
 * spark: rhythm, how they think out loud, how they push back, what they'd never say. On, it
 * takes the place of the sheet's section; off, or for a bundle without one, the sheet is
 * exactly as it was. The sheet's other sections (and the lines nobody crosses) are untouched.
 *
 * @module agents/personas/own-voice
 */

import { flagOn, type Env } from '../../config/env-flag.js';

const VOICE_FILE = 'identity/voice.md';

const SECTION = '## How you talk';

/** The sheet with its "How you talk" section replaced by `voice`, or the sheet when it has none. */
function sheetWithVoice(sheet: string, voice: string): string {
  const start = sheet.indexOf(`${SECTION}\n`);
  const body = voice.trim();
  if (start === -1 || !body.startsWith(SECTION)) return sheet;
  const next = sheet.indexOf('\n## ', start + SECTION.length);
  const end = next === -1 ? sheet.length : next + 1;
  return `${sheet.slice(0, start)}${body}\n\n${sheet.slice(end)}`;
}

/** The sheet in the persona's own voice when PERSONA_OWN_VOICE is on and the bundle has one. */
export async function withOwnVoice(
  sheet: string | null,
  bundleDir: string,
  read: (bundleDir: string, file: string) => Promise<string | null>,
  env: Env = process.env
): Promise<string | null> {
  if (!sheet || !flagOn('PERSONA_OWN_VOICE', env)) return sheet;
  const voice = await read(bundleDir, VOICE_FILE);
  return voice ? sheetWithVoice(sheet, voice) : sheet;
}
