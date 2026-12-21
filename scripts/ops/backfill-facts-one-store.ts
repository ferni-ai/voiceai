/**
 * Batched, idempotent backfill CLI for MEMORY_ONE_STORE (#3682 Step 2):
 * copies active dynamic_facts and world_facts into canonical bogle_users/{uid}/facts
 * with sourceRefs tracking, preserving validAt/invalidAt and quote, and skipping
 * forgotten, minor-care, and crisis-held records.
 *
 * Usage:
 *   npx tsx scripts/ops/backfill-facts-one-store.ts --uid <member-uid> [--dry-run] [--batch-size 50]
 */
import { getFirestoreDb } from '../../src/utils/firestore-utils.js';
import { createLogger } from '../../src/utils/safe-logger.js';
import { firestoreFactsBackfillPort } from '../../src/memory/adapters/firestore/facts-backfill-store.js';
import { backfillUserFacts } from '../../src/memory/writer/facts-backfill.js';

const log = createLogger({ module: 'backfill-facts-one-store' });

function parseArgs(argv: readonly string[]): { uid: string; dryRun: boolean; batchSize: number } {
  let uid = '';
  let dryRun = false;
  let batchSize = 50;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--uid' && argv[i + 1]) uid = argv[++i];
    else if (arg === '--dry-run') dryRun = true;
    else if (arg === '--batch-size' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isFinite(parsed) && parsed > 0) batchSize = parsed;
    }
  }
  return { uid, dryRun, batchSize };
}

async function main(): Promise<void> {
  const { uid, dryRun, batchSize } = parseArgs(process.argv.slice(2));
  if (!uid) {
    log.error('Missing required --uid <member-uid>');
    process.exitCode = 1;
    return;
  }
  const db = getFirestoreDb();
  if (!db) {
    log.error('Firestore is not configured');
    process.exitCode = 1;
    return;
  }
  const report = await backfillUserFacts(uid, firestoreFactsBackfillPort(db), {
    dryRun,
    batchSize,
  });
  log.info({ event: 'BACKFILL_CLI_DONE', ...report }, 'Facts one-store backfill finished');
}

void main();
