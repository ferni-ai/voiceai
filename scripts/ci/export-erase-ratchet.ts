#!/usr/bin/env npx tsx
/**
 * Export and erase ratchet: account deletion (user-stores.ts, ERASED_STORES) and the records
 * export (user-records-owned-elsewhere.ts) each keep a list of the stores outside a person's
 * two records. Every store deletion empties must be exported, never exported by kind (a
 * credential, an entry in someone else's document, a copy made from the person's own data
 * such as a finished export, which an export would only repeat), or listed in
 * export-unclassified-stores.generated.json. That list is shrink-only; each entry awaits a
 * field review for the export (tracked privately). An entry not in origin/main's copy fails,
 * like the Firestore database and crisis readers allowlists; reading main's copy fails closed.
 *
 * usage:
 *   npx tsx scripts/ci/export-erase-ratchet.ts            check (CI)
 *   npx tsx scripts/ci/export-erase-ratchet.ts --update   drop entries that no longer apply
 *
 * @module scripts/ci/export-erase-ratchet
 */
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join, relative, sep } from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
// eslint-disable-next-line no-restricted-imports -- CLI script outside src/
import { OWNED_ELSEWHERE as EXPORTED_ELSEWHERE } from '../../src/services/platform/user-records-owned-elsewhere.js';
// eslint-disable-next-line no-restricted-imports -- CLI script outside src/
import {
  ERASED_STORES,
  NEVER_EXPORTED,
  USER_RECORD_ROOTS,
  storeLabel,
} from '../../src/services/platform/user-stores.js';
import { allowlistAt } from './firestore-database-ratchet.js';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BASELINE = join(
  dirname(fileURLToPath(import.meta.url)),
  'export-unclassified-stores.generated.json'
);

/** Store labels ("users/{uid}", "entities[userId]") on each side */
export interface Stores {
  erased: ReadonlySet<string>;
  exported: ReadonlySet<string>;
  neverExported: ReadonlySet<string>;
}

export function currentStores(): Stores {
  return {
    erased: new Set(ERASED_STORES.map(storeLabel)),
    exported: new Set([
      ...USER_RECORD_ROOTS.map((root) => `${root}/{uid}`),
      ...EXPORTED_ELSEWHERE.map(storeLabel),
    ]),
    neverExported: new Set(NEVER_EXPORTED.map(storeLabel)),
  };
}

/** A list read from JSON: an array of distinct strings, or an error naming what is wrong */
export function parseList(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || !value.every((v): v is string => typeof v === 'string')) {
    throw new Error(`${where} is not a JSON array of store labels`);
  }
  return value;
}

/** Where the lists disagree today. Empty when they agree. */
export function mismatches(stores: Stores, unclassified: readonly string[]): string[] {
  const listed = new Set(unclassified);
  const out: string[] = [];
  for (const store of stores.erased) {
    if (!stores.exported.has(store) && !stores.neverExported.has(store) && !listed.has(store)) {
      out.push(`${store}: deletion empties it, but the export neither reads nor lists it.`);
    }
  }
  for (const store of unclassified) {
    if (stores.exported.has(store)) out.push(`${store}: exported now, so drop it from the list.`);
    else if (!stores.erased.has(store))
      out.push(`${store}: listed, but deletion no longer empties it.`);
  }
  if (listed.size !== unclassified.length) out.push('the list names a store twice.');
  for (const store of stores.exported) {
    if (!stores.erased.has(store)) out.push(`${store}: exported, but deletion leaves it behind.`);
  }
  return out;
}

/** Entries the list gained against main's copy: the list may only shrink. */
export function grown(main: readonly string[], current: readonly string[]): string[] {
  const before = new Set(main);
  return current
    .filter((store) => !before.has(store))
    .map((store) => `${store}: not on origin/main's list. Export it or classify it instead.`);
}

function main(): void {
  const stores = currentStores();
  let list: string[];
  try {
    list = parseList(JSON.parse(readFileSync(BASELINE, 'utf8')), relative(REPO, BASELINE));
  } catch (error) {
    console.error(`❌ Could not read the unclassified-stores list: ${String(error)}`);
    process.exit(1);
  }
  if (process.argv.includes('--update')) {
    const next = list.filter((store) => stores.erased.has(store) && !stores.exported.has(store));
    writeFileSync(BASELINE, `${JSON.stringify([...new Set(next)].sort(), null, 2)}\n`);
    console.log(`List: ${next.length} stores.`);
    return;
  }

  let onMain: string[] | undefined;
  let note = '';
  try {
    const atMain: unknown = allowlistAt(
      REPO,
      'origin/main',
      relative(REPO, BASELINE).split(sep).join('/')
    );
    if (atMain === 'no-ref' && process.env.CI) {
      console.error('❌ origin/main is not fetched, so a list grown above main would pass.');
      process.exit(1);
    }
    if (atMain === 'no-file') note = ' origin/main has no list yet: baseline introduced.';
    else if (atMain === 'no-ref') note = ' origin/main not fetched: the growth check did not run.';
    else onMain = parseList(atMain, "origin/main's list");
  } catch (error) {
    console.error(`❌ Could not read origin/main's list: ${String(error)}`);
    process.exit(1);
  }

  const worse = [...mismatches(stores, list), ...(onMain ? grown(onMain, list) : [])];
  console.log(
    `Export and erase ratchet: ${stores.erased.size} erased stores, ${list.length} unclassified${
      onMain ? `, origin/main's ${onMain.length}.` : `.${note}`
    }`
  );
  if (worse.length > 0) {
    console.error(`\n❌ The export and deletion lists disagree (${worse.length}):`);
    worse.forEach((w) => console.error(`  - ${w}`));
    process.exit(1);
  }
  console.log('\n✅ Every erased store is exported, never exported by kind, or listed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
