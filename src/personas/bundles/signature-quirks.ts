/**
 * Strict Zod schema and stateless loader for per-persona signature micro-quirks
 * (`src/personas/bundles/{persona}/content/behaviors/signature-quirks.json`).
 *
 * Pure domain module (zero upward imports, zero module-level mutable state).
 *
 * @module personas/bundles/signature-quirks
 */

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { z } from 'zod';

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'SignatureQuirks' });

export const SIGNATURE_QUIRK_PERSONA_IDS = [
  'ferni',
  'peter-john',
  'alex-chen',
  'maya-santos',
  'jordan-taylor',
  'nayan-patel',
  'joel-dickson',
  'john-bogle',
  'seth',
] as const;

export type SignatureQuirkPersonaId = (typeof SIGNATURE_QUIRK_PERSONA_IDS)[number];

export const THINKING_TEXTURE_STYLES = [
  'calm_hum',
  'spreadsheet_murmur',
  'crisp_aside',
  'upbeat_launch',
  'warm_envision',
  'quiet_stillness',
  'lateral_muse',
  'steady_skeptic',
  'candid_builder',
] as const;

const SignatureQuirkEntrySchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    title: z.string().min(4).max(80),
    humanQuirk: z.string().min(15),
    betterThanHumanTwist: z.string().min(15),
    triggerCue: z.string().min(6),
    sampleLines: z.array(z.string().min(6)).min(1).max(3),
    minPlayfulness: z.enum(['subtle', 'lively', 'unfiltered']),
    requireSoloOwner: z.boolean(),
    maxPerCalls: z.number().int().min(1).max(20),
  })
  .strict();

const SignatureQuirksPackSchema = z
  .object({
    schemaVersion: z.literal(1),
    personaId: z.enum(SIGNATURE_QUIRK_PERSONA_IDS),
    displayName: z.string().min(1),
    lens: z.string().min(8),
    thinkingTextureStyle: z.enum(THINKING_TEXTURE_STYLES),
    quirks: z.array(SignatureQuirkEntrySchema).min(2).max(4),
  })
  .strict();

export type SignatureQuirksPack = z.infer<typeof SignatureQuirksPackSchema>;

const DEFAULT_BUNDLES_DIR = dirname(fileURLToPath(import.meta.url));
const VALID_PERSONA_SET = new Set<string>(SIGNATURE_QUIRK_PERSONA_IDS);

export function isSignatureQuirkPersonaId(id: string): id is SignatureQuirkPersonaId {
  return VALID_PERSONA_SET.has(id);
}

export function signatureQuirksEnabled(env: Env = process.env): boolean {
  return flagOn('PERSONA_SIGNATURE_QUIRKS', env);
}

export function signatureQuirksPath(
  personaId: SignatureQuirkPersonaId,
  bundlesDir: string = DEFAULT_BUNDLES_DIR
): string {
  return join(bundlesDir, personaId, 'content', 'behaviors', 'signature-quirks.json');
}

/** Parse and validate raw JSON against the strict signature-quirks schema. */
export function parseSignatureQuirksPack(raw: unknown): SignatureQuirksPack {
  return SignatureQuirksPackSchema.parse(raw);
}

/**
 * Load and validate one persona's signature-quirks pack.
 * Returns `null` if the persona id is unrecognized, the file cannot be read, or schema validation fails.
 */
export async function loadSignatureQuirksPack(
  personaId: string,
  bundlesDir: string = DEFAULT_BUNDLES_DIR
): Promise<SignatureQuirksPack | null> {
  if (!isSignatureQuirkPersonaId(personaId)) return null;
  const filePath = signatureQuirksPath(personaId, bundlesDir);
  try {
    const rawText = await readFile(filePath, 'utf-8');
    const parsed = parseSignatureQuirksPack(JSON.parse(rawText));
    if (parsed.personaId !== personaId) {
      log.warn(
        { personaId, parsedPersonaId: parsed.personaId },
        'Signature quirks personaId mismatch'
      );
      return null;
    }
    return parsed;
  } catch (error) {
    log.warn(
      { personaId, error: error instanceof Error ? error.message : String(error) },
      'Failed to load signature quirks pack'
    );
    return null;
  }
}

/** Load and validate all 9 canonical persona signature-quirks packs. Throws if any is missing or invalid. */
export async function loadAllSignatureQuirksPacks(
  bundlesDir: string = DEFAULT_BUNDLES_DIR
): Promise<readonly SignatureQuirksPack[]> {
  const packs = await Promise.all(
    SIGNATURE_QUIRK_PERSONA_IDS.map(async (personaId) => {
      const filePath = signatureQuirksPath(personaId, bundlesDir);
      const rawText = await readFile(filePath, 'utf-8');
      const parsed = parseSignatureQuirksPack(JSON.parse(rawText));
      if (parsed.personaId !== personaId) {
        throw new Error(
          `Signature quirks file for ${personaId} declared personaId=${parsed.personaId}`
        );
      }
      return parsed;
    })
  );
  return packs;
}
