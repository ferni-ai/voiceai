/**
 * Vite / Vitest plugin that splits each `src/i18n/locales/<locale>.json`
 * source-of-truth file into virtual namespace chunks at build/test time:
 *
 * - `<locale>.core.json`     — namespaces needed for initial shell + voice call (~75 KB raw)
 * - `<locale>.panels-1.json` — first half of lazy panel namespaces (~140 KB raw)
 * - `<locale>.panels-2.json` — second half of lazy panel namespaces (~140 KB raw)
 *
 * Keeping the full `<locale>.json` files on disk preserves all existing i18n
 * validation scripts and unit tests while cutting initial locale payload ~78%.
 */

import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import type { Plugin } from 'vite';
import { CORE_I18N_NAMESPACES } from '../src/i18n/core-namespaces.ts';

const LOCALES_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../src/i18n/locales');
const QUERY_RE = /(?:^|\/)locales\/([a-zA-Z0-9-]+)\.json\?part=(core|panels-1|panels-2)$/;
const SPLIT_RE = /(?:^|\/)locales\/([a-zA-Z0-9-]+)\.(core|panels-1|panels-2)\.json$/;

type SplitPart = 'core' | 'panels-1' | 'panels-2';

function pickNamespaces(
  full: Record<string, unknown>,
  part: SplitPart
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (part === 'core') {
    for (const key of Object.keys(full)) {
      if (CORE_I18N_NAMESPACES.has(key)) out[key] = full[key];
    }
    return out;
  }

  const panelKeys = Object.keys(full)
    .filter((k) => !CORE_I18N_NAMESPACES.has(k))
    .sort();
  const midpoint = Math.ceil(panelKeys.length / 2);
  const slice = part === 'panels-1' ? panelKeys.slice(0, midpoint) : panelKeys.slice(midpoint);
  for (const key of slice) {
    out[key] = full[key];
  }
  return out;
}

export function i18nSplitPlugin(): Plugin {
  return {
    name: 'ferni-i18n-split',
    enforce: 'pre',
    resolveId(source) {
      const match = source.match(QUERY_RE) ?? source.match(SPLIT_RE);
      if (!match) return null;
      const [, locale, part] = match;
      return resolve(LOCALES_DIR, `${locale}.${part}.json`);
    },
    load(id) {
      const match = id.match(SPLIT_RE);
      if (!match) return null;
      const [, locale, part] = match as [string, string, SplitPart];
      const sourcePath = resolve(LOCALES_DIR, `${locale}.json`);
      const full = JSON.parse(readFileSync(sourcePath, 'utf8')) as Record<string, unknown>;
      return JSON.stringify(pickNamespaces(full, part));
    },
  };
}
