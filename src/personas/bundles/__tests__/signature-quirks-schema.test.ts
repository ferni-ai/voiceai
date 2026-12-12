import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  isSignatureQuirkPersonaId,
  loadAllSignatureQuirksPacks,
  loadSignatureQuirksPack,
  parseSignatureQuirksPack,
  SIGNATURE_QUIRK_PERSONA_IDS,
  signatureQuirksEnabled,
  signatureQuirksPath,
  THINKING_TEXTURE_STYLES,
} from '../signature-quirks.js';

const BUNDLES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN_BRAND_WORDS =
  /\b(chatbot|ai assistant|virtual assistant|therapist|therapy|utilize|leverage|functionality)\b/i;

describe('signature-quirks schema and 9-persona bundle packs', () => {
  it('flag defaults to off and enables only when PERSONA_SIGNATURE_QUIRKS=on', () => {
    expect(signatureQuirksEnabled({})).toBe(false);
    expect(signatureQuirksEnabled({ PERSONA_SIGNATURE_QUIRKS: 'off' })).toBe(false);
    expect(signatureQuirksEnabled({ PERSONA_SIGNATURE_QUIRKS: 'on' })).toBe(true);
  });

  it('covers all 9 canonical persona bundles with valid schema-compliant packs', async () => {
    expect(SIGNATURE_QUIRK_PERSONA_IDS).toEqual([
      'ferni',
      'peter-john',
      'alex-chen',
      'maya-santos',
      'jordan-taylor',
      'nayan-patel',
      'joel-dickson',
      'john-bogle',
      'seth',
    ]);

    const packs = await loadAllSignatureQuirksPacks(BUNDLES_DIR);
    expect(packs).toHaveLength(9);

    const individual = await Promise.all(
      SIGNATURE_QUIRK_PERSONA_IDS.map(async (id) => {
        expect(isSignatureQuirkPersonaId(id)).toBe(true);
        return { id, loaded: await loadSignatureQuirksPack(id, BUNDLES_DIR) };
      })
    );
    for (const { id, loaded } of individual) {
      expect(loaded).not.toBeNull();
      expect(loaded?.personaId).toBe(id);
      expect(loaded?.schemaVersion).toBe(1);
      expect(loaded?.quirks.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('enforces zero duplicate quirk titles, zero duplicate ids, and distinct lenses + styles across all 9 personas', async () => {
    const packs = await loadAllSignatureQuirksPacks(BUNDLES_DIR);
    const titles = new Set<string>();
    const ids = new Set<string>();
    const lenses = new Set<string>();
    const styles = new Set<string>();

    for (const pack of packs) {
      const normLens = pack.lens.trim().toLowerCase();
      expect(lenses.has(normLens), `duplicate lens on ${pack.personaId}`).toBe(false);
      lenses.add(normLens);

      expect(styles.has(pack.thinkingTextureStyle), `duplicate style on ${pack.personaId}`).toBe(
        false
      );
      styles.add(pack.thinkingTextureStyle);

      for (const quirk of pack.quirks) {
        const normTitle = quirk.title.trim().toLowerCase();
        expect(titles.has(normTitle), `duplicate title "${quirk.title}"`).toBe(false);
        titles.add(normTitle);

        expect(ids.has(quirk.id), `duplicate quirk id "${quirk.id}"`).toBe(false);
        ids.add(quirk.id);

        expect(quirk.humanQuirk.trim().length).toBeGreaterThanOrEqual(15);
        expect(quirk.betterThanHumanTwist.trim().length).toBeGreaterThanOrEqual(15);
        expect(quirk.sampleLines.length).toBeGreaterThanOrEqual(1);

        const copyToCheck = [
          pack.lens,
          quirk.title,
          quirk.humanQuirk,
          quirk.betterThanHumanTwist,
          ...quirk.sampleLines,
        ].join(' ');
        expect(copyToCheck, `forbidden brand word in ${pack.personaId}/${quirk.id}`).not.toMatch(
          FORBIDDEN_BRAND_WORDS
        );
      }
    }

    expect(styles.size).toBe(THINKING_TEXTURE_STYLES.length);
  });

  it('rejects malformed or non-strict payloads and returns null for unknown persona ids', async () => {
    expect(isSignatureQuirkPersonaId('unknown-persona')).toBe(false);
    expect(await loadSignatureQuirksPack('unknown-persona', BUNDLES_DIR)).toBeNull();

    const ferniRaw = JSON.parse(readFileSync(signatureQuirksPath('ferni', BUNDLES_DIR), 'utf-8'));
    expect(() => parseSignatureQuirksPack({ ...ferniRaw, extraUnknownKey: true })).toThrow();
    expect(() => parseSignatureQuirksPack({ ...ferniRaw, schemaVersion: 2 })).toThrow();
    expect(() => parseSignatureQuirksPack({ ...ferniRaw, quirks: [] })).toThrow();
  });
});
